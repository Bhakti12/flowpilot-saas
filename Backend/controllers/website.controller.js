const { sendSuccess } = require('../configs/response');
const websiteService = require('../services/website.service');

async function listWebsites(req, res, next) {
  try {
    const result = await websiteService.listUserWebsites(req.user);
    return sendSuccess(res, {
      message: 'Websites fetched successfully',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function createWebsite(req, res, next) {
  try {
    const result = await websiteService.addWebsite({
      user: req.user,
      url: req.body.url,
      name: req.body.name,
      schedule: req.body.schedule,
    });
    return sendSuccess(res, {
      statusCode: 201,
      message: 'Website verified, added, and initial audit queued',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateWebsite(req, res, next) {
  try {
    const website = await websiteService.updateWebsite({
      user: req.user,
      websiteId: req.params.websiteId,
      updates: req.body,
    });
    return sendSuccess(res, {
      message: 'Website updated successfully',
      data: { website },
    });
  } catch (error) {
    return next(error);
  }
}

async function deleteWebsite(req, res, next) {
  try {
    const result = await websiteService.deleteWebsite({
      user: req.user,
      websiteId: req.params.websiteId,
    });
    return sendSuccess(res, {
      message: 'Website and audit history deleted',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function getWebsiteDetail(req, res, next) {
  try {
    const result = await websiteService.getWebsiteDetail({
      user: req.user,
      websiteId: req.params.websiteId,
    });
    return sendSuccess(res, {
      message: 'Website details fetched successfully',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function triggerAudit(req, res, next) {
  try {
    const result = await websiteService.triggerManualAudit({
      user: req.user,
      websiteId: req.params.websiteId,
    });
    return sendSuccess(res, {
      statusCode: 202,
      message: result.duplicate
        ? 'An audit run is already queued for this minute'
        : 'Audit run queued in background worker',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function listRuns(req, res, next) {
  try {
    const result = await websiteService.listWebsiteRuns({
      user: req.user,
      websiteId: req.params.websiteId,
      page: req.query.page,
      limit: req.query.limit,
    });
    return sendSuccess(res, {
      message: 'Audit run history fetched successfully',
      data: result.runs,
      meta: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

async function getRunDetail(req, res, next) {
  try {
    const run = await websiteService.getWebsiteRunDetail({
      user: req.user,
      websiteId: req.params.websiteId,
      runId: req.params.runId,
    });
    return sendSuccess(res, {
      message: 'Audit run report fetched successfully',
      data: { run },
    });
  } catch (error) {
    return next(error);
  }
}

async function generateAiSuggestions(req, res, next) {
  try {
    const run = await websiteService.regenerateRunAiSuggestions({
      user: req.user,
      websiteId: req.params.websiteId,
      runId: req.params.runId,
    });
    return sendSuccess(res, {
      message: 'AI suggestions generated successfully',
      data: { run },
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listWebsites,
  createWebsite,
  updateWebsite,
  deleteWebsite,
  getWebsiteDetail,
  triggerAudit,
  listRuns,
  getRunDetail,
  generateAiSuggestions,
};
