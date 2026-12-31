const express = require('express');
const websiteController = require('../controllers/website.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const {
  validateWebsiteIdParam,
  validateRunIdParam,
  validateCreateWebsite,
  validateUpdateWebsite,
} = require('../validations/website.validation');

const websiteRouter = express.Router();

websiteRouter.use(authenticate);

websiteRouter.get('/', websiteController.listWebsites);
websiteRouter.post('/', validateCreateWebsite, websiteController.createWebsite);
websiteRouter.get('/:websiteId', validateWebsiteIdParam, websiteController.getWebsiteDetail);
websiteRouter.patch('/:websiteId', validateUpdateWebsite, websiteController.updateWebsite);
websiteRouter.delete('/:websiteId', validateWebsiteIdParam, websiteController.deleteWebsite);
websiteRouter.post('/:websiteId/audit', validateWebsiteIdParam, websiteController.triggerAudit);
websiteRouter.get('/:websiteId/runs', validateWebsiteIdParam, websiteController.listRuns);
websiteRouter.get('/:websiteId/runs/:runId', validateRunIdParam, websiteController.getRunDetail);
websiteRouter.post(
  '/:websiteId/runs/:runId/ai-suggestions',
  validateRunIdParam,
  websiteController.generateAiSuggestions
);

module.exports = websiteRouter;
