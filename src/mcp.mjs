// AURA — MCP server (stdio, JSON-RPC 2.0, newline-delimited messages).
// Exposes the same live CMC data the daily briefing uses, so any MCP
// client (Claude Desktop, an LLM agent, the MCP Inspector) can ask the
// market directly.
//
//   node src/agent.mjs serve-mcp
//   node src/mcp.mjs
//
// Tools:
//   get_quote(symbol)        — price + 24h/7d change (keyed quotes/latest,
//                              falls back to the cached top-100 listings
//                              when no CMC_API_KEY is set)
//   get_top_movers(limit)    — top gainers/losers 24h from listings/latest
//   get_fear_greed()         — Fear & Greed index (v3, keyless)
//   get_global_metrics()     — total market cap, BTC/ETH dominance, volume
//   get_briefing(date?)      — the generated daily briefing (Markdown)
//
// Data policy: tools read data/cache/ first and refresh from the live API
// only when the cache is older than 10 minutes (or missing). The keyless
// pool is shared and flaky, so a failed refresh keeps serving the last
// good cache and says so in the response.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { CmcClient } from './cmc.mjs';
import { topMovers, breadth, sentimentDivergence } from './signals.mjs';
import { CACHE_DIR, PUBLIC_DIR, CACHE_MAX_AGE_MS } from './paths.mjs';

const SERVER_INFO = { name: 'aura-cmc-agent', version: '1.0.0' };
const PROTOCOL_VERSION = '2024-11-05';
const TOOL_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const TOOLS = [
  {
    name: 'get_quote',
    description:
      'Live price, 24h/7d percent change, volume and market cap for one cryptocurrency symbol (e.g. BTC). Uses CMC quotes/latest when CMC_API_KEY is set; otherwise looks the symbol up in the cached top-100 listings.',
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string', description: 'Ticker symbol, e.g. BTC, ETH, SOL' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_top_movers',
    description: 'Top gainers and losers by 24h percent change among the top-100 coins by market cap, from CMC listings/latest.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', description: 'How many gainers/losers (default 5, max 10)' } },
    },
  },
  {
    name: 'get_fear_greed',
    description: 'Current Crypto Fear & Greed index value (0-100) and classification (e.g. Extreme fear), from CMC fear-and-greed v3.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_global_metrics',
    description: 'Global crypto market totals: total market cap and 24h change, total 24h volume, BTC and ETH dominance, active cryptocurrencies.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_briefing',
    description: 'The AURA daily market briefing for a date (Markdown). Defaults to the latest briefing.',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD (default: latest)' } },
    },
  },
];

async function readCache(name) {
  const file = path.join(CACHE_DIR, `${name}.json`);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function writeCache(name, body) {
  const { writeFile, mkdir } = await import('node:fs/promises');
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(path.join(CACHE_DIR, `${name}.json`), JSON.stringify({ fetchedAt: Date.now(), body }, null, 2), 'utf8');
}

// Get a dataset: fresh cache wins, else live fetch (which re-caches).
// Returns { data, asOf, stale, source } or throws when nothing is usable.
async function getDataset(client, name, fetcher) {
  const cached = await readCache(name);
  if (cached && Date.now() - cached.fetchedAt <= TOOL_CACHE_TTL_MS) {
    return { data: cached.body.data, asOf: cached.body.status?.timestamp ?? null, stale: false, source: 'cache' };
  }
  try {
    const body = await fetcher();
    await writeCache(name, body);
    return { data: body.data, asOf: body.status?.timestamp ?? null, stale: false, source: 'live' };
  } catch (err) {
    if (cached && Date.now() - cached.fetchedAt <= CACHE_MAX_AGE_MS) {
      return { data: cached.body.data, asOf: cached.body.status?.timestamp ?? null, stale: true, source: 'cache', error: err.message };
    }
    throw err;
  }
}

function textResult(obj) {
  return { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] };
}

function errorResult(message) {
  return { content: [{ type: 'text', text: `Error: ${message}` }], isError: true };
}

export async function createToolHandlers(client) {
  return {
    async get_quote({ symbol }) {
      if (!symbol || typeof symbol !== 'string') return errorResult('symbol is required (e.g. BTC)');
      const sym = symbol.trim().toUpperCase();
      if (client.hasKey) {
        try {
          const body = await client.quotesLatest([sym]);
          const q = body.data?.[sym]?.quote?.USD;
          if (!q) return errorResult(`No quote data for ${sym}`);
          return textResult({ symbol: sym, name: body.data[sym].name, price_usd: q.price, change_24h_pct: q.percent_change_24h, change_7d_pct: q.percent_change_7d, volume_24h_usd: q.volume_24h, market_cap_usd: q.market_cap, last_updated: q.last_updated, source: 'CMC quotes/latest (keyed)' });
        } catch (err) {
          return errorResult(err.message);
        }
      }
      try {
        const { data, asOf, stale } = await getDataset(client, 'listings', () => client.listingsLatest(100));
        const coin = (data ?? []).find((c) => c.symbol === sym);
        if (!coin) return errorResult(`${sym} is not in the top-100 listings cache. Set CMC_API_KEY for quotes on any symbol.`);
        const q = coin.quote.USD;
        return textResult({ symbol: sym, name: coin.name, price_usd: q.price, change_24h_pct: q.percent_change_24h, change_7d_pct: q.percent_change_7d, volume_24h_usd: q.volume_24h, market_cap_usd: q.market_cap, last_updated: q.last_updated, data_as_of: asOf, stale_cache: stale, source: 'CMC listings/latest top-100 (keyless; set CMC_API_KEY for any-symbol quotes)' });
      } catch (err) {
        return errorResult(err.message);
      }
    },

    async get_top_movers({ limit = 5 } = {}) {
      const n = Math.min(Math.max(Math.floor(Number(limit) || 5), 1), 10);
      try {
        const { data, asOf, stale, source } = await getDataset(client, 'listings', () => client.listingsLatest(100));
        const movers = topMovers(data ?? [], n);
        const b = breadth(data ?? []);
        return textResult({ data_as_of: asOf, stale_cache: stale, source: `CMC listings/latest (${source})`, breadth: { advancers: b.advancers, decliners: b.decliners, verdict: b.verdict }, gainers: movers.gainers, losers: movers.losers });
      } catch (err) {
        return errorResult(err.message);
      }
    },

    async get_fear_greed() {
      try {
        const { data, stale, source } = await getDataset(client, 'fear-greed', () => client.fearGreed());
        return textResult({ value: data?.value ?? null, classification: data?.value_classification ?? null, update_time: data?.update_time ?? null, stale_cache: stale, source: `CMC fear-and-greed v3 (${source})` });
      } catch (err) {
        return errorResult(err.message);
      }
    },

    async get_global_metrics() {
      try {
        const { data, asOf, stale, source } = await getDataset(client, 'global-metrics', () => client.globalMetrics());
        const q = data?.quote?.USD ?? {};
        return textResult({ total_market_cap_usd: q.total_market_cap ?? null, total_market_cap_change_24h_pct: q.total_market_cap_yesterday_percentage_change ?? null, total_volume_24h_usd: q.total_volume_24h ?? null, btc_dominance_pct: data?.btc_dominance ?? null, eth_dominance_pct: data?.eth_dominance ?? null, active_cryptocurrencies: data?.active_cryptocurrencies ?? null, data_as_of: asOf, stale_cache: stale, source: `CMC global-metrics (${source})` });
      } catch (err) {
        return errorResult(err.message);
      }
    },

    async get_briefing({ date } = {}) {
      const file = date
        ? path.join(PUBLIC_DIR, `briefing-${date}.md`)
        : path.join(PUBLIC_DIR, 'latest.json');
      try {
        if (date) {
          if (!existsSync(file)) return errorResult(`No briefing for ${date}. Available briefings are in public/briefing-YYYY-MM-DD.md.`);
          return textResult(await readFile(file, 'utf8'));
        }
        if (!existsSync(file)) return errorResult('No briefing has been generated yet. Run: node src/agent.mjs run');
        const latest = JSON.parse(await readFile(file, 'utf8'));
        const mdFile = path.join(PUBLIC_DIR, `briefing-${latest.date}.md`);
        return textResult(await readFile(mdFile, 'utf8'));
      } catch (err) {
        return errorResult(err.message);
      }
    },
  };
}

export async function serveMcp({ input = process.stdin, output = process.stdout } = {}) {
  const client = new CmcClient();
  const handlers = await createToolHandlers(client);
  const send = (msg) => output.write(JSON.stringify(msg) + '\n');

  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue; // ignore malformed lines
    }
    const { id, method, params } = msg;
    const isNotification = id === undefined;
    try {
      if (method === 'initialize') {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        });
      } else if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
        // No response for notifications.
      } else if (method === 'ping') {
        if (!isNotification) send({ jsonrpc: '2.0', id, result: {} });
      } else if (method === 'tools/list') {
        send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      } else if (method === 'tools/call') {
        const handler = handlers[params?.name];
        if (!handler) {
          send({ jsonrpc: '2.0', id, result: errorResult(`Unknown tool: ${params?.name}`) });
        } else {
          const result = await handler(params?.arguments ?? {});
          send({ jsonrpc: '2.0', id, result });
        }
      } else if (!isNotification) {
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
      }
    } catch (err) {
      if (!isNotification) {
        send({ jsonrpc: '2.0', id, error: { code: -32603, message: err.message } });
      }
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  await serveMcp();
}
