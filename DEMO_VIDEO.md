# DEMO_VIDEO.md — AURA demo video

- **File:** `demo-video.mp4` — **2:00 (120.00 s), 1280×720, 30 fps, H.264, 1.15 MB**, no audio narration (title cards + on-screen text).
- **Built:** 28 Nov 2026 from the verified 2026-11-28 live briefing + a fresh MCP smoke-test run the same day.
- **Frames:** `demo-frames/` — slide PNGs (`s01-title`, `s02-run`, `s06-mcp`, `s07-keyless`, `s08-closing`), real briefing screenshots (`briefing-top.png`, `s04-movers.png`, `s05-momentum.png`), slide HTML sources (`slides-html/`), per-scene segments (`segs/`).

## Scenes (8, simple cuts)

| # | Time | Content |
|---|---|---|
| 1 | 0:00–0:14 | Title: AURA — AI Market Briefing Agent, Build with CMC, AI Agents and Automation |
| 2 | 0:14–0:28 | One command a day: `node --test` (15/15 pass) + `node src/agent.mjs run` → 2026-11-28 briefing (BTC $59,669.69, 52/48 mixed, F&G 9, 3 credits) |
| 3 | 0:28–0:46 | The real briefing page (top): headline + sentiment, Fear & Greed 9 Extreme fear, divergence "panic selling" |
| 4 | 0:46–1:02 | Top movers (24h): gainers SKY +16.24% … JUP +4.02%; losers WLFI −13.22% … PI −4.85% |
| 5 | 1:02–1:16 | Momentum watch (PIEVERSE +277.59% in 30d) + data freshness + sources |
| 6 | 1:16–1:34 | MCP server: smoke test output, 14/14 checks pass, EXIT=0 (get_fear_greed → 9, get_quote BTC → $59,698.39 live) |
| 7 | 1:34–1:48 | Keyless-first design + honest friction note (200 → 429 → 500; backoff + cache + graceful degradation) |
| 8 | 1:48–2:00 | Closing: built with the CMC API, Node 22 stdlib only, repo keybot111/aura-cmc-agent (to be created), not yet submitted |

## Verification

- `ffprobe`: 120.00 s, 1280×720, 30 fps, H.264, 1,151,812 bytes.
- Frames extracted from the rendered video and read at 0:07, 0:20, 0:35, 0:55, 1:10, 1:25, 1:45, 1:55 — all readable, no clipped text.
- MCP smoke test re-run live for this video: **14/14 PASS, EXIT=0** (28 Nov 2026).
- Unit tests re-run: **15/15 pass**.

## Honesty notes (what is NOT a live screen recording)

- The video is a **slide presentation of the real, verified demo run**, not a continuous screen recording of the commands being typed. All numbers on screen come from the actual 2026-11-28 live briefing (`public/latest.json`, `public/index.html`) and the fresh smoke-test output run the same day.
- Scene 2 reconstructs the 2026-11-28 live run's console output: the command format is verified from the demo script's real output; the values (BTC $59,669.69, 52/48, F&G 9, 3 credits) are the run's actual recorded outputs in `public/latest.json`.
- Scene 6 shows the smoke-test output with one long error line shortened with an ellipsis (full output: 14 PASS lines, see `VERIFICATION.md` §4).
- Mover percentages are the briefing's own rounded values (SKY +16.24%, WLFI −13.22%) — they differ slightly from the earlier run's +15.49% / −13.05% because the briefing was regenerated from live data.
- Nothing was uploaded, posted to X/YouTube, or submitted to DoraHacks. Video is for user review only.
