const envConfig = require('../configs/env_config');

class AiTransientError extends Error {
  constructor(message, statusCode = 503) {
    super(message);
    this.name = 'AiTransientError';
    this.statusCode = statusCode;
    this.transient = true;
  }
}

function getActiveAiProvider() {
  try {
    const configured = envConfig.ai.provider;
    if (['openrouter', 'groq', 'gemini', 'ollama', 'mock'].includes(configured)) {
      return configured;
    }
    if (envConfig.ai.openRouterApiKey) return 'openrouter';
    if (envConfig.ai.groqApiKey) return 'groq';
    if (envConfig.ai.geminiApiKey) return 'gemini';
    return 'mock';
  } catch (error) {
    console.error('aiSuggestions.getActiveAiProvider failed:', error.message);
    return 'mock';
  }
}

function buildCompactReportPayload(websiteUrl, report) {
  try {
    return {
      websiteUrl,
      overallScore: report?.overallScore ?? 0,
      categoryScores: report?.categoryScores || {},
      siteChecks: report?.siteChecks || {},
      coreWebVitals: report?.coreWebVitals || null,
      issues: (report?.issues || []).slice(0, 20),
      pagesSummary: (report?.pagesCrawled || []).map((p) => ({
        url: p.url,
        statusCode: p.statusCode,
        responseTimeMs: p.responseTimeMs,
        pageSizeBytes: p.pageSizeBytes,
        hasTitle: Boolean(p.title),
        titleLength: (p.title || '').length,
        hasMetaDescription: Boolean(p.metaDescription),
        metaDescriptionLength: (p.metaDescription || '').length,
        h1Count: p.headings?.h1Count ?? 0,
        h2Count: p.headings?.h2Count ?? 0,
        missingAltCount: p.missingAltCount ?? 0,
      })),
    };
  } catch (error) {
    console.error('aiSuggestions.buildCompactReportPayload failed:', error.message);
    return { websiteUrl, overallScore: 0 };
  }
}

function buildPrompt(compactReport) {
  try {
    return [
      'You are an expert web performance, SEO, accessibility, and content auditor.',
      'Analyze ONLY the structured JSON audit report below (do not ask for raw HTML).',
      'Return valid JSON with the exact shape:',
      '{"summary":"string","recommendations":{"seo":["string"],"speed":["string"],"accessibility":["string"],"content":["string"]}}',
      'Provide 2 to 4 concise, specific, actionable recommendations per category.',
      `Audit Report JSON:\n${JSON.stringify(compactReport)}`,
    ].join('\n\n');
  } catch (error) {
    console.error('aiSuggestions.buildPrompt failed:', error.message);
    throw error;
  }
}

function parseAiJsonResponse(rawText) {
  try {
    const cleaned = String(rawText || '')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();

    const parsed = JSON.parse(cleaned);
    const recs = parsed.recommendations || {};

    const toStringArray = (val) =>
      Array.isArray(val) ? val.map((item) => String(item).trim()).filter(Boolean).slice(0, 6) : [];

    return {
      summary: String(parsed.summary || 'AI optimization recommendations generated from audit report.').trim(),
      recommendations: {
        seo: toStringArray(recs.seo),
        speed: toStringArray(recs.speed),
        accessibility: toStringArray(recs.accessibility),
        content: toStringArray(recs.content),
      },
    };
  } catch (error) {
    console.error('aiSuggestions.parseAiJsonResponse failed:', error.message);
    throw new Error('Failed to parse structured JSON from AI model');
  }
}

function generateRuleBasedSuggestions(websiteUrl, report) {
  try {
    const seo = [];
    const speed = [];
    const accessibility = [];
    const content = [];

    const checks = report?.siteChecks || {};
    const cwv = report?.coreWebVitals || {};
    const pages = report?.pagesCrawled || [];
    const issues = report?.issues || [];

    if (!checks.robotsTxtFound) {
      seo.push('Add a /robots.txt file at the site root to guide search engine crawlers.');
    }
    if (!checks.sitemapXmlFound) {
      seo.push('Publish an XML sitemap at /sitemap.xml and reference it inside robots.txt.');
    }
    if (!checks.structuredDataFound) {
      seo.push('Add JSON-LD schema.org structured data (Organization, WebSite, or Product) for rich search results.');
    }
    if (pages.some((p) => !p.metaDescription)) {
      seo.push('Add unique 120-160 character <meta name="description"> tags on pages missing descriptions.');
    }
    if (seo.length === 0) {
      seo.push('Verify canonical link tags and Open Graph metadata across all crawled landing pages.');
    }

    if ((checks.responseTimeMs || 0) > 800) {
      speed.push(`Reduce server TTFB (currently ${checks.responseTimeMs}ms) using edge caching, compression, or CDN.`);
    }
    if ((checks.pageSizeBytes || 0) > 500000) {
      speed.push(`Trim HTML payload size (${Math.round(checks.pageSizeBytes / 1024)} KB) by removing inline bloat and enabling Brotli/Gzip.`);
    }
    if ((cwv.lcpMs || 0) > 2500) {
      speed.push(`Optimize Largest Contentful Paint (${cwv.lcpMs}ms) by preloading hero images and deferring non-critical JS.`);
    }
    if (speed.length === 0) {
      speed.push('Preconnect critical third-party origins and serve responsive WebP/AVIF images with explicit dimensions.');
    }

    const totalMissingAlt = pages.reduce((acc, p) => acc + (p.missingAltCount || 0), 0);
    if (totalMissingAlt > 0) {
      accessibility.push(`Add descriptive alt attributes to ${totalMissingAlt} image(s) missing alt text.`);
    }
    if (pages.some((p) => (p.headings?.h1Count || 0) !== 1)) {
      accessibility.push('Ensure each page uses a single clear <h1> followed by sequential <h2>/<h3> heading levels.');
    }
    if (!checks.https) {
      accessibility.push('Serve the site exclusively over HTTPS with HSTS enabled to protect user sessions.');
    }
    if (accessibility.length === 0) {
      accessibility.push('Audit keyboard focus outlines, ARIA landmarks, and color contrast ratios on interactive controls.');
    }

    if (pages.some((p) => !p.title || p.title.length < 20)) {
      content.push('Write descriptive, keyword-focused <title> tags (50-60 characters) on key pages.');
    }
    if (pages.some((p) => (p.headings?.h1Count || 0) === 0)) {
      content.push('Add a clear value-proposition <h1> above the fold on pages missing a primary heading.');
    }
    if ((pages[0]?.internalLinksSample?.length || 0) < 3) {
      content.push('Strengthen internal linking from the homepage to core product, pricing, and documentation pages.');
    }
    if (content.length === 0) {
      content.push('Review above-the-fold copy clarity, CTA placement, and scannable subheadings across crawled pages.');
    }

    return {
      status: 'completed',
      model: 'flowpilot-report-analyzer (rule-based)',
      summary: `Generated targeted recommendations for ${websiteUrl} from overall score ${report?.overallScore ?? 0}/100 and ${issues.length} detected issue(s).`,
      recommendations: {
        seo,
        speed,
        accessibility,
        content,
      },
      generatedAt: new Date(),
    };
  } catch (error) {
    console.error('aiSuggestions.generateRuleBasedSuggestions failed:', error.message);
    throw error;
  }
}

async function fetchJsonWithTimeout(url, options, timeoutMs = 20000) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });

    if (response.status === 429 || response.status >= 500) {
      throw new AiTransientError(`AI provider returned HTTP ${response.status}`, response.status);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const httpErr = new Error(`AI provider error HTTP ${response.status}: ${text.slice(0, 200)}`);
      httpErr.statusCode = response.status;
      throw httpErr;
    }

    return await response.json();
  } catch (error) {
    if (error instanceof AiTransientError || typeof error?.statusCode === 'number') {
      throw error;
    }
    if (error?.name === 'AbortError') {
      throw new AiTransientError('AI model request timed out', 504);
    }
    throw new AiTransientError(`AI request network error: ${error.message}`, 503);
  } finally {
    clearTimeout(timerId);
  }
}

async function resolveAvailableGroqModel(preferredModel) {
  try {
    const listData = await fetchJsonWithTimeout('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${envConfig.ai.groqApiKey}`,
      },
    });
    const candidates = (listData.data || [])
      .map((item) => item.id)
      .filter(
        (id) =>
          typeof id === 'string' &&
          !/(whisper|guard|tts|embed|orpheus|safeguard)/i.test(id)
      );

    const priorityOrder = [
      preferredModel,
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
      'llama-3.1-8b-instant',
      'llama-3.3-70b-versatile',
    ];

    for (const target of priorityOrder) {
      if (target && candidates.includes(target)) {
        return target;
      }
    }

    return candidates[0] || preferredModel;
  } catch (error) {
    console.warn('aiSuggestions.resolveAvailableGroqModel failed:', error.message);
    return preferredModel;
  }
}

async function callGroqChat(modelName, prompt) {
  return await fetchJsonWithTimeout('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${envConfig.ai.groqApiKey}`,
    },
    body: JSON.stringify({
      model: modelName,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
    }),
  });
}

async function callProviderModel(provider, prompt) {
  try {
    if (provider === 'openrouter') {
      const data = await fetchJsonWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${envConfig.ai.openRouterApiKey}`,
          'HTTP-Referer': envConfig.clientUrl,
          'X-Title': 'FlowPilot SaaS',
        },
        body: JSON.stringify({
          model: envConfig.ai.openRouterModel,
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
        }),
      });
      return {
        model: `openrouter:${envConfig.ai.openRouterModel}`,
        text: data.choices?.[0]?.message?.content || '',
      };
    }

    if (provider === 'groq') {
      let modelUsed = envConfig.ai.groqModel;
      let data;
      try {
        data = await callGroqChat(modelUsed, prompt);
      } catch (groqErr) {
        if (groqErr?.statusCode === 404 || groqErr?.statusCode === 400) {
          const discoveredModel = await resolveAvailableGroqModel(modelUsed);
          if (discoveredModel && discoveredModel !== modelUsed) {
            modelUsed = discoveredModel;
            data = await callGroqChat(modelUsed, prompt);
          } else {
            throw groqErr;
          }
        } else {
          throw groqErr;
        }
      }
      return {
        model: `groq:${modelUsed}`,
        text: data.choices?.[0]?.message?.content || '',
      };
    }

    if (provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        envConfig.ai.geminiModel
      )}:generateContent?key=${encodeURIComponent(envConfig.ai.geminiApiKey)}`;
      const data = await fetchJsonWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      });
      return {
        model: `gemini:${envConfig.ai.geminiModel}`,
        text: data.candidates?.[0]?.content?.parts?.[0]?.text || '',
      };
    }

    if (provider === 'ollama') {
      const base = envConfig.ai.ollamaBaseUrl.replace(/\/$/, '');
      const data = await fetchJsonWithTimeout(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: envConfig.ai.ollamaModel,
          prompt,
          format: 'json',
          stream: false,
        }),
      });
      return {
        model: `ollama:${envConfig.ai.ollamaModel}`,
        text: data.response || '',
      };
    }

    return null;
  } catch (error) {
    if (!(error instanceof AiTransientError)) {
      console.error(`aiSuggestions.callProviderModel (${provider}) failed:`, error.message);
    }
    throw error;
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateSuggestionsFromReport({ websiteUrl, report, maxRetries = 2, provider: providerOverride }) {
  try {
    const provider = providerOverride || getActiveAiProvider();

    if (provider === 'mock') {
      return generateRuleBasedSuggestions(websiteUrl, report);
    }

    const compactReport = buildCompactReportPayload(websiteUrl, report);
    const prompt = buildPrompt(compactReport);

    let lastError = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const rawResult = await callProviderModel(provider, prompt);
        const parsed = parseAiJsonResponse(rawResult.text);
        return {
          status: 'completed',
          model: rawResult.model,
          summary: parsed.summary,
          recommendations: parsed.recommendations,
          generatedAt: new Date(),
        };
      } catch (err) {
        lastError = err;
        if (err instanceof AiTransientError && attempt < maxRetries) {
          await sleep(1000 * Math.pow(2, attempt));
          continue;
        }
        break;
      }
    }

    console.warn('AI provider fallback used:', lastError?.message || 'unavailable');
    return generateRuleBasedSuggestions(websiteUrl, report);
  } catch (error) {
    console.error('aiSuggestions.generateSuggestionsFromReport failed:', error.message);
    return {
      status: 'failed',
      model: getActiveAiProvider(),
      summary: `AI suggestion generation failed: ${error.message}`,
      recommendations: { seo: [], speed: [], accessibility: [], content: [] },
      generatedAt: null,
    };
  }
}

module.exports = {
  AiTransientError,
  getActiveAiProvider,
  buildCompactReportPayload,
  parseAiJsonResponse,
  generateRuleBasedSuggestions,
  generateSuggestionsFromReport,
};
