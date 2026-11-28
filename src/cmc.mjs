// AURA — CMC API client (Node stdlib only, no dependencies).
//
// Two surfaces:
//   * KEYLESS public API: https://pro-api.coinmarketcap.com/public-api
//     No key, no account. Works for listings/latest and fear-and-greed v3
//     (verified live from this VM, 28 Nov 2026), but the anonymous pool is
//     shared per IP and flaky: the same call has returned 200, 429
//     ("You've reached the limit for anonymous access", error 1022) and
//     HTTP 500 INTERNAL_SERVER_ERROR within minutes. Every call therefore
//     retries with exponential backoff and the agent falls back to cache.
//   * KEYED API: https://pro-api.coinmarketcap.com (X-CMC_PRO_API_KEY).
//     Required for quotes/latest (403 without a key, verified) and map
//     (0 credits, verified live on the Basic plan 2026-11-29). Community
//     trending is NOT on the Basic plan: it returns HTTP 403 error 1006
//     ("Your API Key subscription plan doesn't support this endpoint"),
//     verified live 2026-11-29; the agent catches that failure and the
//     briefing continues without a trending section. The key is read ONLY
//     from the CMC_API_KEY environment variable; it is never logged and
//     never written to disk by this module.

export const KEYLESS_BASE = 'https://pro-api.coinmarketcap.com/public-api';
export const KEYED_BASE = 'https://pro-api.coinmarketcap.com';

// Backoff schedule (ms) between attempts. Keyless 429s from the shared IP
// pool can take tens of seconds to clear, so the schedule is generous.
// The attempt budget is derived from this array at call time so tests can
// shrink the schedule without changing production behaviour.
export const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000, 40000];

export class CmcError extends Error {
  constructor(message, { status = null, code = null, retryable = false } = {}) {
    super(message);
    this.name = 'CmcError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

export class KeyRequiredError extends CmcError {
  constructor(endpoint) {
    super(
      `Endpoint ${endpoint} requires a CMC API key (set CMC_API_KEY). ` +
        'Keyless access returns HTTP 403 for it.',
      { status: 403, code: 1005, retryable: false },
    );
    this.name = 'KeyRequiredError';
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A response is worth retrying when the failure is transient: rate limit,
// server-side hiccup, or a network error. Auth failures (401/403) are
// final — retrying them only burns the caller's time.
function isRetryableStatus(status) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export class CmcClient {
  constructor({ apiKey = process.env.CMC_API_KEY || '', fetchImpl = fetch } = {}) {
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
    this.creditsUsed = 0; // sum of status.credit_count across successful calls
    this.callsMade = 0;
  }

  get hasKey() {
    return this.apiKey.length > 0;
  }

  // Low-level GET with retries. Returns the parsed JSON body. Throws
  // CmcError (retryable=false) when the API itself reports an error.
  async get(path, { keyed = false } = {}) {
    const base = keyed ? KEYED_BASE : KEYLESS_BASE;
    const url = `${base}${path}`;
    const headers = { Accept: 'application/json' };
    if (keyed) headers['X-CMC_PRO_API_KEY'] = this.apiKey;

    const maxAttempts = RETRY_DELAYS_MS.length + 1;
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let res;
      try {
        res = await this.fetchImpl(url, { headers });
      } catch (err) {
        // Network failure (DNS, connect, timeout): retryable.
        lastError = new CmcError(`Network error calling ${path}: ${err.message}`, {
          retryable: true,
        });
        if (attempt < maxAttempts) {
          await sleep(RETRY_DELAYS_MS[attempt - 1]);
          continue;
        }
        throw lastError;
      }

      this.callsMade += 1;
      let body;
      try {
        body = await res.json();
      } catch {
        lastError = new CmcError(`Non-JSON response from ${path} (HTTP ${res.status})`, {
          status: res.status,
          retryable: isRetryableStatus(res.status),
        });
        if (lastError.retryable && attempt < maxAttempts) {
          await sleep(RETRY_DELAYS_MS[attempt - 1]);
          continue;
        }
        throw lastError;
      }

      const status = body?.status ?? {};
      // NOTE: CMC is inconsistent about types — listings/latest returns
      // error_code as a NUMBER (0) while fear-and-greed v3 returns the
      // STRING "0". Normalise with Number() or a successful v3 response
      // is misread as a failure. Same for credit_count.
      const errorCode =
        status.error_code === undefined || status.error_code === null
          ? null
          : Number(status.error_code);
      const creditCount = Number(status.credit_count);
      if (Number.isFinite(creditCount)) this.creditsUsed += creditCount;

      if (res.ok && errorCode === 0) return body;

      const code = errorCode ?? res.status;
      const message = status.error_message || `HTTP ${res.status}`;
      const retryable = isRetryableStatus(res.status) || res.status === 429;
      lastError = new CmcError(`CMC ${path} failed: ${message} (code ${code})`, {
        status: res.status,
        code,
        retryable,
      });
      if (retryable && attempt < maxAttempts) {
        await sleep(RETRY_DELAYS_MS[attempt - 1]);
        continue;
      }
      throw lastError;
    }
    throw lastError;
  }

  // --- Keyless-verified endpoints ---------------------------------------
  // Top coins by market cap. Verified keyless 2026-11-28 (BTC $59,574.25,
  // 100 rows, 142 KB). 1 credit per 250 results on keyed calls.
  async listingsLatest(limit = 100, convert = 'USD') {
    return this.get(
      `/v1/cryptocurrency/listings/latest?limit=${limit}&convert=${encodeURIComponent(convert)}`,
      { keyed: this.hasKey },
    );
  }

  // Fear & Greed index, v3. Verified keyless 2026-11-28 (value 9,
  // "Extreme fear"). NOTE: the v1 endpoint is flaky (HTTP 200 with
  // error 500 "The system is busy") — always use v3.
  async fearGreed() {
    return this.get('/v3/fear-and-greed/latest', { keyed: this.hasKey });
  }

  // Global market totals. Keyless sometimes works (verified 200 on
  // 2026-11-28) and sometimes 500s, so: keyed when a key exists, keyless
  // with retries otherwise.
  async globalMetrics(convert = 'USD') {
    return this.get(`/v1/global-metrics/quotes/latest?convert=${encodeURIComponent(convert)}`, {
      keyed: this.hasKey,
    });
  }

  // --- Keyed-only endpoints ---------------------------------------------
  // Per-coin detail. Keyless returns 403 error 1005 (verified).
  async quotesLatest(symbols, convert = 'USD') {
    if (!this.hasKey) throw new KeyRequiredError('/v1/cryptocurrency/quotes/latest');
    const list = Array.isArray(symbols) ? symbols.join(',') : symbols;
    return this.get(
      `/v1/cryptocurrency/quotes/latest?symbol=${encodeURIComponent(list)}&convert=${encodeURIComponent(convert)}`,
      { keyed: true },
    );
  }

  // Trending tokens from the community. 0 credits, but NOT on the Basic
  // plan: live 2026-11-29 it returns HTTP 403 error 1006. The agent
  // catches that failure; the briefing continues without trending.
  async trendingToken() {
    if (!this.hasKey) throw new KeyRequiredError('/v1/community/trending/token');
    return this.get('/v1/community/trending/token', { keyed: true });
  }

  // Symbol -> CMC id resolution. 0 credits.
  async mapSymbols(symbols) {
    if (!this.hasKey) throw new KeyRequiredError('/v1/cryptocurrency/map');
    const list = Array.isArray(symbols) ? symbols.join(',') : symbols;
    return this.get(`/v1/cryptocurrency/map?symbol=${encodeURIComponent(list)}`, { keyed: true });
  }
}
