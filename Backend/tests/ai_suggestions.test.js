const test = require('node:test');
const assert = require('node:assert/strict');

const aiSuggestionsService = require('../services/ai_suggestions.service');
const websiteRepository = require('../repositories/website.repository');
const planEnforcementService = require('../services/plan_enforcement.service');
const websiteCrawler = require('../services/website_crawler.service');
const auditJobService = require('../services/audit_job.service');
const websiteService = require('../services/website.service');

const SAMPLE_REPORT = {
  overallScore: 76,
  categoryScores: { performance: 78, seo: 70, accessibility: 75, bestPractices: 80 },
  siteChecks: {
    https: true,
    statusCode: 200,
    responseTimeMs: 950,
    pageSizeBytes: 620000,
    robotsTxtFound: false,
    sitemapXmlFound: false,
    structuredDataFound: false,
  },
  coreWebVitals: { source: 'mock', lcpMs: 2700, fcpMs: 1400, cls: 0.04, inpMs: 110, ttfbMs: 950 },
  pagesCrawled: [
    {
      url: 'https://example.com',
      statusCode: 200,
      responseTimeMs: 950,
      pageSizeBytes: 620000,
      title: 'Example',
      metaDescription: '',
      headings: { h1Count: 0, h2Count: 1 },
      missingAltCount: 2,
      internalLinksSample: ['https://example.com/about'],
    },
  ],
  issues: [{ category: 'seo', severity: 'medium', code: 'MISSING_SITEMAP_XML', message: 'Missing sitemap' }],
};

test('aiSuggestionsService builds compact report without raw HTML and parses AI JSON', () => {
  const compact = aiSuggestionsService.buildCompactReportPayload('https://example.com', SAMPLE_REPORT);
  assert.equal(compact.websiteUrl, 'https://example.com');
  assert.equal(compact.overallScore, 76);
  assert.equal(compact.pagesSummary[0].missingAltCount, 2);
  assert.equal(compact.pagesSummary[0].rawHtml, undefined);

  const parsed = aiSuggestionsService.parseAiJsonResponse(
    '```json\n{"summary":"Improve SEO and speed.","recommendations":{"seo":["Add sitemap"],"speed":["Enable caching"],"accessibility":["Add alt text"],"content":["Add H1"]}}\n```'
  );
  assert.equal(parsed.summary, 'Improve SEO and speed.');
  assert.deepEqual(parsed.recommendations.seo, ['Add sitemap']);
  assert.deepEqual(parsed.recommendations.speed, ['Enable caching']);
  assert.deepEqual(parsed.recommendations.accessibility, ['Add alt text']);
  assert.deepEqual(parsed.recommendations.content, ['Add H1']);
});

test('aiSuggestionsService generates structured recommendations across all 4 categories', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Optimize metadata and image alt tags.',
                recommendations: {
                  seo: ['Add sitemap.xml'],
                  speed: ['Reduce server TTFB'],
                  accessibility: ['Add image alt attributes'],
                  content: ['Add a clear H1 heading'],
                },
              }),
            },
          },
        ],
      };
    },
  }));

  const result = await aiSuggestionsService.generateSuggestionsFromReport({
    websiteUrl: 'https://example.com',
    report: SAMPLE_REPORT,
  });

  assert.equal(result.status, 'completed');
  assert.ok(result.recommendations.seo.length > 0);
  assert.ok(result.recommendations.speed.length > 0);
  assert.ok(result.recommendations.accessibility.length > 0);
  assert.ok(result.recommendations.content.length > 0);

  const fallbackResult = aiSuggestionsService.generateRuleBasedSuggestions(
    'https://example.com',
    SAMPLE_REPORT
  );
  assert.equal(fallbackResult.status, 'completed');
  assert.ok(fallbackResult.recommendations.seo.length > 0);
});

test('auditJobService skips AI on Free plan and generates AI suggestions on Pro/Business', async (t) => {
  const siteId = '65f000000000000000000031';
  const runId = '65f000000000000000000032';

  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Pro AI summary.',
                recommendations: {
                  seo: ['Add robots.txt'],
                  speed: ['Enable caching'],
                  accessibility: ['Fix H1'],
                  content: ['Improve title'],
                },
              }),
            },
          },
        ],
      };
    },
  }));

  t.mock.method(websiteRepository, 'findWebsiteById', async () => ({
    _id: siteId,
    url: 'https://example.com',
  }));
  t.mock.method(websiteRepository, 'updateWebsiteById', async () => ({}));
  t.mock.method(websiteCrawler, 'runWebsiteAudit', async () => SAMPLE_REPORT);

  let completedPayload = null;
  let updatedAiPayload = null;

  t.mock.method(websiteRepository, 'markAuditRunCompleted', async (_id, payload) => {
    completedPayload = payload;
    return { _id: runId, status: 'completed', ...payload };
  });
  t.mock.method(websiteRepository, 'updateAuditRunAiSuggestions', async (_id, ai) => {
    updatedAiPayload = ai;
    return { _id: runId, status: 'completed', report: SAMPLE_REPORT, aiSuggestions: ai };
  });

  t.mock.method(planEnforcementService, 'getEffectivePlan', async () => ({
    key: 'free',
    aiSuggestions: false,
  }));

  await auditJobService.executeAuditRun({ _id: runId, websiteId: siteId, userId: 'u-free' });
  assert.equal(completedPayload.aiSuggestions.status, 'skipped');
  assert.equal(updatedAiPayload, null);

  t.mock.method(planEnforcementService, 'getEffectivePlan', async () => ({
    key: 'pro',
    aiSuggestions: true,
  }));

  const proResult = await auditJobService.executeAuditRun({
    _id: runId,
    websiteId: siteId,
    userId: 'u-pro',
  });
  assert.equal(completedPayload.aiSuggestions.status, 'pending');
  assert.equal(proResult.aiSuggestions.status, 'completed');
  assert.ok(proResult.aiSuggestions.recommendations.seo.length > 0);
});

test('websiteService.regenerateRunAiSuggestions enforces Pro/Business plan and analyzes saved report', async (t) => {
  const siteId = '65f000000000000000000041';
  const runId = '65f000000000000000000042';

  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Business AI summary.',
                recommendations: {
                  seo: ['Add schema.org'],
                  speed: ['Optimize LCP'],
                  accessibility: ['Add alt text'],
                  content: ['Expand meta description'],
                },
              }),
            },
          },
        ],
      };
    },
  }));

  t.mock.method(websiteRepository, 'findWebsiteByIdAndUserId', async () => ({
    _id: siteId,
    url: 'https://example.com',
  }));
  t.mock.method(websiteRepository, 'findAuditRunById', async () => ({
    _id: runId,
    report: SAMPLE_REPORT,
  }));

  let planKey = 'free';
  t.mock.method(planEnforcementService, 'getEffectivePlan', async () => ({
    key: planKey,
    aiSuggestions: planKey !== 'free',
  }));

  await assert.rejects(
    () =>
      websiteService.regenerateRunAiSuggestions({
        user: { id: 'u1', currentPlan: 'free' },
        websiteId: siteId,
        runId,
      }),
    { statusCode: 403 }
  );

  planKey = 'business';
  t.mock.method(websiteRepository, 'updateAuditRunAiSuggestions', async (_id, ai) => ({
    _id: runId,
    report: SAMPLE_REPORT,
    aiSuggestions: ai,
  }));

  const regenerated = await websiteService.regenerateRunAiSuggestions({
    user: { id: 'u1', currentPlan: 'business' },
    websiteId: siteId,
    runId,
  });
  assert.equal(regenerated.aiSuggestions.status, 'completed');
  assert.ok(regenerated.aiSuggestions.recommendations.speed.length > 0);
});

test('aiSuggestionsService discovers an available Groq model on 404 model_not_found', async (t) => {
  const envConfig = require('../configs/env_config');

  let chatCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    const urlStr = String(url);
    if (urlStr.endsWith('/openai/v1/models')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: [{ id: 'whisper-large-v3' }, { id: 'llama-3.1-8b-instant' }],
          };
        },
      };
    }

    chatCalls += 1;
    if (chatCalls === 1) {
      return {
        ok: false,
        status: 404,
        async text() {
          return '{"error":{"code":"model_not_found"}}';
        },
      };
    }

    return {
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Groq discovered model worked.',
                  recommendations: {
                    seo: ['Add robots.txt'],
                    speed: ['Optimize TTFB'],
                    accessibility: ['Fix H1'],
                    content: ['Update title'],
                  },
                }),
              },
            },
          ],
        };
      },
    };
  });

  assert.ok(envConfig.ai.groqModel);
  const res = await aiSuggestionsService.generateSuggestionsFromReport({
    websiteUrl: 'https://example.com',
    report: SAMPLE_REPORT,
    provider: 'groq',
  });

  assert.equal(res.status, 'completed');
  assert.equal(res.model, 'groq:llama-3.1-8b-instant');
  assert.equal(res.summary, 'Groq discovered model worked.');
});
