// Tests for src/cmc.mjs — retry/backoff and key gating.
// Retry behaviour is exercised through a stubbed fetch implementation
// (stdlib only); the localhost-server variant is covered implicitly by
// the live end-to-end run recorded in VERIFICATION.md.
// Run: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CmcClient, KeyRequiredError, RETRY_DELAYS_MS } from '../src/cmc.mjs';

// Shrink the backoff for tests by monkey-patching the exported schedule.
RETRY_DELAYS_MS.splice(0, RETRY_DELAYS_MS.length, 5, 10, 15);

const okBody = (data) => ({
  status: { timestamp: '2026-11-28T00:00:00Z', error_code: 0, error_message: '', credit_count: 1 },
  data,
});

test('retry behaviour is exercised through a stubbed fetch implementation', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    if (calls <= 2) {
      return { ok: false, status: 500, json: async () => ({ status: { error_code: 500, error_message: 'INTERNAL_SERVER_ERROR' } }) };
    }
    return { ok: true, status: 200, json: async () => okBody({ value: 9 }) };
  };
  const client = new CmcClient({ apiKey: '', fetchImpl: fakeFetch });
  const body = await client.fearGreed();
  assert.equal(body.data.value, 9);
  assert.equal(calls, 3);
  assert.equal(client.creditsUsed, 1);
});

test('client gives up after the retry budget and reports retryable', async () => {
  const fakeFetch = async () => ({
    ok: false,
    status: 429,
    json: async () => ({ status: { error_code: 1022, error_message: 'limit for anonymous access' } }),
  });
  const client = new CmcClient({ apiKey: '', fetchImpl: fakeFetch });
  await assert.rejects(() => client.fearGreed(), (err) => {
    assert.equal(err.retryable, true);
    assert.match(err.message, /1022/);
    return true;
  });
});

test('401/403 auth errors are NOT retried', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    return {
      ok: false,
      status: 403,
      json: async () => ({ status: { error_code: 1005, error_message: 'An API Key is required' } }),
    };
  };
  const client = new CmcClient({ apiKey: '', fetchImpl: fakeFetch });
  await assert.rejects(() => client.fearGreed(), (err) => {
    assert.equal(err.retryable, false);
    return true;
  });
  assert.equal(calls, 1);
});

test('string error_code "0" counts as success (fear-and-greed v3 quirk)', async () => {
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      status: { timestamp: '2026-11-28T00:00:00Z', error_code: '0', error_message: '', credit_count: '1' },
      data: { value: 9, value_classification: 'Extreme fear' },
    }),
  });
  const client = new CmcClient({ apiKey: '', fetchImpl: fakeFetch });
  const body = await client.fearGreed();
  assert.equal(body.data.value, 9);
  assert.equal(client.creditsUsed, 1);
});

test('quotesLatest throws KeyRequiredError without a key, before any fetch', async () => {
  let calls = 0;
  const client = new CmcClient({ apiKey: '', fetchImpl: async () => { calls += 1; throw new Error('should not be called'); } });
  await assert.rejects(() => client.quotesLatest(['BTC']), KeyRequiredError);
  assert.equal(calls, 0);
  await assert.rejects(() => client.trendingToken(), KeyRequiredError);
  await assert.rejects(() => client.mapSymbols(['BTC']), KeyRequiredError);
});

test('quotesLatest uses the keyed base with the API key header', async () => {
  let seenUrl = '';
  let seenKey = '';
  const fakeFetch = async (url, opts) => {
    seenUrl = url;
    seenKey = opts.headers['X-CMC_PRO_API_KEY'];
    return { ok: true, status: 200, json: async () => okBody({ BTC: { symbol: 'BTC' } }) };
  };
  const client = new CmcClient({ apiKey: 'test-key-123', fetchImpl: fakeFetch });
  const body = await client.quotesLatest(['BTC', 'ETH']);
  assert.match(seenUrl, /pro-api\.coinmarketcap\.com\/v1\/cryptocurrency\/quotes\/latest/);
  assert.match(seenUrl, /symbol=BTC%2CETH/);
  assert.equal(seenKey, 'test-key-123');
  assert.equal(body.data.BTC.symbol, 'BTC');
});

test('listingsLatest goes keyless without a key and keyed with one', async () => {
  const seen = [];
  const fakeFetch = async (url) => {
    seen.push(url);
    return { ok: true, status: 200, json: async () => okBody([]) };
  };
  const anon = new CmcClient({ apiKey: '', fetchImpl: fakeFetch });
  await anon.listingsLatest(5);
  assert.match(seen[0], /public-api\/v1\/cryptocurrency\/listings\/latest\?limit=5/);
  const keyed = new CmcClient({ apiKey: 'k', fetchImpl: fakeFetch });
  await keyed.listingsLatest(5);
  assert.match(seen[1], /pro-api\.coinmarketcap\.com\/v1\/cryptocurrency\/listings\/latest\?limit=5/);
  assert.doesNotMatch(seen[1], /public-api/);
});
