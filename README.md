# AURA — AI Market Briefing Agent

> Built for the [DoraHacks **Build with CMC: API Hackathon**](https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail) — **AI Agents and Automation** track.

**One sentence:** an autonomous agent that reads the crypto market through the CoinMarketCap API every day, writes a human-readable daily briefing (static site), **and** exposes the same live data as MCP tools so any LLM can ask the market directly.

## What it does

Every run (`node src/agent.mjs run`) produces one daily briefing:

- **Headline** — BTC / ETH price and 24h/7d change, total market cap, BTC dominance, market breadth (advancers vs decliners across the top 100)
- **Sentiment** — Fear & Greed index plus a *sentiment-vs-price divergence* label (e.g. "panic selling", "fearful rally") — a description of what already happened, never a price prediction
- **Top movers** — top 5 gainers and losers (24h) with volume
- **Momentum watch** — coins with a 30-day move ≥ 30%
- **Trending** (with an API key) — community-trending tokens and their overlap with the day's movers

Outputs: `public/briefing-YYYY-MM-DD.{md,json,html}` + `public/index.html` (latest) — a static site ready for GitHub Pages. No server, no database, no cost.

## MCP server — live market data in front of any LLM

```bash
node src/agent.mjs serve-mcp   # stdio JSON-RPC 2.0
```

| Tool | What it returns |
|---|---|
| `get_quote(symbol)` | Price, 24h/7d change, volume, market cap for one symbol |
| `get_top_movers(limit)` | Top gainers/losers (24h) + market breadth |
| `get_fear_greed()` | Fear & Greed value (0–100) and classification |
| `get_global_metrics()` | Total market cap, 24h volume, BTC/ETH dominance |
| `get_briefing(date?)` | The daily briefing (Markdown) |

Example (via any MCP client): *"What is the Fear & Greed index right now?"* → `get_fear_greed()` → `9 — Extreme fear`.

## Quickstart

```bash
# No key needed — the core works on CMC's keyless public API
node src/agent.mjs run
open public/index.html

# With your own free key (enables any-symbol quotes + trending)
cp .env.example .env   # then put your key in .env — never commit it
CMC_API_KEY=your-key node src/agent.mjs run

# Tests (Node stdlib only, no dependencies)
node --test test/signals.test.mjs test/cmc.test.mjs

# MCP smoke test (spawns the real server, calls all 5 tools)
node scripts/mcp-smoke-test.mjs
```

Requires **Node ≥ 22**. Zero dependencies — only the Node standard library.

## CMC endpoints used (explicit, as the hackathon requires)

| Endpoint | Key? | Credits | Used for |
|---|---|---|---|
| `GET /v1/cryptocurrency/listings/latest` | keyless ✅ (verified live) | 1 per 250 results | Top-100, movers, breadth |
| `GET /v3/fear-and-greed/latest` | keyless ✅ (verified live) | 1 | Daily sentiment |
| `GET /v1/global-metrics/quotes/latest` | key (keyless flaky) | 1 | Total cap, dominance, volume |
| `GET /v1/cryptocurrency/quotes/latest` | **key required** (403 keyless) | 1 per 250 | Per-coin detail (MCP `get_quote`) |
| `GET /v1/community/trending/token` | key, **0 credits** | 0 | Trending tokens |
| `GET /v1/cryptocurrency/map` | key, **0 credits** | 0 | Symbol → CMC id resolution |

**Credit budget:** one daily run costs ~3–4 credits (~120/month) — 0.8% of the free Basic tier (15,000/month). Credits are not a constraint for this project.

**Keyless first:** the core briefing (listings + fear & greed) is designed to work with no key at all. A key only adds depth (any-symbol quotes, trending). See `SUBMISSION.md` for the verified API behaviour, including the friction we hit.

## How it survives the keyless API's flakiness

The anonymous keyless pool is shared per IP and we observed the *same* call return 200, 429 (`error 1022: "You've reached the limit for anonymous access"`) and HTTP 500 within minutes. So:

1. **Every call retries with exponential backoff** (2s → 40s, 6 attempts) on 429/5xx/network errors; auth errors (401/403) are never retried.
2. **Cache fallback:** a failed fetch falls back to `data/cache/` (< 24h old) and the briefing is labelled "cached" for that section.
3. **Graceful degradation:** if sentiment or global metrics are unavailable, the briefing is still published with those sections marked missing — a partial briefing beats a crashed run.

## Project structure

```
aura-cmc-agent/
├── src/
│   ├── cmc.mjs       # CMC client: keyless + keyed base, retry/backoff, credit counter
│   ├── signals.mjs   # market signals (pure functions, unit-tested)
│   ├── agent.mjs     # orchestration: fetch → signals → briefing.{md,json,html}
│   ├── render.mjs    # Markdown + self-contained HTML templates
│   ├── mcp.mjs       # MCP server (stdio JSON-RPC): 5 tools
│   └── paths.mjs     # shared paths (kept separate to avoid an import cycle)
├── test/             # node:test suites (signals + client retry/key gating)
├── scripts/
│   ├── demo-record.mjs    # end-to-end demo run (for the demo video)
│   └── mcp-smoke-test.mjs # spawns the MCP server, calls all 5 tools
├── data/fixtures/    # real CMC responses saved for offline tests + evidence
├── public/           # generated briefings (static site → GitHub Pages)
└── SUBMISSION.md     # judge notes: endpoints, code + response evidence, API friction
```

## Disclaimer

AURA is a market briefing agent, not a financial advisor. Nothing it outputs is investment advice or a price prediction.

## License

MIT
