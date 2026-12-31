const dns = require('dns').promises;
const net = require('net');
const envConfig = require('../configs/env_config');
const { AppError } = require('../configs/error_handler');

const BLOCKED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1']);
const BLOCKED_SUFFIXES = ['.local', '.internal', '.localhost', '.arpa'];

function isPrivateIpv4(ip) {
  try {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  } catch (error) {
    console.error('urlVerifier.isPrivateIpv4 failed:', error.message);
    return true;
  }
}

function isPrivateOrReservedIp(ip) {
  try {
    const normalized = String(ip || '').toLowerCase().trim();
    const version = net.isIP(normalized);
    if (version === 4) {
      return isPrivateIpv4(normalized);
    }
    if (version === 6) {
      if (normalized === '::1' || normalized === '::') return true;
      if (normalized.startsWith('::ffff:')) {
        return isPrivateIpv4(normalized.slice(7));
      }
      if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
        return true;
      }
      return false;
    }
    return true;
  } catch (error) {
    console.error('urlVerifier.isPrivateOrReservedIp failed:', error.message);
    return true;
  }
}

function normalizeAndValidateUrl(rawUrl) {
  try {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      throw new AppError('Website URL is required', 400);
    }

    let candidate = rawUrl.trim();
    if (!/^https?:\/\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    }

    let parsed;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new AppError('Invalid website URL format', 400);
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new AppError('Only http and https URLs are supported', 400);
    }

    const hostname = parsed.hostname.toLowerCase();
    if (
      !hostname ||
      !hostname.includes('.') ||
      BLOCKED_HOSTNAMES.has(hostname) ||
      BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
    ) {
      throw new AppError('Please enter a valid public domain name', 400);
    }

    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      throw new AppError('Private or local IP addresses are not allowed', 400);
    }

    parsed.hash = '';
    const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    const normalizedUrl = `${parsed.origin}${pathname}${parsed.search}`;

    return {
      url: normalizedUrl,
      domain: hostname,
      origin: parsed.origin,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('urlVerifier.normalizeAndValidateUrl failed:', error.message);
      throw new AppError('Invalid website URL', 400);
    }
    throw error;
  }
}

async function resolvePublicDomain(hostname) {
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      throw new AppError(`Domain "${hostname}" could not be resolved`, 400);
    }

    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new AppError('Target domain resolves to a private or non-public IP address', 400);
      }
    }

    return records;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      `Domain "${hostname}" does not exist or could not be resolved via DNS`,
      400
    );
  }
}

async function testWebsiteReachability(targetUrl) {
  try {
    const attemptRequest = async (method) => {
      const controller = new AbortController();
      const timerId = setTimeout(() => controller.abort(), envConfig.audit.timeoutMs);
      try {
        return await fetch(targetUrl, {
          method,
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent': envConfig.audit.userAgent,
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          },
        });
      } finally {
        clearTimeout(timerId);
      }
    };

    let response;
    try {
      response = await attemptRequest('HEAD');
      if ([403, 405, 501].includes(response.status)) {
        response = await attemptRequest('GET');
      }
    } catch (firstError) {
      if (firstError?.name === 'AbortError') {
        throw new AppError('Website test request timed out. Please verify the site is live.', 400);
      }
      response = await attemptRequest('GET');
    }

    if (response.status >= 500) {
      throw new AppError(
        `Website responded with server error HTTP ${response.status}. Please add a healthy live site.`,
        400
      );
    }

    return {
      reachable: true,
      statusCode: response.status,
      finalUrl: response.url || targetUrl,
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (error?.name === 'AbortError') {
      throw new AppError('Website test request timed out. Please verify the site is live.', 400);
    }
    throw new AppError(
      `Unable to reach "${targetUrl}". Please verify the website is live and publicly accessible.`,
      400
    );
  }
}

async function verifyLivePublicWebsite(rawUrl) {
  try {
    const normalized = normalizeAndValidateUrl(rawUrl);
    await resolvePublicDomain(normalized.domain);
    const reachability = await testWebsiteReachability(normalized.url);

    return {
      url: normalized.url,
      domain: normalized.domain,
      statusCode: reachability.statusCode,
      finalUrl: reachability.finalUrl,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('urlVerifier.verifyLivePublicWebsite failed:', error.message);
    }
    throw error;
  }
}

module.exports = {
  isPrivateOrReservedIp,
  normalizeAndValidateUrl,
  resolvePublicDomain,
  testWebsiteReachability,
  verifyLivePublicWebsite,
};
