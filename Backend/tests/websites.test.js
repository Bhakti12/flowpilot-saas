const test = require('node:test');
const assert = require('node:assert/strict');

const urlVerifier = require('../services/url_verifier.service');
const websiteCrawler = require('../services/website_crawler.service');
const websiteRepository = require('../repositories/website.repository');
const planEnforcementService = require('../services/plan_enforcement.service');
const auditJobService = require('../services/audit_job.service');
const websiteService = require('../services/website.service');

test('urlVerifier rejects localhost, private IPs, and invalid domains', () => {
  assert.equal(urlVerifier.isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(urlVerifier.isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(urlVerifier.isPrivateOrReservedIp('::1'), true);
  assert.equal(urlVerifier.isPrivateOrReservedIp('93.184.216.34'), false);

  assert.throws(() => urlVerifier.normalizeAndValidateUrl('http://localhost:3000'), {
    statusCode: 400,
  });
  assert.throws(() => urlVerifier.normalizeAndValidateUrl('https://127.0.0.1/test'), {
    statusCode: 400,
  });
  assert.throws(() => urlVerifier.normalizeAndValidateUrl('https://mysite.local'), {
    statusCode: 400,
  });

  const valid = urlVerifier.normalizeAndValidateUrl('example.com/about/#section');
  assert.equal(valid.url, 'https://example.com/about');
  assert.equal(valid.domain, 'example.com');
});

test('websiteCrawler parses robots.txt, extracts HTML metrics, and scores audit reports', () => {
  const rules = websiteCrawler.parseRobotsTxt(
    'User-agent: *\nDisallow: /admin\nDisallow: /private/\n'
  );
  assert.equal(websiteCrawler.isPathAllowedByRobots('/', rules), true);
  assert.equal(websiteCrawler.isPathAllowedByRobots('/admin/users', rules), false);
  assert.equal(websiteCrawler.isPathAllowedByRobots('/pricing', rules), true);

  const html = `
    <html>
      <head>
        <title>FlowPilot Example</title>
        <meta name="description" content="Sample description" />
        <script type="application/ld+json">{"@context":"https://schema.org"}</script>
      </head>
      <body>
        <h1>Main Heading</h1>
        <img src="/a.png" alt="Logo" />
        <img src="/b.png" />
        <a href="/pricing">Pricing</a>
        <a href="https://external.org">External</a>
      </body>
    </html>
  `;

  const extracted = websiteCrawler.extractPageMetrics(
    'https://example.com',
    html,
    200,
    180,
    1024,
    'https://example.com'
  );

  assert.equal(extracted.metrics.title, 'FlowPilot Example');
  assert.equal(extracted.metrics.metaDescription, 'Sample description');
  assert.equal(extracted.metrics.headings.h1Count, 1);
  assert.equal(extracted.metrics.missingAltCount, 1);
  assert.equal(extracted.structuredDataFound, true);
  assert.deepEqual(extracted.discoveredInternalUrls, ['https://example.com/pricing']);

  const scored = websiteCrawler.scoreAuditReport({
    siteChecks: {
      https: true,
      statusCode: 200,
      responseTimeMs: 180,
      pageSizeBytes: 1024,
      robotsTxtFound: true,
      sitemapXmlFound: true,
      structuredDataFound: true,
    },
    pagesCrawled: [extracted.metrics],
    coreWebVitals: { source: 'mock', performanceScore: 88 },
  });

  assert.ok(scored.overallScore >= 80 && scored.overallScore <= 100);
  assert.ok(scored.issues.some((issue) => issue.code === 'MISSING_IMAGE_ALT'));
});

test('websiteService enforces server-side plan schedule and website count limits', async (t) => {
  t.mock.method(planEnforcementService, 'getEffectivePlan', async () => ({
    key: 'free',
    name: 'Free',
    maxWebsites: 1,
    shortestSchedule: 'daily',
    allowedSchedules: ['daily'],
    aiSuggestions: false,
    queuePriority: 1,
  }));

  t.mock.method(websiteRepository, 'findWebsitesByUserId', async () => []);

  const billingRepository = require('../repositories/billing.repository');
  t.mock.method(billingRepository, 'countWebsitesByUser', async () => ({
    active: 0,
    pausedByDowngrade: 0,
    total: 0,
  }));

  await assert.rejects(
    () =>
      websiteService.addWebsite({
        user: { id: 'u1', currentPlan: 'free' },
        url: 'https://example.com',
        schedule: 'hourly',
      }),
    { statusCode: 403 }
  );
});

test('auditJobService handles transient retries with backoff and permanent failures safely', async (t) => {
  const siteId = '65f000000000000000000010';
  const runId = '65f000000000000000000020';

  const bucket1 = auditJobService.getScheduleBucketKey('hourly', new Date('2026-12-31T14:22:00Z'));
  const bucket2 = auditJobService.getScheduleBucketKey('hourly', new Date('2026-12-31T14:49:00Z'));
  assert.equal(bucket1, bucket2);

  t.mock.method(websiteRepository, 'findWebsiteById', async () => ({
    _id: siteId,
    url: 'https://example.com',
  }));
  t.mock.method(websiteRepository, 'updateWebsiteById', async () => ({}));

  let retriedPayload = null;
  let failedPayload = null;

  t.mock.method(websiteRepository, 'scheduleAuditRunRetry', async (_id, payload) => {
    retriedPayload = payload;
    return { status: 'queued', ...payload };
  });
  t.mock.method(websiteRepository, 'markAuditRunFailed', async (_id, payload) => {
    failedPayload = payload;
    return { status: 'failed', ...payload };
  });

  t.mock.method(websiteCrawler, 'runWebsiteAudit', async () => {
    throw new websiteCrawler.CrawlError('Timed out', { transient: true });
  });

  const retryResult = await auditJobService.executeAuditRun({
    _id: runId,
    websiteId: siteId,
    userId: 'u1',
    attemptCount: 0,
    maxAttempts: 3,
  });
  assert.equal(retryResult.status, 'queued');
  assert.equal(retriedPayload.attemptCount, 1);
  assert.ok(retriedPayload.nextRetryAt instanceof Date);

  t.mock.method(websiteCrawler, 'runWebsiteAudit', async () => {
    throw new websiteCrawler.CrawlError('Blocked 403', { transient: false, statusCode: 403 });
  });

  const failResult = await auditJobService.executeAuditRun({
    _id: runId,
    websiteId: siteId,
    userId: 'u1',
    attemptCount: 1,
    maxAttempts: 3,
  });
  assert.equal(failResult.status, 'failed');
  assert.equal(failedPayload.failureReason, 'Blocked 403');
});
