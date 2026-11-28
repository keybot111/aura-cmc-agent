# VERIFICATION — AURA v1.0.0

How every claim in the README was checked, with the actual numbers.
All checks were run from this VM on 2026-11-28 (WIB), Node v24.22.1.
The code targets Node ≥ 22 stdlib only (no dependencies).

## 1. Live CMC API calls (keyless, no key, no account)

| # | Call | Result |
|---|---|---|
| 1 | `GET https://pro-api.coinmarketcap.com/public-api/v1/cryptocurrency/listings/latest?limit=100&convert=USD` | ✅ HTTP 200, 142,223 bytes, 1.39s. BTC **$59,574.25**, `last_updated 2026-11-27T22:13:33Z`, 100 coins, `credit_count: 1`. Saved to `data/fixtures/listings-latest-100.json` |
| 2 | `GET .../public-api/v3/fear-and-greed/latest` | ✅ HTTP 200 after backoff (first attempt 429, see #5). Value **9, "Extreme fear"**, `update_time 2026-11-27T22:08:10Z`. Saved to `data/fixtures/fear-greed-v3.json` |
| 3 | `GET .../public-api/v1/global-metrics/quotes/latest` | ✅ HTTP 200. Total mcap **$2,051,529,310,815.28**, BTC dominance **58.48%**, ETH **9.87%**, 24h volume **$72,657,901,741.73**. Saved to `data/fixtures/global-metrics-keyless.json` |
| 4 | Same `listings/latest?limit=5`, retried minutes later | ⚠️ HTTP 500 `INTERNAL_SERVER_ERROR` (`error_code: 500`). Same endpoint, same key — flaky per call. This is why the client retries and the agent falls back to cache |
| 5 | `fear-and-greed` v3, first attempt | ⚠️ HTTP 429, body: `error_code 1022 "You've reached the limit for anonymous access. Sign in to activate a free API plan or upgrade for higher limits."` — cleared after ~45s backoff |

**Not re-tested here (already verified in the research brief, 28 Nov 2026):**
`quotes/latest` keyless → HTTP 403 error 1005; `fear-and-greed` v1 → HTTP 200 with error 500; keyed surface without a key → HTTP 401; sandbox API → unreachable from this VM.

## 2. Unit tests — 15/15 pass

```
$ node --test test/signals.test.mjs test/cmc.test.mjs
ℹ tests 15 · pass 15 · fail 0
```

Coverage: `topMovers` sorting + missing data, `breadth` verdicts (broad advance / decline / mixed / no data), `marketSnapshot`, `derivedBtcDominance`, the full 9-case `sentimentDivergence` table + insufficient-data, `trendingOverlap`, `momentumWatch`, client retry-on-500 (succeeds on 3rd attempt), retry-budget exhaustion (reports `retryable: true`), 401/403 never retried (exactly 1 call), `quotesLatest`/`trendingToken`/`mapSymbols` throw `KeyRequiredError` before any fetch when no key is set, keyed-vs-keyless base selection, and the **string `"0"` error_code regression** (fear-and-greed v3 returns `error_code` as a string).

## 3. End-to-end briefing runs (live data)

| Run | Mode | Result |
|---|---|---|
| 1 | `node src/agent.mjs run --fixtures --date=2026-11-28` | ✅ Exit 0. BTC $59,574.25 (−1.47%), breadth 56/44 mixed, F&G 9 Extreme fear, divergence "panic selling". Files: `public/briefing-2026-11-28.{md,json,html}` + `index.html` + `latest.json` |
| 2 | `node src/agent.mjs run --date=2026-11-28` (live) | ⚠️→✅ Exit 0 in 44s. Listings + global metrics live (BTC $59,648.74). **Fear & Greed FAILED on this run** — exposed a real bug (see §5): the v3 success response carries `error_code` as the *string* `"0"`, which the strict `=== 0` check misread as failure. Briefing still published with the sentiment section marked unavailable (graceful degradation worked as designed) |
| 3 | Live re-run after the fix | ✅ Exit 0 in 41s. All three sections live: BTC $59,654.59 (−1.45%), breadth 52/48 mixed, F&G 9 Extreme fear, divergence "panic selling", credits used 3 |
| 4 | Live re-run (final state) | ✅ Exit 0 in 17s. BTC $59,656.46 (−1.46%), same breadth/sentiment, credits 3. `public/index.html` now shows this freshest run |

**Consistency check:** BTC price across live runs 1h apart: $59,648.74 → $59,654.59 → $59,656.46 — small drift consistent with a live market, not cached/stale data. Breadth and sentiment identical across runs (same underlying data snapshot window).

## 4. MCP server — 14/14 smoke checks pass

```
$ node scripts/mcp-smoke-test.mjs
PASS  initialize returns serverInfo
PASS  tools/list returns 5 tools
PASS  tool present: get_quote / get_top_movers / get_fear_greed / get_global_metrics / get_briefing
PASS  get_fear_greed returns a value — value=9 Extreme fear
PASS  get_top_movers returns 5 gainers + 5 losers — gainers[0]=SKY
PASS  get_quote BTC returns a price — price=$59654.589961971906
PASS  get_quote unknown symbol returns a clean error (not a crash)
PASS  get_global_metrics returns total market cap — mcap=$2050524914082.3225
PASS  get_briefing returns the daily briefing markdown — chars=2448
PASS  unknown tool returns isError (not a crash)
EXIT=0
```

The smoke test spawns the real server (`node src/agent.mjs serve-mcp`) over stdio and drives the full JSON-RPC flow. `get_quote` in keyless mode reads the cached top-100 listings and says so in the response; unknown symbols return a clean `isError` message, not a crash.

## 5. Bugs found by testing (both fixed, both regression-tested)

1. **String `error_code "0"` misread as failure** (`src/cmc.mjs`). Fear-and-greed v3 returns `error_code: "0"` (string); `listings/latest` returns `0` (number). The strict `=== 0` check treated a successful v3 response as an error, burned the full retry budget (~40s), and dropped the sentiment section in live run #2. Fix: `Number(status.error_code)` normalisation (same for `credit_count`). Regression test added (`test/cmc.test.mjs`: 'string error_code "0" counts as success'). Verified fixed in live run #3.
2. **Import cycle deadlock: `agent.mjs serve-mcp` exited instantly (code 13).** `mcp.mjs` statically imported paths from `agent.mjs`, while `agent.mjs` dynamically imports `mcp.mjs` for `serve-mcp` — a top-level await waiting on a module that statically imports the awaiting module never settles in Node's ESM loader. `node src/mcp.mjs` worked (no cycle from that entry point), which isolated the cause. Fix: shared constants moved to `src/paths.mjs` (no imports from agent/mcp); both modules import from it. Verified: `node src/agent.mjs serve-mcp` now answers `initialize` + `tools/list`, and the smoke test passes 14/14.

## 6. Static site render — verified visually

`public/index.html` (the 2026-11-28 live briefing) rendered in headless Chrome (900×1400 screenshot, `/tmp/aura-index.png` — ephemeral): headline with BTC/ETH prices, sentiment section, gainers/losers tables with green/red 24h values, momentum watch list. No layout breakage, no missing sections, no external requests (self-contained page).

## 7. Demo script — passes

```
$ node scripts/demo-record.mjs --fixtures
ℹ tests 15 · pass 15 · fail 0
Briefing 2026-11-27 written to public/   (UTC date; fixtures data)
Demo run complete. Outputs in public/
```

## 8. Repo hygiene

- Local git repo initialised, one commit `3baee05` ("AURA v1.0.0: daily CMC briefing agent + MCP server (keyless-first)"), 26 files. **No remote, nothing pushed** (GitHub repo creation is a user step).
- `git log --all -- .env` → empty. `.env` and `data/cache/` are gitignored (`git check-ignore` confirms both). Only `.env.example` (empty key) is committed.
- `package.json`: `"type": "module"`, Node ≥ 22, zero dependencies.

## 9. What was NOT verified (needs the user / later)

- **Keyed endpoints — VERIFIED LIVE 2026-11-29** via the `custom.coinmarketcap` connector helper (`~/workspace/custom-connectors/custom.coinmarketcap/bin/cmc_api.py`; the key never leaves the connector): `key/info` → Basic plan, 15,000 credits/month, 0 used; `quotes/latest` BTC/ETH/BNB → BTC $59,248.54 (−0.94%), ETH $1,644.43 (−1.35%), BNB $550.23 (−0.55%), 1 credit; `map` → BTC id 1, ETH id 1027, BNB id 1839, 0 credits; `trending/token` → HTTP 403 error 1006, "Your API Key subscription plan doesn't support this endpoint" — the Basic plan does not include community trending. The agent catches that failure and the briefing continues without trending (code fixed 2026-11-29: `src/cmc.mjs` comment, `src/agent.mjs` sources list, `src/render.mjs` keyed line; unit tests 15/15 still pass). One honest limit remains: the agent's own Node keyed code path is still covered only by stubbed unit tests — no live keyed agent run yet, because the key lives only in the connector and is never placed in `CMC_API_KEY` env.
- **GitHub Pages deployment** — no repo exists yet, so the Pages URL is not live.
- **Demo video** — not recorded (needs a screen recording of the demo script + an MCP client session).
- **Track weightings** — the "Tracks" tab on the DoraHacks page was not re-read; the 30/25/20/15/10 split in the brief is assumed from the main tab.
