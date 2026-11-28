# SUBMISSION NOTES — for the judges

**Project:** AURA — AI Market Briefing Agent
**Track:** AI Agents and Automation
**Repo:** `keybot111/aura-cmc-agent` (public)
**Demo:** GitHub Pages (`public/index.html`) + demo video (see README)

## 1. CMC endpoints used — explicit list

| Endpoint | Key? | Credits | Where in the code |
|---|---|---|---|
| `GET /v1/cryptocurrency/listings/latest` | keyless ✅ | 1 per 250 results | `src/cmc.mjs` → `listingsLatest()`; `src/agent.mjs` (core dataset) |
| `GET /v3/fear-and-greed/latest` | keyless ✅ | 1 | `src/cmc.mjs` → `fearGreed()` |
| `GET /v1/global-metrics/quotes/latest` | key (keyless flaky) | 1 | `src/cmc.mjs` → `globalMetrics()` |
| `GET /v1/cryptocurrency/quotes/latest` | **key required** | 1 per 250 | `src/cmc.mjs` → `quotesLatest()`; MCP `get_quote` |
| `GET /v1/community/trending/token` | key, **not on Basic plan (403/1006 live)** | 0 | `src/cmc.mjs` → `trendingToken()`; agent degrades gracefully |
| `GET /v1/cryptocurrency/map` | key, **0 credits** | 0 | `src/cmc.mjs` → `mapSymbols()` |

**Credit budget per daily run:** ~3–4 credits (~120/month) — 0.8% of the free Basic tier.

## 2. Proof the API calls work — code + real response

### Code (the actual call — `src/agent.mjs`, `buildBriefing()`)

```js
const client = new CmcClient(); // reads CMC_API_KEY from env, or keyless
const listings = await client.listingsLatest(100); // keyless when no key
const fearGreed = await client.fearGreed();        // v3, keyless
const globalMetrics = await client.globalMetrics();
const movers = topMovers(listings.data, 5);
```

### Real responses (saved in `data/fixtures/`, fetched live from this machine)

**`listings/latest?limit=100`** — 2026-11-27T22:13:47Z, HTTP 200, 142,223 bytes, `credit_count: 1`:

```json
{ "symbol": "BTC", "quote": { "USD": {
  "price": 59574.248393345275,
  "percent_change_24h": -1.47,
  "market_cap": 1202000000000,
  "last_updated": "2026-11-27T22:13:33.021Z" } } }
```

**`fear-and-greed v3`** — 2026-11-27T22:14:39Z, HTTP 200:

```json
{ "data": { "value": 9, "value_classification": "Extreme fear",
            "update_time": "2026-11-27T22:08:10.027Z" },
  "status": { "error_code": "0", "credit_count": 1 } }
```

**`global-metrics/quotes/latest`** (keyless) — 2026-11-27T22:15:20Z, HTTP 200:

```json
{ "data": { "btc_dominance": 58.48, "eth_dominance": 9.87,
            "quote": { "USD": { "total_market_cap": 2051529310815.28,
                                "total_volume_24h": 72657901741.73 } } } }
```

### What the agent produced from that data

`public/briefing-2026-11-28.md` (live run, 2026-11-27T22:19Z): BTC **$59,654.59** (−1.45% 24h), ETH **$1,655.93**, total market cap **$2.05T**, breadth **52 up / 48 down (mixed)**, Fear & Greed **9 — Extreme fear**, divergence **"panic selling"**, top gainer **SKY +15.49%**, top loser **WLFI −13.05%**. All 14 unit tests pass (`node --test`); all 5 MCP tools verified live via `scripts/mcp-smoke-test.mjs` (14/14 checks).

## 3. What the API made possible

- **Keyless prototyping with zero signup:** the whole core (top-100 listings + Fear & Greed) works with no account and no key, so the agent could be built and demoed before any registration.
- **Free 0-credit endpoint:** `map` costs nothing, which makes symbol resolution cheap to call on every run. Community trending is 0 credits on paid plans but is NOT included in the free Basic plan (verified live 2026-11-29: HTTP 403 error 1006), so the agent treats it as optional and the briefing continues without it.
- **One credit per 250 results:** a 100-coin daily briefing costs ~3–4 credits total — the free tier is effectively unlimited for this use case.
- **The official MCP server** (`https://mcp.coinmarketcap.com/mcp`, 12 tools) exists alongside the REST API; AURA's own MCP server complements it with briefing-aware tools (`get_briefing`, `get_top_movers` with breadth).

## 4. Where the API got in the way (verified, with evidence)

1. **Keyless is a subset, not the whole API.** `quotes/latest` returns **HTTP 403, error 1005 "An API Key is required for this call"** without a key — despite the "keyless" marketing sounding general. Design consequence: the core briefing avoids `quotes/latest` entirely; it is only used for MCP `get_quote` when a key exists, with a top-100 cache fallback otherwise.
2. **Keyless is flaky per-call.** Within ~5 minutes on 2026-11-27, the *same* `listings/latest` call returned HTTP 200 (100 coins), then HTTP 500 `INTERNAL_SERVER_ERROR`; `fear-and-greed` returned 429 `error 1022 "You've reached the limit for anonymous access"`, then 200 after a ~45s backoff; `global-metrics` returned 500 in one test session and 200 in the next. Design consequence: exponential backoff (2s→40s, 6 attempts) + 24h cache fallback + graceful degradation are core features, not polish.
3. **`fear-and-greed` v1 is broken; use v3.** The v1 endpoint returns HTTP 200 with `error_code 500 "The system is busy, please try again later!"`. The v3 endpoint works.
4. **Inconsistent `error_code` types.** `listings/latest` returns `error_code` as a **number** (`0`); `fear-and-greed` v3 returns it as a **string** (`"0"`). A strict `=== 0` check misreads a successful v3 response as a failure — this actually broke our first live run (fixed in `src/cmc.mjs`, regression-tested in `test/cmc.test.mjs`).
5. **The sandbox API is unreachable from our environment** (`sandbox-api.coinmarketcap.com` → connection failure). We did not rely on it; all verification used the live public API.
6. **Keyless rate pool is shared per IP.** A 429 can appear even on the first call of the day if the egress IP is busy — the agent's ~40s worst-case run time is dominated by backoff waits, not computation.
7. **Community trending is not on the free plan.** `trending/token` returns **HTTP 403, error 1006 "Your API Key subscription plan doesn't support this endpoint"** on the Basic plan (verified live 2026-11-29), even though the endpoint costs 0 credits. Design consequence: the agent treats trending as optional — the call is wrapped in try/catch, the failure is recorded in the briefing's `errors` list, and the briefing renders without a trending section.

## 5. Track fit

AI Agents and Automation asks for "agent tools, MCP integrations, workflow automation, anything that puts live market data in front of an LLM". AURA is all three at once: a scheduled agent workflow (daily briefing), an MCP server (5 tools), and a human-readable artifact (static site) produced from the same live data.
