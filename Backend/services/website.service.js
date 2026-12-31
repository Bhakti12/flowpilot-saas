const { AppError } = require('../configs/error_handler');
const websiteRepository = require('../repositories/website.repository');
const planEnforcementService = require('./plan_enforcement.service');
const urlVerifierService = require('./url_verifier.service');
const auditJobService = require('./audit_job.service');
const aiSuggestionsService = require('./ai_suggestions.service');

function sanitizeWebsite(site) {
  try {
    return {
      id: String(site._id),
      userId: String(site.userId),
      url: site.url,
      domain: site.domain,
      name: site.name || site.domain,
      schedule: site.schedule,
      isActive: site.isActive,
      pausedReason: site.pausedReason,
      lastVerifiedAt: site.lastVerifiedAt,
      nextRunAt: site.nextRunAt,
      lastRunAt: site.lastRunAt,
      lastScore: site.lastScore,
      lastRunStatus: site.lastRunStatus,
      createdAt: site.createdAt,
      updatedAt: site.updatedAt,
    };
  } catch (error) {
    console.error('websiteService.sanitizeWebsite failed:', error.message);
    throw error;
  }
}

async function listUserWebsites(user) {
  try {
    const [websites, effectivePlan] = await Promise.all([
      websiteRepository.findWebsitesByUserId(user.id),
      planEnforcementService.getEffectivePlan(user.id, user.currentPlan),
    ]);

    return {
      websites: websites.map(sanitizeWebsite),
      planLimits: effectivePlan,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.listUserWebsites failed:', error.message);
    }
    throw error;
  }
}

async function addWebsite({ user, url, name = '', schedule = 'daily' }) {
  try {
    const effectivePlan = await planEnforcementService.getEffectivePlan(user.id, user.currentPlan);
    await planEnforcementService.assertCanAddWebsite(user.id, effectivePlan.key);
    planEnforcementService.assertScheduleAllowed(effectivePlan.key, schedule);

    const verified = await urlVerifierService.verifyLivePublicWebsite(url);
    const now = new Date();

    let created;
    try {
      created = await websiteRepository.createWebsite({
        userId: user.id,
        url: verified.url,
        domain: verified.domain,
        name: name.trim() || verified.domain,
        schedule,
        isActive: true,
        pausedReason: null,
        lastVerifiedAt: now,
        nextRunAt: auditJobService.computeNextRunAt(schedule, now),
        lastRunStatus: 'pending',
      });
    } catch (createErr) {
      if (createErr && createErr.code === 11000) {
        throw new AppError('You have already added this website URL', 409);
      }
      throw createErr;
    }

    const queued = await auditJobService.enqueueWebsiteAudit({
      website: created,
      planKey: effectivePlan.key,
      trigger: 'initial',
      referenceDate: now,
    });

    setImmediate(() => {
      auditJobService.processNextAuditJob().catch((err) => {
        console.error('Background worker wakeup failed:', err.message);
      });
    });

    return {
      website: sanitizeWebsite(created),
      initialRunId: queued.run ? String(queued.run._id) : null,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.addWebsite failed:', error.message);
    }
    throw error;
  }
}

async function updateWebsite({ user, websiteId, updates }) {
  try {
    const website = await websiteRepository.findWebsiteByIdAndUserId(websiteId, user.id);
    if (!website) {
      throw new AppError('Website not found', 404);
    }

    const effectivePlan = await planEnforcementService.getEffectivePlan(user.id, user.currentPlan);
    const nextFields = {};

    if (typeof updates.name === 'string') {
      nextFields.name = updates.name.trim() || website.domain;
    }

    if (typeof updates.schedule === 'string' && updates.schedule !== website.schedule) {
      planEnforcementService.assertScheduleAllowed(effectivePlan.key, updates.schedule);
      nextFields.schedule = updates.schedule;
      nextFields.nextRunAt = auditJobService.computeNextRunAt(updates.schedule, new Date());
    }

    if (typeof updates.isActive === 'boolean' && updates.isActive !== website.isActive) {
      if (updates.isActive) {
        await planEnforcementService.assertCanAddWebsite(user.id, effectivePlan.key);
        const scheduleToCheck = nextFields.schedule || website.schedule;
        planEnforcementService.assertScheduleAllowed(effectivePlan.key, scheduleToCheck);
        nextFields.isActive = true;
        nextFields.pausedReason = null;
      } else {
        nextFields.isActive = false;
        nextFields.pausedReason = 'user';
      }
    }

    const updated = await websiteRepository.updateWebsiteById(website._id, nextFields);
    return sanitizeWebsite(updated);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.updateWebsite failed:', error.message);
    }
    throw error;
  }
}

async function deleteWebsite({ user, websiteId }) {
  try {
    const website = await websiteRepository.findWebsiteByIdAndUserId(websiteId, user.id);
    if (!website) {
      throw new AppError('Website not found', 404);
    }

    await Promise.all([
      websiteRepository.deleteAuditRunsByWebsite(website._id),
      websiteRepository.deleteWebsiteById(website._id),
    ]);

    return { deletedId: String(website._id) };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.deleteWebsite failed:', error.message);
    }
    throw error;
  }
}

async function getWebsiteDetail({ user, websiteId }) {
  try {
    const website = await websiteRepository.findWebsiteByIdAndUserId(websiteId, user.id);
    if (!website) {
      throw new AppError('Website not found', 404);
    }

    const [effectivePlan, runHistory] = await Promise.all([
      planEnforcementService.getEffectivePlan(user.id, user.currentPlan),
      websiteRepository.listAuditRunsByWebsite(website._id, user.id, { page: 1, limit: 20 }),
    ]);

    let latestCompletedReport = null;
    if (runHistory.runs.length > 0) {
      const latestCompleted = runHistory.runs.find((r) => r.status === 'completed');
      if (latestCompleted) {
        latestCompletedReport = await websiteRepository.findAuditRunById(
          latestCompleted._id,
          website._id,
          user.id
        );
      }
    }

    return {
      website: sanitizeWebsite(website),
      planLimits: effectivePlan,
      runs: runHistory.runs,
      latestReport: latestCompletedReport,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.getWebsiteDetail failed:', error.message);
    }
    throw error;
  }
}

async function triggerManualAudit({ user, websiteId }) {
  try {
    const website = await websiteRepository.findWebsiteByIdAndUserId(websiteId, user.id);
    if (!website) {
      throw new AppError('Website not found', 404);
    }

    if (!website.isActive) {
      throw new AppError(
        'Cannot run an audit on a paused website. Enable it first or upgrade your plan.',
        400
      );
    }

    const effectivePlan = await planEnforcementService.getEffectivePlan(user.id, user.currentPlan);
    const queued = await auditJobService.enqueueWebsiteAudit({
      website,
      planKey: effectivePlan.key,
      trigger: 'manual',
      referenceDate: new Date(),
    });

    if (!queued.duplicate) {
      await websiteRepository.updateWebsiteById(website._id, {
        lastRunStatus: 'pending',
      });
    }

    setImmediate(() => {
      auditJobService.processNextAuditJob().catch((err) => {
        console.error('Background worker wakeup failed:', err.message);
      });
    });

    return {
      duplicate: queued.duplicate,
      run: queued.run,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.triggerManualAudit failed:', error.message);
    }
    throw error;
  }
}

async function listWebsiteRuns({ user, websiteId, page = 1, limit = 20 }) {
  try {
    const website = await websiteRepository.findWebsiteByIdAndUserId(websiteId, user.id);
    if (!website) {
      throw new AppError('Website not found', 404);
    }

    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));

    const result = await websiteRepository.listAuditRunsByWebsite(website._id, user.id, {
      page: safePage,
      limit: safeLimit,
    });

    return {
      runs: result.runs,
      pagination: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: Math.max(1, Math.ceil(result.total / result.limit)),
      },
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.listWebsiteRuns failed:', error.message);
    }
    throw error;
  }
}

async function getWebsiteRunDetail({ user, websiteId, runId }) {
  try {
    const website = await websiteRepository.findWebsiteByIdAndUserId(websiteId, user.id);
    if (!website) {
      throw new AppError('Website not found', 404);
    }

    const run = await websiteRepository.findAuditRunById(runId, website._id, user.id);
    if (!run) {
      throw new AppError('Audit run not found', 404);
    }

    return run;
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.getWebsiteRunDetail failed:', error.message);
    }
    throw error;
  }
}

async function regenerateRunAiSuggestions({ user, websiteId, runId }) {
  try {
    const website = await websiteRepository.findWebsiteByIdAndUserId(websiteId, user.id);
    if (!website) {
      throw new AppError('Website not found', 404);
    }

    const effectivePlan = await planEnforcementService.getEffectivePlan(user.id, user.currentPlan);
    planEnforcementService.assertCanUseAiSuggestions(effectivePlan.key);

    const run = await websiteRepository.findAuditRunById(runId, website._id, user.id);
    if (!run) {
      throw new AppError('Audit run not found', 404);
    }

    if (!run.report) {
      throw new AppError('Audit report is not available yet for this run', 400);
    }

    const aiSuggestions = await aiSuggestionsService.generateSuggestionsFromReport({
      websiteUrl: website.url,
      report: run.report,
    });

    return await websiteRepository.updateAuditRunAiSuggestions(run._id, aiSuggestions);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('websiteService.regenerateRunAiSuggestions failed:', error.message);
    }
    throw error;
  }
}

module.exports = {
  sanitizeWebsite,
  listUserWebsites,
  addWebsite,
  updateWebsite,
  deleteWebsite,
  getWebsiteDetail,
  triggerManualAudit,
  listWebsiteRuns,
  getWebsiteRunDetail,
  regenerateRunAiSuggestions,
};
