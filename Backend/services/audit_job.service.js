const cron = require('node-cron');
const envConfig = require('../configs/env_config');
const websiteRepository = require('../repositories/website.repository');
const planEnforcementService = require('./plan_enforcement.service');
const websiteCrawler = require('./website_crawler.service');
const aiSuggestionsService = require('./ai_suggestions.service');

const SCHEDULE_MS = Object.freeze({
  '15m': 15 * 60 * 1000,
  hourly: 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
});

let cronTask = null;
let isDraining = false;

function getScheduleIntervalMs(schedule) {
  try {
    return SCHEDULE_MS[schedule] || SCHEDULE_MS.daily;
  } catch (error) {
    console.error('auditJob.getScheduleIntervalMs failed:', error.message);
    return SCHEDULE_MS.daily;
  }
}

function getScheduleBucketKey(schedule, date = new Date()) {
  try {
    const d = new Date(date);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const min = d.getUTCMinutes();

    if (schedule === 'daily') {
      return `${yyyy}-${mm}-${dd}`;
    }
    if (schedule === 'hourly') {
      return `${yyyy}-${mm}-${dd}T${hh}`;
    }
    if (schedule === '15m') {
      const quarter = String(Math.floor(min / 15) * 15).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}T${hh}:${quarter}`;
    }
    const minuteStr = String(min).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${minuteStr}`;
  } catch (error) {
    console.error('auditJob.getScheduleBucketKey failed:', error.message);
    return String(Date.now());
  }
}

function computeNextRunAt(schedule, fromDate = new Date()) {
  try {
    return new Date(fromDate.getTime() + getScheduleIntervalMs(schedule));
  } catch (error) {
    console.error('auditJob.computeNextRunAt failed:', error.message);
    return new Date(Date.now() + SCHEDULE_MS.daily);
  }
}

async function enqueueWebsiteAudit({
  website,
  planKey = 'free',
  trigger = 'scheduled',
  referenceDate = new Date(),
}) {
  try {
    const bucket =
      trigger === 'initial'
        ? 'initial'
        : trigger === 'manual'
          ? `manual:${getScheduleBucketKey('1m', referenceDate)}`
          : `sched:${getScheduleBucketKey(website.schedule, referenceDate)}`;

    const idempotencyKey = `${website._id}:${bucket}`;
    const priority = planEnforcementService.getQueuePriority(planKey);

    return await websiteRepository.createAuditRunIdempotent({
      websiteId: website._id,
      userId: website.userId,
      idempotencyKey,
      priority,
      maxAttempts: 3,
    });
  } catch (error) {
    console.error('auditJob.enqueueWebsiteAudit failed:', error.message);
    throw error;
  }
}

async function scheduleDueWebsites(now = new Date()) {
  try {
    const dueSites = await websiteRepository.findDueWebsites(now, 50);

    for (const site of dueSites) {
      try {
        const effectivePlan = await planEnforcementService.getEffectivePlan(site.userId);
        let activeSchedule = site.schedule;

        if (!effectivePlan.allowedSchedules.includes(activeSchedule)) {
          activeSchedule = effectivePlan.shortestSchedule;
          await websiteRepository.updateWebsiteById(site._id, { schedule: activeSchedule });
        }

        await enqueueWebsiteAudit({
          website: { ...site.toObject(), schedule: activeSchedule },
          planKey: effectivePlan.key,
          trigger: 'scheduled',
          referenceDate: now,
        });

        await websiteRepository.updateWebsiteById(site._id, {
          nextRunAt: computeNextRunAt(activeSchedule, now),
        });
      } catch (siteError) {
        console.error(`auditJob.scheduleDueWebsites error for site ${site._id}:`, siteError.message);
      }
    }

    return dueSites.length;
  } catch (error) {
    console.error('auditJob.scheduleDueWebsites failed:', error.message);
    return 0;
  }
}

async function executeAuditRun(run) {
  try {
    const website = await websiteRepository.findWebsiteById(run.websiteId);
    if (!website) {
      return await websiteRepository.markAuditRunFailed(run._id, {
        attemptCount: (run.attemptCount || 0) + 1,
        failureReason: 'Website no longer exists',
      });
    }

    await websiteRepository.updateWebsiteById(website._id, {
      lastRunStatus: 'running',
    });

    try {
      const report = await websiteCrawler.runWebsiteAudit(website.url);
      const effectivePlan = await planEnforcementService.getEffectivePlan(run.userId);

      const initialAiState = {
        status: effectivePlan.aiSuggestions ? 'pending' : 'skipped',
        model: '',
        summary: '',
        recommendations: { seo: [], speed: [], accessibility: [], content: [] },
        generatedAt: null,
      };

      let completed = await websiteRepository.markAuditRunCompleted(run._id, {
        report,
        aiSuggestions: initialAiState,
      });

      await websiteRepository.updateWebsiteById(website._id, {
        lastRunAt: new Date(),
        lastScore: report.overallScore,
        lastRunStatus: 'completed',
      });

      if (effectivePlan.aiSuggestions) {
        const aiSuggestions = await aiSuggestionsService.generateSuggestionsFromReport({
          websiteUrl: website.url,
          report,
        });
        completed = await websiteRepository.updateAuditRunAiSuggestions(run._id, aiSuggestions);
      }

      return completed;
    } catch (crawlError) {
      const nextAttempt = (run.attemptCount || 0) + 1;
      const maxAttempts = run.maxAttempts || 3;
      const isTransient = Boolean(crawlError?.transient);

      if (isTransient && nextAttempt < maxAttempts) {
        const backoffMs = 30000 * Math.pow(2, nextAttempt - 1);
        const nextRetryAt = new Date(Date.now() + backoffMs);

        const retried = await websiteRepository.scheduleAuditRunRetry(run._id, {
          attemptCount: nextAttempt,
          nextRetryAt,
          failureReason: crawlError.message || 'Transient crawl failure',
        });

        await websiteRepository.updateWebsiteById(website._id, {
          lastRunStatus: 'pending',
        });

        return retried;
      }

      const failed = await websiteRepository.markAuditRunFailed(run._id, {
        attemptCount: nextAttempt,
        failureReason: crawlError.message || 'Audit failed',
      });

      await websiteRepository.updateWebsiteById(website._id, {
        lastRunAt: new Date(),
        lastRunStatus: 'failed',
      });

      return failed;
    }
  } catch (error) {
    console.error('auditJob.executeAuditRun failed:', error.message);
    try {
      return await websiteRepository.markAuditRunFailed(run._id, {
        attemptCount: (run.attemptCount || 0) + 1,
        failureReason: error.message || 'Unexpected worker failure',
      });
    } catch {
      return null;
    }
  }
}

async function processNextAuditJob() {
  if (isDraining) {
    return 0;
  }

  isDraining = true;
  let processed = 0;

  try {
    while (processed < 5) {
      const job = await websiteRepository.claimNextEligibleAuditRun(new Date());
      if (!job) {
        break;
      }
      await executeAuditRun(job);
      processed += 1;
    }
    return processed;
  } catch (error) {
    console.error('auditJob.processNextAuditJob failed:', error.message);
    return processed;
  } finally {
    isDraining = false;
  }
}

function startBackgroundScheduler() {
  try {
    if (!envConfig.audit.workerEnabled) {
      return null;
    }
    if (cronTask) {
      return cronTask;
    }

    cronTask = cron.schedule('*/30 * * * * *', async () => {
      try {
        await scheduleDueWebsites(new Date());
        await processNextAuditJob();
      } catch (tickError) {
        console.error('auditJob scheduler tick failed:', tickError.message);
      }
    });

    setImmediate(() => {
      scheduleDueWebsites(new Date())
        .then(() => processNextAuditJob())
        .catch((err) => console.error('Initial background audit tick failed:', err.message));
    });

    console.log('Background audit scheduler started (node-cron, 30s interval)');
    return cronTask;
  } catch (error) {
    console.error('auditJob.startBackgroundScheduler failed:', error.message);
    return null;
  }
}

function stopBackgroundScheduler() {
  try {
    if (cronTask) {
      cronTask.stop();
      cronTask = null;
    }
  } catch (error) {
    console.error('auditJob.stopBackgroundScheduler failed:', error.message);
  }
}

module.exports = {
  getScheduleIntervalMs,
  getScheduleBucketKey,
  computeNextRunAt,
  enqueueWebsiteAudit,
  scheduleDueWebsites,
  executeAuditRun,
  processNextAuditJob,
  startBackgroundScheduler,
  stopBackgroundScheduler,
};
