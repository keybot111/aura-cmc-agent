# Draf Submisi DoraHacks — AURA (Build with CMC)

**Status draf — BELUM di-submit. Repo SUDAH ADA dan terisi (29 Nov 2026 ~02:09 WIB). API key belum ada.**

- **Repo:** https://github.com/keybot111/aura-cmc-agent — commit `d56ebb44` (36 file: agent, MCP, tes, docs, briefing; video mp4 + frame PNG/segmen tidak ikut push karena GitHub push hanya teks — video submisi tetap via YouTube/Loom)
- **Demo video:** wajib (YouTube/Loom; mp4 di repo ini hanya sumber)
- **GitHub Pages:** (aktif setelah repo dibuat — briefing harian di `public/`)
- **Post X:** (dibuat setelah submisi — link + video + #BuildwithCMC)

## Syarat form (recon 29 Nov 2026, dari halaman detail + tab Tracks)

- Registrasi dengan CMC-API-Email (email yang sama dengan akun CoinMarketCap Developer Portal) untuk upgrade gratis ke Startup tier. Catatan penyelenggara 24 Nov: kalau belum di-upgrade dalam 1–2 hari kerja, submit ulang profil developer/hacker dengan email CMC-API yang benar.
- Proyek open-source, repo GitHub publik. Tim 1–4 orang; beberapa submisi per tim dinilai terpisah.
- **⚠️ WAJIB CMC API SAJA untuk semua data pasar kripto:** "Do not use any other data source for market data. Any project found using another market-data source will be disqualified." Desain kita patuh: briefing hanya memakai CMC keyless (listings/latest + fear-and-greed v3); tidak ada sumber pasar lain.
- **Kriteria Track 1 (tab Tracks):** Data & API Mastery 40%, Agent Value & Usefulness 30%, Innovation & Creativity 15%, User Experience & Polish 15%. Kriteria keseluruhan: Integration with CMC API 30%, Innovation 25%, Real-World Utility 25%, User Experience 20%.
- **Hadiah ($10K nilai katalog):** Top 10 Plushie, Top 30 Keyboard, Top 3 hibah Pro-API 12 bulan. 44 builds / 213 hackers saat recon.

## Deskripsi (untuk form)

AURA adalah agen harian yang membaca pasar kripto lewat CoinMarketCap API dan menerbitkan briefing harian sebagai situs statis, plus MCP server dengan 5 tools (get_quote, get_top_movers, get_fear_greed, get_global_metrics, get_briefing) sehingga LLM mana pun bisa bertanya langsung ke pasar.

Desain keyless-first: inti berjalan tanpa API key (listings/latest + fear-and-greed v3 keyless, 3 kredit per run) — API key hanya untuk pendalaman (quotes/latest, trending, map). Node 22 stdlib saja, nol dependensi, retry dengan exponential backoff + cache fallback 24 jam. Briefing 28 Nov dari data live: BTC $59.669,69, Fear & Greed 9 "Extreme fear", divergensi "panic selling".

Jujur soal API: endpoint keyless kadang flaky (500/429 lalu 200 setelah backoff) — desain retry + degradasi bertahap terbukti bekerja; dicatat di SUBMISSION.md §4.

## Checklist sebelum submit

- [ ] Akun API CoinMarketCap dibuat user (key via jalur aman, bukan chat)
- [ ] Daftar hackathon di DoraHacks dengan email akun CMC (upgrade tier Startup)
- [ ] Repo `aura-cmc-agent` dibuat, kode di-push, GitHub Pages aktif — REPO SELESAI 29 Nov 02:09 WIB (commit `d56ebb44`); Pages + sinkron briefing harian masih harus diatur
- [ ] Uji endpoint ber-key sekali (quotes/latest, trending, map) begitu key ada
- [ ] User review draf ini
- [ ] Setelah submit: post X (link submisi + video demo + #BuildwithCMC), kirim URL post-nya
