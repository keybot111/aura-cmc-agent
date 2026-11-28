// AURA — daily briefing agent.
//   node src/agent.mjs run [--date YYYY-MM-DD] [--fixtures]
//   node src/agent.mjs run --help
//
// One run: fetch CMC data (keyless first; keyed endpoints only when
// CMC_API_KEY is set) -> compute signals -> write
// public/briefing-YYYY-MM-DD.{md,json,html} + public/index.html (latest)
// and public/latest.json. Raw responses are cached under data/cache/.
//
// Failure policy (the keyless pool is flaky — see src/cmc.mjs):
//   * a fetch that fails after retries falls back to cache < 24h old
//     and the briefing is labelled "cached" for that section;
//   * if even the cache is missing/stale for the core listings data,
//     the run exits non-zero and writes nothing — a wrong briefing is
//     worse than no briefing.
//   * --fixtures builds from data/fixtures/ (offline demo / tests).

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CmcClient } from './cmc.mjs';
import { CACHE_DIR, FIXTURE_DIR, PUBLIC_DIR, CACHE_MAX_AGE_MS } from './paths.mjs';
import {
  topMovers,
  breadth,
  marketSnapshot,
  derivedBtcDominance,
  sentimentDivergence,
  trendingOverlap,
  momentumWatch,
} from './signals.mjs';
import { renderMarkdown, renderHtml } from './render.mjs';

export { ROOT, CACHE_DIR, FIXTURE_DIR, PUBLIC_DIR, CACHE_MAX_AGE_MS } from './paths.mjs';

const utcDate = (d = new Date()) => d.toISOString().slice(0, 10);

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

async function writeJson(file, obj) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

// A cached response is usable when it exists and is younger than 24h.
export function cacheIsFresh(entry, now = Date.now()) {
  if (!entry || typeof entry.fetchedAt !== 'number') return false;
  return now - entry.fetchedAt <= CACHE_MAX_AGE_MS;
}

// Fetch one dataset with cache fallback. Returns { data, asOf, stale }.
// Throws only when there is neither live data nor usable cache.
async function fetchWithCache(client, name, fetcher, cacheFile, { fromFixtures = false } = {}) {
  const readCache = async () => {
    if (!existsSync(cacheFile)) return null;
    try {
      return await readJson(cacheFile);
    } catch {
      return null;
    }
  };
  const saveCache = async (body) => {
    const entry = { fetchedAt: Date.now(), body };
    await writeJson(cacheFile, entry);
    return entry;
  };

  if (fromFixtures) {
    const fixtureName =
      name === 'listings'
        ? 'listings-latest-100.json'
        : name === 'fearGreed'
          ? 'fear-greed-v3.json'
          : 'global-metrics-keyless.json';
    const fixture = path.join(FIXTURE_DIR, fixtureName);
    if (!existsSync(fixture)) throw new Error(`Fixture missing: ${fixture}`);
    const body = await readJson(fixture);
    return { data: body.data, asOf: body.status?.timestamp ?? null, stale: false, source: 'fixture' };
  }

  try {
    const body = await fetcher();
    const entry = await saveCache(body);
    return { data: body.data, asOf: body.status?.timestamp ?? null, stale: false, source: 'live', entry };
  } catch (err) {
    const cached = await readCache();
    if (cached && cacheIsFresh(cached)) {
      return {
        data: cached.body.data,
        asOf: cached.body.status?.timestamp ?? null,
        stale: true,
        source: 'cache',
        error: err.message,
      };
    }
    throw new Error(
      `${name}: live fetch failed (${err.message}) and no fresh cache is available`,
    );
  }
}

export async function buildBriefing({ client, date = utcDate(), fromFixtures = false } = {}) {
  const results = {};
  const errors = [];

  // Core: listings. Without it there is no briefing.
  try {
    results.listings = await fetchWithCache(
      client,
      'listings',
      () => client.listingsLatest(100),
      path.join(CACHE_DIR, 'listings.json'),
      { fromFixtures },
    );
  } catch (err) {
    throw new Error(`Cannot build briefing: ${err.message}`);
  }

  // Sentiment: nice to have, briefing survives without it.
  try {
    results.fearGreed = await fetchWithCache(
      client,
      'fearGreed',
      () => client.fearGreed(),
      path.join(CACHE_DIR, 'fear-greed.json'),
      { fromFixtures },
    );
  } catch (err) {
    errors.push(`fear-greed unavailable: ${err.message}`);
    results.fearGreed = { data: null, asOf: null, stale: false };
  }

  // Global metrics: nice to have; keyless is flaky, keyed is reliable.
  try {
    results.globalMetrics = await fetchWithCache(
      client,
      'globalMetrics',
      () => client.globalMetrics(),
      path.join(CACHE_DIR, 'global-metrics.json'),
      { fromFixtures },
    );
  } catch (err) {
    errors.push(`global-metrics unavailable: ${err.message}`);
    results.globalMetrics = { data: null, asOf: null, stale: false };
  }

  // Keyed-only extras: quotes for the watchlist + trending tokens.
  let trending = null;
  if (client.hasKey && !fromFixtures) {
    try {
      const body = await client.trendingToken();
      await writeJson(path.join(CACHE_DIR, 'trending.json'), { fetchedAt: Date.now(), body });
      trending = body.data?.map?.((t) => t.symbol).filter(Boolean) ?? [];
    } catch (err) {
      errors.push(`trending unavailable: ${err.message}`);
    }
  }

  const listings = results.listings.data ?? [];
  const movers = topMovers(listings, 5);
  const snap = marketSnapshot(listings);
  const fg = results.fearGreed.data;
  const gm = results.globalMetrics.data;
  const divergence = sentimentDivergence(fg?.value ?? null, snap.btc?.change24h ?? null);

  const briefing = {
    date,
    generatedAt: new Date().toISOString(),
    keyMode: client.hasKey ? 'keyed' : 'keyless',
    creditsUsed: client.creditsUsed,
    dataAsOf: {
      listings: results.listings.asOf,
      fearGreed: results.fearGreed.asOf,
      globalMetrics: results.globalMetrics.asOf,
    },
    stale: {
      listings: results.listings.stale,
      fearGreed: results.fearGreed.stale,
      globalMetrics: results.globalMetrics.stale,
    },
    sources: [
      'GET /v1/cryptocurrency/listings/latest (keyless, verified live)',
      'GET /v3/fear-and-greed/latest (keyless, verified live)',
      'GET /v1/global-metrics/quotes/latest (keyed; keyless flaky)',
      ...(client.hasKey ? ['GET /v1/community/trending/token (keyed, 0 credits)'] : []),
    ],
    errors,
    fearGreed: fg
      ? { value: fg.value, classification: fg.value_classification, updateTime: fg.update_time }
      : null,
    global: gm
      ? {
          totalMarketCap: gm.quote?.USD?.total_market_cap ?? null,
          totalMarketCapChange24h: gm.quote?.USD?.total_market_cap_yesterday_percentage_change ?? null,
          totalVolume24h: gm.quote?.USD?.total_volume_24h ?? null,
          btcDominance: gm.btc_dominance ?? null,
          ethDominance: gm.eth_dominance ?? null,
          activeCryptocurrencies: gm.active_cryptocurrencies ?? null,
        }
      : null,
    snapshot: snap,
    derivedBtcDominance: gm ? null : derivedBtcDominance(listings),
    movers,
    breadth: breadth(listings),
    divergence,
    momentum: momentumWatch(listings, 30),
    trending: trending
      ? { symbols: trending, overlap: trendingOverlap(trending, movers) }
      : null,
  };
  return briefing;
}

export async function runBriefing({ date = utcDate(), fromFixtures = false } = {}) {
  const client = new CmcClient();
  const briefing = await buildBriefing({ client, date, fromFixtures });
  await mkdir(PUBLIC_DIR, { recursive: true });
  const md = renderMarkdown(briefing);
  const html = renderHtml(briefing);
  await writeFile(path.join(PUBLIC_DIR, `briefing-${briefing.date}.md`), md, 'utf8');
  await writeFile(path.join(PUBLIC_DIR, `briefing-${briefing.date}.json`), JSON.stringify(briefing, null, 2) + '\n', 'utf8');
  await writeFile(path.join(PUBLIC_DIR, `briefing-${briefing.date}.html`), html, 'utf8');
  await writeFile(path.join(PUBLIC_DIR, 'index.html'), html, 'utf8');
  await writeFile(path.join(PUBLIC_DIR, 'latest.json'), JSON.stringify(briefing, null, 2) + '\n', 'utf8');
  return { briefing, files: await readdir(PUBLIC_DIR) };
}

function printHelp() {
  console.log(`AURA — AI Market Briefing Agent
Usage:
  node src/agent.mjs run [--date YYYY-MM-DD] [--fixtures]
  node src/agent.mjs serve-mcp        (see src/mcp.mjs)
Options:
  --date YYYY-MM-DD   briefing date (default: today, UTC)
  --fixtures          build from data/fixtures/ instead of the live API
Env:
  CMC_API_KEY         optional; enables quotes/latest + trending endpoints
`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'run') {
    const dateArg = rest.find((a) => a.startsWith('--date='));
    const date = dateArg ? dateArg.slice(7) : utcDate();
    const fromFixtures = rest.includes('--fixtures');
    try {
      const { briefing } = await runBriefing({ date, fromFixtures });
      console.log(`Briefing ${briefing.date} written to public/`);
      console.log(`  BTC ${briefing.snapshot.btc ? '$' + briefing.snapshot.btc.price.toFixed(2) : 'n/a'} (${briefing.snapshot.btc?.change24h?.toFixed(2) ?? '?'}% 24h)`);
      console.log(`  Breadth: ${briefing.breadth.advancers} up / ${briefing.breadth.decliners} down (${briefing.breadth.verdict})`);
      console.log(
        `  Fear & Greed: ${briefing.fearGreed ? `${briefing.fearGreed.value} ${briefing.fearGreed.classification}` : 'unavailable'} — divergence: ${briefing.divergence.label}`,
      );
      console.log(`  Mode: ${briefing.keyMode}, credits used: ${briefing.creditsUsed}`);
      if (briefing.errors.length > 0) {
        console.log('  Warnings:');
        for (const e of briefing.errors) console.log(`    - ${e}`);
      }
    } catch (err) {
      console.error(`FAILED: ${err.message}`);
      process.exit(1);
    }
  } else if (cmd === 'serve-mcp') {
    const { serveMcp } = await import('./mcp.mjs');
    await serveMcp();
  } else {
    printHelp();
    process.exit(cmd === '--help' || cmd === '-h' ? 0 : 1);
  }
}
