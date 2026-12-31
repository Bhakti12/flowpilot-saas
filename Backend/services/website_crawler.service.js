const cheerio = require('cheerio');
const envConfig = require('../configs/env_config');
const { resolvePublicDomain } = require('./url_verifier.service');

class CrawlError extends Error {
  constructor(message, { transient = false, statusCode = null } = {}) {
    super(message);
    this.name = 'CrawlError';
    this.transient = transient;
    this.statusCode = statusCode;
  }
}

async function fetchTextWithTimeout(url, timeoutMs = envConfig.audit.timeoutMs) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': envConfig.audit.userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    const text = await response.text();
    const responseTimeMs = Date.now() - start;
    const pageSizeBytes = Buffer.byteLength(text, 'utf8');

    return {
      ok: response.ok,
      statusCode: response.status,
      finalUrl: response.url || url,
      responseTimeMs,
      pageSizeBytes,
      text,
    };
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new CrawlError(`Request timed out after ${timeoutMs}ms for ${url}`, {
        transient: true,
      });
    }
    throw new CrawlError(`Network failure fetching ${url}: ${error.message}`, {
      transient: true,
    });
  } finally {
    clearTimeout(timerId);
  }
}

function parseRobotsTxt(robotsContent) {
  try {
    const lines = String(robotsContent || '').split(/\r?\n/);
    const specificRules = [];
    const wildcardRules = [];
    let currentAgents = [];

    for (const rawLine of lines) {
      const line = rawLine.split('#')[0].trim();
      if (!line) {
        continue;
      }

      const colonIndex = line.indexOf(':');
      if (colonIndex === -1) {
        continue;
      }

      const directive = line.slice(0, colonIndex).trim().toLowerCase();
      const value = line.slice(colonIndex + 1).trim();

      if (directive === 'user-agent') {
        if (currentAgents.length > 0 && specificRules.length + wildcardRules.length > 0) {
          currentAgents = [];
        }
        currentAgents.push(value.toLowerCase());
      } else if (directive === 'disallow' && value) {
        if (currentAgents.some((agent) => agent.includes('flowpilotauditbot'))) {
          specificRules.push(value);
        } else if (currentAgents.includes('*')) {
          wildcardRules.push(value);
        }
      }
    }

    return specificRules.length > 0 ? specificRules : wildcardRules;
  } catch (error) {
    console.error('websiteCrawler.parseRobotsTxt failed:', error.message);
    return [];
  }
}

function isPathAllowedByRobots(pathname, disallowRules) {
  try {
    if (!Array.isArray(disallowRules) || disallowRules.length === 0) {
      return true;
    }
    return !disallowRules.some((rule) => {
      if (rule === '/') return true;
      return pathname.startsWith(rule);
    });
  } catch (error) {
    console.error('websiteCrawler.isPathAllowedByRobots failed:', error.message);
    return true;
  }
}

async function fetchRobotsAndSitemap(origin) {
  try {
    let robotsTxtFound = false;
    let disallowRules = [];
    let sitemapXmlFound = false;

    try {
      const robotsRes = await fetchTextWithTimeout(`${origin}/robots.txt`, 6000);
      if (robotsRes.statusCode >= 200 && robotsRes.statusCode < 300) {
        robotsTxtFound = true;
        disallowRules = parseRobotsTxt(robotsRes.text);
      }
    } catch {
    }

    try {
      const sitemapRes = await fetchTextWithTimeout(`${origin}/sitemap.xml`, 6000);
      if (
        sitemapRes.statusCode >= 200 &&
        sitemapRes.statusCode < 300 &&
        /<urlset|<sitemapindex/i.test(sitemapRes.text)
      ) {
        sitemapXmlFound = true;
      }
    } catch {
    }

    return { robotsTxtFound, disallowRules, sitemapXmlFound };
  } catch (error) {
    console.error('websiteCrawler.fetchRobotsAndSitemap failed:', error.message);
    return { robotsTxtFound: false, disallowRules: [], sitemapXmlFound: false };
  }
}

function extractPageMetrics(pageUrl, html, statusCode, responseTimeMs, pageSizeBytes, baseOrigin) {
  try {
    const $ = cheerio.load(html || '');
    const title = $('title').first().text().trim();
    const metaDescription = ($('meta[name="description"]').attr('content') || '').trim();
    const h1Count = $('h1').length;
    const h2Count = $('h2').length;

    let missingAltCount = 0;
    const images = $('img');
    images.each((_idx, el) => {
      const alt = $(el).attr('alt');
      if (alt === undefined || alt.trim() === '') {
        missingAltCount += 1;
      }
    });

    const internalSet = new Set();
    $('a[href]').each((_idx, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
        return;
      }
      try {
        const resolved = new URL(href, pageUrl);
        if (resolved.origin === baseOrigin && ['http:', 'https:'].includes(resolved.protocol)) {
          resolved.hash = '';
          const cleanPath = resolved.pathname === '/' ? '' : resolved.pathname.replace(/\/+$/, '');
          const normalized = `${resolved.origin}${cleanPath}${resolved.search}`;
          if (normalized !== pageUrl) {
            internalSet.add(normalized);
          }
        }
      } catch {
      }
    });

    const jsonLdCount = $('script[type="application/ld+json"]').length;
    const microdataCount = $('[itemscope], [itemtype*="schema.org"]').length;
    const structuredDataFound = jsonLdCount > 0 || microdataCount > 0;

    return {
      metrics: {
        url: pageUrl,
        statusCode,
        responseTimeMs,
        pageSizeBytes,
        title,
        metaDescription,
        headings: { h1Count, h2Count },
        missingAltCount,
        internalLinksSample: Array.from(internalSet).slice(0, 15),
      },
      totalImages: images.length,
      structuredDataFound,
      discoveredInternalUrls: Array.from(internalSet),
    };
  } catch (error) {
    console.error('websiteCrawler.extractPageMetrics failed:', error.message);
    return {
      metrics: {
        url: pageUrl,
        statusCode,
        responseTimeMs,
        pageSizeBytes,
        title: '',
        metaDescription: '',
        headings: { h1Count: 0, h2Count: 0 },
        missingAltCount: 0,
        internalLinksSample: [],
      },
      totalImages: 0,
      structuredDataFound: false,
      discoveredInternalUrls: [],
    };
  }
}

async function fetchCoreWebVitals(targetUrl, homepageMetrics) {
  const buildMockCwv = (note) => ({
    source: 'mock',
    note,
    performanceScore: homepageMetrics.responseTimeMs < 800 ? 88 : 68,
    lcpMs: Math.min(4500, Math.round(homepageMetrics.responseTimeMs * 2.4 + 450)),
    fcpMs: Math.min(3200, Math.round(homepageMetrics.responseTimeMs * 1.4 + 250)),
    cls: 0.04,
    inpMs: 110,
    ttfbMs: homepageMetrics.responseTimeMs,
  });

  try {
    if (!envConfig.audit.pageSpeedApiKey) {
      return buildMockCwv('Estimated Core Web Vitals (set PAGESPEED_API_KEY for live PageSpeed data)');
    }

    const endpoint = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(
      targetUrl
    )}&strategy=mobile&key=${encodeURIComponent(envConfig.audit.pageSpeedApiKey)}`;

    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(endpoint, { signal: controller.signal });
      if (!res.ok) {
        return buildMockCwv(`PageSpeed API returned HTTP ${res.status}; using fallback estimates`);
      }
      const data = await res.json();
      const audits = data.lighthouseResult?.audits || {};
      const perfCategory = data.lighthouseResult?.categories?.performance?.score;

      return {
        source: 'pagespeed',
        performanceScore:
          typeof perfCategory === 'number' ? Math.round(perfCategory * 100) : null,
        lcpMs: Math.round(audits['largest-contentful-paint']?.numericValue || 0),
        fcpMs: Math.round(audits['first-contentful-paint']?.numericValue || 0),
        cls: Number((audits['cumulative-layout-shift']?.numericValue || 0).toFixed(3)),
        inpMs: Math.round(audits['interaction-to-next-paint']?.numericValue || 0),
        ttfbMs: Math.round(audits['server-response-time']?.numericValue || homepageMetrics.responseTimeMs),
      };
    } finally {
      clearTimeout(timerId);
    }
  } catch (error) {
    console.error('websiteCrawler.fetchCoreWebVitals failed:', error.message);
    return buildMockCwv('PageSpeed request failed; using fallback estimates');
  }
}

function clampScore(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function scoreAuditReport({ siteChecks, pagesCrawled, coreWebVitals }) {
  try {
    const issues = [];
    let performance = 100;
    let seo = 100;
    let accessibility = 100;
    let bestPractices = 100;

    if (!siteChecks.https) {
      bestPractices -= 35;
      seo -= 15;
      issues.push({
        category: 'security',
        severity: 'critical',
        code: 'NO_HTTPS',
        message: 'Website is not served over HTTPS.',
        url: pagesCrawled[0]?.url || '',
      });
    }

    if (!siteChecks.robotsTxtFound) {
      seo -= 10;
      issues.push({
        category: 'seo',
        severity: 'low',
        code: 'MISSING_ROBOTS_TXT',
        message: 'No robots.txt file found at site root.',
        url: pagesCrawled[0]?.url || '',
      });
    }

    if (!siteChecks.sitemapXmlFound) {
      seo -= 10;
      issues.push({
        category: 'seo',
        severity: 'medium',
        code: 'MISSING_SITEMAP_XML',
        message: 'No valid sitemap.xml found at site root.',
        url: pagesCrawled[0]?.url || '',
      });
    }

    if (!siteChecks.structuredDataFound) {
      seo -= 10;
      issues.push({
        category: 'seo',
        severity: 'low',
        code: 'MISSING_STRUCTURED_DATA',
        message: 'No schema.org structured data (JSON-LD or Microdata) detected.',
        url: pagesCrawled[0]?.url || '',
      });
    }

    if (siteChecks.responseTimeMs > 1500) {
      performance -= 25;
      issues.push({
        category: 'performance',
        severity: 'high',
        code: 'SLOW_RESPONSE_TIME',
        message: `Homepage response time was ${siteChecks.responseTimeMs}ms (recommended under 800ms).`,
        url: pagesCrawled[0]?.url || '',
      });
    } else if (siteChecks.responseTimeMs > 800) {
      performance -= 12;
      issues.push({
        category: 'performance',
        severity: 'medium',
        code: 'MODERATE_RESPONSE_TIME',
        message: `Homepage response time was ${siteChecks.responseTimeMs}ms.`,
        url: pagesCrawled[0]?.url || '',
      });
    }

    if (siteChecks.pageSizeBytes > 1500000) {
      performance -= 15;
      issues.push({
        category: 'performance',
        severity: 'medium',
        code: 'LARGE_HTML_DOCUMENT',
        message: `Homepage HTML size is ${(siteChecks.pageSizeBytes / 1024).toFixed(0)} KB.`,
        url: pagesCrawled[0]?.url || '',
      });
    }

    for (const page of pagesCrawled) {
      if (!page.title) {
        seo -= 12;
        issues.push({
          category: 'seo',
          severity: 'high',
          code: 'MISSING_TITLE',
          message: 'Page is missing a <title> tag.',
          url: page.url,
        });
      }

      if (!page.metaDescription) {
        seo -= 8;
        issues.push({
          category: 'seo',
          severity: 'medium',
          code: 'MISSING_META_DESCRIPTION',
          message: 'Page is missing a meta description.',
          url: page.url,
        });
      }

      if (page.headings.h1Count === 0) {
        seo -= 8;
        accessibility -= 8;
        issues.push({
          category: 'content',
          severity: 'medium',
          code: 'MISSING_H1',
          message: 'Page has no <h1> heading.',
          url: page.url,
        });
      } else if (page.headings.h1Count > 1) {
        accessibility -= 4;
        issues.push({
          category: 'accessibility',
          severity: 'low',
          code: 'MULTIPLE_H1',
          message: `Page has ${page.headings.h1Count} <h1> headings (prefer 1 primary H1).`,
          url: page.url,
        });
      }

      if (page.missingAltCount > 0) {
        accessibility -= Math.min(20, page.missingAltCount * 4);
        issues.push({
          category: 'accessibility',
          severity: 'medium',
          code: 'MISSING_IMAGE_ALT',
          message: `${page.missingAltCount} image(s) are missing alt text.`,
          url: page.url,
        });
      }

      if (page.statusCode >= 400) {
        bestPractices -= 15;
        issues.push({
          category: 'security',
          severity: 'high',
          code: 'HTTP_ERROR_PAGE',
          message: `Internal page returned HTTP ${page.statusCode}.`,
          url: page.url,
        });
      }
    }

    if (coreWebVitals?.source === 'pagespeed' && typeof coreWebVitals.performanceScore === 'number') {
      performance = Math.round((performance + coreWebVitals.performanceScore) / 2);
    }

    const categoryScores = {
      performance: clampScore(performance),
      seo: clampScore(seo),
      accessibility: clampScore(accessibility),
      bestPractices: clampScore(bestPractices),
    };

    const overallScore = clampScore(
      (categoryScores.performance +
        categoryScores.seo +
        categoryScores.accessibility +
        categoryScores.bestPractices) /
        4
    );

    return {
      overallScore,
      categoryScores,
      issues,
    };
  } catch (error) {
    console.error('websiteCrawler.scoreAuditReport failed:', error.message);
    throw error;
  }
}

async function runWebsiteAudit(websiteUrl) {
  try {
    const parsed = new URL(websiteUrl);
    const origin = parsed.origin;

    try {
      await resolvePublicDomain(parsed.hostname);
    } catch (dnsErr) {
      throw new CrawlError(dnsErr.message, { transient: true });
    }

    const { robotsTxtFound, disallowRules, sitemapXmlFound } = await fetchRobotsAndSitemap(origin);

    if (!isPathAllowedByRobots(parsed.pathname || '/', disallowRules)) {
      throw new CrawlError('Crawler blocked by site robots.txt policy', {
        transient: false,
        statusCode: 403,
      });
    }

    const homeRes = await fetchTextWithTimeout(websiteUrl);

    if (homeRes.statusCode === 429 || homeRes.statusCode >= 500) {
      throw new CrawlError(`Target site returned HTTP ${homeRes.statusCode}`, {
        transient: true,
        statusCode: homeRes.statusCode,
      });
    }

    if (homeRes.statusCode === 403 || homeRes.statusCode === 401) {
      throw new CrawlError(`Crawler blocked by target site (HTTP ${homeRes.statusCode})`, {
        transient: false,
        statusCode: homeRes.statusCode,
      });
    }

    if (homeRes.statusCode >= 400) {
      throw new CrawlError(`Target URL returned HTTP ${homeRes.statusCode}`, {
        transient: false,
        statusCode: homeRes.statusCode,
      });
    }

    const homeParsed = extractPageMetrics(
      websiteUrl,
      homeRes.text,
      homeRes.statusCode,
      homeRes.responseTimeMs,
      homeRes.pageSizeBytes,
      origin
    );

    const pagesCrawled = [homeParsed.metrics];
    let structuredDataFound = homeParsed.structuredDataFound;

    const internalCandidates = homeParsed.discoveredInternalUrls
      .filter((candidateUrl) => {
        try {
          const u = new URL(candidateUrl);
          return isPathAllowedByRobots(u.pathname || '/', disallowRules);
        } catch {
          return false;
        }
      })
      .slice(0, envConfig.audit.maxInternalPages);

    for (const internalUrl of internalCandidates) {
      try {
        const subRes = await fetchTextWithTimeout(internalUrl, 8000);
        const subParsed = extractPageMetrics(
          internalUrl,
          subRes.text,
          subRes.statusCode,
          subRes.responseTimeMs,
          subRes.pageSizeBytes,
          origin
        );
        pagesCrawled.push(subParsed.metrics);
        if (subParsed.structuredDataFound) {
          structuredDataFound = true;
        }
      } catch {
      }
    }

    const siteChecks = {
      https: parsed.protocol === 'https:',
      statusCode: homeRes.statusCode,
      responseTimeMs: homeRes.responseTimeMs,
      pageSizeBytes: homeRes.pageSizeBytes,
      robotsTxtFound,
      sitemapXmlFound,
      structuredDataFound,
    };

    const coreWebVitals = await fetchCoreWebVitals(websiteUrl, homeParsed.metrics);
    const scored = scoreAuditReport({ siteChecks, pagesCrawled, coreWebVitals });

    return {
      overallScore: scored.overallScore,
      categoryScores: scored.categoryScores,
      siteChecks,
      pagesCrawled,
      coreWebVitals,
      issues: scored.issues,
    };
  } catch (error) {
    if (error instanceof CrawlError) {
      throw error;
    }
    throw new CrawlError(error.message || 'Website audit failed unexpectedly', {
      transient: true,
    });
  }
}

module.exports = {
  CrawlError,
  parseRobotsTxt,
  isPathAllowedByRobots,
  extractPageMetrics,
  scoreAuditReport,
  runWebsiteAudit,
};
