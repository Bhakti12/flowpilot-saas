const { Website, AuditRun } = require('../models');

async function findWebsitesByUserId(userId) {
  try {
    return await Website.find({ userId }).sort({ createdAt: -1 }).lean();
  } catch (error) {
    console.error('websiteRepository.findWebsitesByUserId failed:', error.message);
    throw error;
  }
}

async function findWebsiteByIdAndUserId(websiteId, userId) {
  try {
    return await Website.findOne({ _id: websiteId, userId });
  } catch (error) {
    console.error('websiteRepository.findWebsiteByIdAndUserId failed:', error.message);
    throw error;
  }
}

async function findWebsiteById(websiteId) {
  try {
    return await Website.findById(websiteId);
  } catch (error) {
    console.error('websiteRepository.findWebsiteById failed:', error.message);
    throw error;
  }
}

async function createWebsite(payload) {
  try {
    return await Website.create(payload);
  } catch (error) {
    if (error && error.code !== 11000) {
      console.error('websiteRepository.createWebsite failed:', error.message);
    }
    throw error;
  }
}

async function updateWebsiteById(websiteId, updateFields) {
  try {
    return await Website.findByIdAndUpdate(
      websiteId,
      { $set: updateFields },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('websiteRepository.updateWebsiteById failed:', error.message);
    throw error;
  }
}

async function deleteWebsiteById(websiteId) {
  try {
    return await Website.findByIdAndDelete(websiteId);
  } catch (error) {
    console.error('websiteRepository.deleteWebsiteById failed:', error.message);
    throw error;
  }
}

async function findDueWebsites(now = new Date(), limit = 50) {
  try {
    return await Website.find({
      isActive: true,
      nextRunAt: { $lte: now },
    })
      .sort({ nextRunAt: 1 })
      .limit(limit);
  } catch (error) {
    console.error('websiteRepository.findDueWebsites failed:', error.message);
    throw error;
  }
}

async function createAuditRunIdempotent({
  websiteId,
  userId,
  idempotencyKey,
  priority = 1,
  maxAttempts = 3,
}) {
  try {
    const run = await AuditRun.create({
      websiteId,
      userId,
      idempotencyKey,
      priority,
      status: 'queued',
      maxAttempts,
    });
    return { duplicate: false, run };
  } catch (error) {
    if (error && error.code === 11000) {
      const existing = await AuditRun.findOne({ idempotencyKey }).lean();
      return { duplicate: true, run: existing };
    }
    console.error('websiteRepository.createAuditRunIdempotent failed:', error.message);
    throw error;
  }
}

async function claimNextEligibleAuditRun(now = new Date(), lockDurationMs = 120000) {
  try {
    const lockUntil = new Date(now.getTime() + lockDurationMs);
    return await AuditRun.findOneAndUpdate(
      {
        $or: [
          {
            status: 'queued',
            $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
          },
          {
            status: 'running',
            lockUntil: { $lte: now },
          },
        ],
      },
      {
        $set: {
          status: 'running',
          lockUntil,
          startedAt: now,
        },
      },
      {
        sort: { priority: -1, createdAt: 1 },
        returnDocument: 'after',
      }
    );
  } catch (error) {
    console.error('websiteRepository.claimNextEligibleAuditRun failed:', error.message);
    throw error;
  }
}

async function markAuditRunCompleted(runId, { report, aiSuggestions }) {
  try {
    return await AuditRun.findByIdAndUpdate(
      runId,
      {
        $set: {
          status: 'completed',
          lockUntil: null,
          completedAt: new Date(),
          failureReason: null,
          report,
          aiSuggestions: aiSuggestions || {
            status: 'skipped',
            model: '',
            summary: '',
            recommendations: { seo: [], speed: [], accessibility: [], content: [] },
            generatedAt: null,
          },
        },
      },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('websiteRepository.markAuditRunCompleted failed:', error.message);
    throw error;
  }
}

async function updateAuditRunAiSuggestions(runId, aiSuggestions) {
  try {
    return await AuditRun.findByIdAndUpdate(
      runId,
      { $set: { aiSuggestions } },
      { returnDocument: 'after' }
    ).lean();
  } catch (error) {
    console.error('websiteRepository.updateAuditRunAiSuggestions failed:', error.message);
    throw error;
  }
}

async function scheduleAuditRunRetry(runId, { attemptCount, nextRetryAt, failureReason }) {
  try {
    return await AuditRun.findByIdAndUpdate(
      runId,
      {
        $set: {
          status: 'queued',
          lockUntil: null,
          attemptCount,
          nextRetryAt,
          failureReason,
        },
      },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('websiteRepository.scheduleAuditRunRetry failed:', error.message);
    throw error;
  }
}

async function markAuditRunFailed(runId, { attemptCount, failureReason }) {
  try {
    return await AuditRun.findByIdAndUpdate(
      runId,
      {
        $set: {
          status: 'failed',
          lockUntil: null,
          attemptCount,
          completedAt: new Date(),
          failureReason,
        },
      },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('websiteRepository.markAuditRunFailed failed:', error.message);
    throw error;
  }
}

async function listAuditRunsByWebsite(websiteId, userId, { page = 1, limit = 20 } = {}) {
  try {
    const skip = (page - 1) * limit;
    const filter = { websiteId, userId };
    const [runs, total] = await Promise.all([
      AuditRun.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select(
          'websiteId status priority attemptCount maxAttempts nextRetryAt startedAt completedAt failureReason report.overallScore report.categoryScores aiSuggestions.status createdAt'
        )
        .lean(),
      AuditRun.countDocuments(filter),
    ]);
    return { runs, total, page, limit };
  } catch (error) {
    console.error('websiteRepository.listAuditRunsByWebsite failed:', error.message);
    throw error;
  }
}

async function findAuditRunById(runId, websiteId, userId) {
  try {
    return await AuditRun.findOne({ _id: runId, websiteId, userId }).lean();
  } catch (error) {
    console.error('websiteRepository.findAuditRunById failed:', error.message);
    throw error;
  }
}

async function deleteAuditRunsByWebsite(websiteId) {
  try {
    return await AuditRun.deleteMany({ websiteId });
  } catch (error) {
    console.error('websiteRepository.deleteAuditRunsByWebsite failed:', error.message);
    throw error;
  }
}

module.exports = {
  findWebsitesByUserId,
  findWebsiteByIdAndUserId,
  findWebsiteById,
  createWebsite,
  updateWebsiteById,
  deleteWebsiteById,
  findDueWebsites,
  createAuditRunIdempotent,
  claimNextEligibleAuditRun,
  markAuditRunCompleted,
  updateAuditRunAiSuggestions,
  scheduleAuditRunRetry,
  markAuditRunFailed,
  listAuditRunsByWebsite,
  findAuditRunById,
  deleteAuditRunsByWebsite,
};
