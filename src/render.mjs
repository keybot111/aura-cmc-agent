// AURA — briefing renderers. Markdown (human-readable, git-friendly) and
// a self-contained HTML page (inline CSS, zero external requests, so it
// works as-is on GitHub Pages). No price predictions anywhere; every
// number is labelled with the time the underlying data was fetched.

export function fmtUsd(n, digits = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtCompactUsd(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  const units = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  for (const [v, u] of units) {
    if (Math.abs(n) >= v) return '$' + (n / v).toFixed(2) + u;
  }
  return fmtUsd(n);
}

export function fmtPct(n, digits = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

export function fmtNum(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US');
}

function moverRow(m, i) {
  const price = fmtUsd(m.price, m.price != null && m.price < 1 ? 4 : 2);
  return `| ${i + 1} | ${m.symbol} | ${m.name} | ${price} | ${fmtPct(m.change24h)} | ${fmtCompactUsd(m.volume24h)} |`;
}

export function renderMarkdown(b) {
  const lines = [];
  lines.push(`# AURA — Daily Market Briefing — ${b.date}`);
  lines.push('');
  lines.push(`Generated ${b.generatedAt} (UTC) · Data as of ${b.dataAsOf.listings ?? 'unknown'} · Mode: ${b.keyMode} · CMC credits used this run: ${b.creditsUsed}`);
  if (b.stale.listings) lines.push('> ⚠️ Listings data is from cache (live fetch failed after retries). Figures may be stale — see "Data freshness" below.');
  lines.push('');
  lines.push('## Headline');
  lines.push('');
  if (b.snapshot.btc) {
    lines.push(`- **BTC ${fmtUsd(b.snapshot.btc.price)}** (${fmtPct(b.snapshot.btc.change24h)} 24h, ${fmtPct(b.snapshot.btc.change7d)} 7d)`);
  }
  if (b.snapshot.eth) {
    lines.push(`- **ETH ${fmtUsd(b.snapshot.eth.price)}** (${fmtPct(b.snapshot.eth.change24h)} 24h, ${fmtPct(b.snapshot.eth.change7d)} 7d)`);
  }
  if (b.global) {
    lines.push(`- Total market cap **${fmtCompactUsd(b.global.totalMarketCap)}** (${fmtPct(b.global.totalMarketCapChange24h)} 24h) · BTC dominance **${b.global.btcDominance?.toFixed(1)}%**`);
  } else if (b.derivedBtcDominance != null) {
    lines.push(`- BTC dominance (derived from top-${b.snapshot.coinsCounted} listings) **${b.derivedBtcDominance.toFixed(1)}%**`);
  }
  lines.push(`- Market breadth (top ${b.snapshot.coinsCounted}): **${b.breadth.advancers} up / ${b.breadth.decliners} down** — ${b.breadth.verdict}`);
  lines.push('');
  lines.push('## Sentiment');
  lines.push('');
  if (b.fearGreed) {
    lines.push(`- **Fear & Greed: ${b.fearGreed.value} — ${b.fearGreed.classification}** (updated ${b.fearGreed.updateTime})`);
    lines.push(`- Divergence: **${b.divergence.label}** — ${b.divergence.note}`);
  } else {
    lines.push('- Fear & Greed: unavailable this run.');
  }
  lines.push('');
  lines.push('## Top movers (24h, top-100 by market cap)');
  lines.push('');
  lines.push('| # | Symbol | Name | Price | 24h | Volume 24h |');
  lines.push('|---|---|---|---|---|---|');
  b.movers.gainers.forEach((m, i) => lines.push(moverRow(m, i)));
  lines.push('');
  lines.push('### Biggest losers');
  lines.push('');
  lines.push('| # | Symbol | Name | Price | 24h | Volume 24h |');
  lines.push('|---|---|---|---|---|---|');
  b.movers.losers.forEach((m, i) => lines.push(moverRow(m, i)));
  lines.push('');
  if (b.momentum.length > 0) {
    lines.push('## Momentum watch (30d move ≥ 30%)');
    lines.push('');
    for (const m of b.momentum.slice(0, 10)) {
      lines.push(`- **${m.symbol}** (${m.name}): ${fmtPct(m.change30d)} in 30d, now ${fmtUsd(m.price, m.price != null && m.price < 1 ? 4 : 2)}`);
    }
    lines.push('');
  }
  if (b.trending) {
    lines.push('## Trending (community, keyed endpoint)');
    lines.push('');
    lines.push(`Trending tokens: ${b.trending.symbols.join(', ') || '—'}`);
    if (b.trending.overlap.length > 0) {
      lines.push(`Talked about AND moving: **${b.trending.overlap.join(', ')}**`);
    }
    lines.push('');
  }
  lines.push('## Data freshness');
  lines.push('');
  lines.push(`- Listings (top ${b.snapshot.coinsCounted}): ${b.dataAsOf.listings ?? 'missing'}${b.stale.listings ? ' (cached)' : ''}`);
  lines.push(`- Fear & Greed: ${b.dataAsOf.fearGreed ?? 'missing'}${b.stale.fearGreed ? ' (cached)' : ''}`);
  lines.push(`- Global metrics: ${b.dataAsOf.globalMetrics ?? 'missing'}${b.stale.globalMetrics ? ' (cached)' : ''}`);
  lines.push(`- Keyed endpoints (quotes, trending): ${b.keyMode === 'keyed' ? (b.trending ? 'live' : 'quotes live, trending not on this plan') : 'skipped — no CMC_API_KEY set'}`);
  lines.push('');
  lines.push('## Sources');
  lines.push('');
  for (const s of b.sources) lines.push(`- ${s}`);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('*AURA is a market briefing agent, not a financial advisor. Nothing here is investment advice or a price prediction.*');
  return lines.join('\n') + '\n';
}

function moverHtmlRow(m, i) {
  const cls = m.change24h >= 0 ? 'up' : 'down';
  const price = fmtUsd(m.price, m.price != null && m.price < 1 ? 4 : 2);
  return `<tr><td>${i + 1}</td><td><strong>${m.symbol}</strong></td><td>${m.name}</td><td>${price}</td><td class="${cls}">${fmtPct(m.change24h)}</td><td>${fmtCompactUsd(m.volume24h)}</td></tr>`;
}

export function renderHtml(b) {
  const gainers = b.movers.gainers.map(moverHtmlRow).join('\n');
  const losers = b.movers.losers.map(moverHtmlRow).join('\n');
  const momentum = b.momentum
    .slice(0, 10)
    .map(
      (m) =>
        `<li><strong>${m.symbol}</strong> (${m.name}): <span class="${m.change30d >= 0 ? 'up' : 'down'}">${fmtPct(m.change30d)}</span> in 30d, now ${fmtUsd(m.price, m.price != null && m.price < 1 ? 4 : 2)}</li>`,
    )
    .join('\n');
  const staleBanner = b.stale.listings
    ? `<p class="warn">⚠️ Listings data is from cache — the live fetch failed after retries. Figures may be stale.</p>`
    : '';
  const trendingSection = b.trending
    ? `<section><h2>Trending (community)</h2><p>Trending tokens: ${b.trending.symbols.join(', ') || '—'}</p>${
        b.trending.overlap.length > 0
          ? `<p>Talked about <em>and</em> moving: <strong>${b.trending.overlap.join(', ')}</strong></p>`
          : ''
      }</section>`
    : '';
  const globalLine = b.global
    ? `<p>Total market cap <strong>${fmtCompactUsd(b.global.totalMarketCap)}</strong> (${fmtPct(b.global.totalMarketCapChange24h)} 24h) · BTC dominance <strong>${b.global.btcDominance?.toFixed(1)}%</strong> · 24h volume <strong>${fmtCompactUsd(b.global.totalVolume24h)}</strong></p>`
    : b.derivedBtcDominance != null
      ? `<p>BTC dominance (derived from top-${b.snapshot.coinsCounted} listings) <strong>${b.derivedBtcDominance.toFixed(1)}%</strong></p>`
      : '';
  const fearSection = b.fearGreed
    ? `<section><h2>Sentiment</h2><p class="big">Fear &amp; Greed: <strong>${b.fearGreed.value} — ${b.fearGreed.classification}</strong></p><p>Divergence: <strong>${b.divergence.label}</strong> — ${b.divergence.note}</p><p class="muted">Updated ${b.fearGreed.updateTime}</p></section>`
    : `<section><h2>Sentiment</h2><p>Fear &amp; Greed: unavailable this run.</p></section>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AURA — Daily Market Briefing — ${b.date}</title>
<style>
:root{color-scheme:light dark}
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;max-width:860px;margin:0 auto;padding:24px 16px;line-height:1.55}
h1{font-size:1.6rem;margin-bottom:0}
h2{margin-top:2rem;border-bottom:1px solid #8884;padding-bottom:4px}
.muted{color:#888;font-size:.9rem}
.warn{background:#fff3cd;color:#664d03;border:1px solid #ffecb5;padding:10px 12px;border-radius:8px}
.big{font-size:1.25rem}
.up{color:#0a7d2c}.down{color:#c0392b}
table{border-collapse:collapse;width:100%;margin:8px 0}
th,td{border-bottom:1px solid #8883;padding:6px 8px;text-align:left}
th{font-size:.85rem;text-transform:uppercase;letter-spacing:.03em}
footer{margin-top:2.5rem;font-size:.85rem;color:#888}
code{background:#8882;padding:1px 5px;border-radius:4px}
</style>
</head>
<body>
<header>
<h1>AURA — Daily Market Briefing</h1>
<p class="muted">${b.date} · generated ${b.generatedAt} UTC · data as of ${b.dataAsOf.listings ?? 'unknown'} · mode: ${b.keyMode} · CMC credits used: ${b.creditsUsed}</p>
${staleBanner}
</header>
<section><h2>Headline</h2>
${b.snapshot.btc ? `<p><strong>BTC ${fmtUsd(b.snapshot.btc.price)}</strong> (${fmtPct(b.snapshot.btc.change24h)} 24h, ${fmtPct(b.snapshot.btc.change7d)} 7d)</p>` : ''}
${b.snapshot.eth ? `<p><strong>ETH ${fmtUsd(b.snapshot.eth.price)}</strong> (${fmtPct(b.snapshot.eth.change24h)} 24h, ${fmtPct(b.snapshot.eth.change7d)} 7d)</p>` : ''}
${globalLine}
<p>Market breadth (top ${b.snapshot.coinsCounted}): <strong>${b.breadth.advancers} up / ${b.breadth.decliners} down</strong> — ${b.breadth.verdict}</p>
</section>
${fearSection}
<section><h2>Top movers (24h)</h2>
<h3>Biggest gainers</h3>
<table><thead><tr><th>#</th><th>Symbol</th><th>Name</th><th>Price</th><th>24h</th><th>Volume 24h</th></tr></thead><tbody>
${gainers}
</tbody></table>
<h3>Biggest losers</h3>
<table><thead><tr><th>#</th><th>Symbol</th><th>Name</th><th>Price</th><th>24h</th><th>Volume 24h</th></tr></thead><tbody>
${losers}
</tbody></table>
</section>
${b.momentum.length > 0 ? `<section><h2>Momentum watch (30d move ≥ 30%)</h2><ul>${momentum}</ul></section>` : ''}
${trendingSection}
<section><h2>Data freshness</h2>
<ul>
<li>Listings (top ${b.snapshot.coinsCounted}): ${b.dataAsOf.listings ?? 'missing'}${b.stale.listings ? ' (cached)' : ''}</li>
<li>Fear &amp; Greed: ${b.dataAsOf.fearGreed ?? 'missing'}${b.stale.fearGreed ? ' (cached)' : ''}</li>
<li>Global metrics: ${b.dataAsOf.globalMetrics ?? 'missing'}${b.stale.globalMetrics ? ' (cached)' : ''}</li>
<li>Keyed endpoints (quotes, trending): ${b.keyMode === 'keyed' ? (b.trending ? 'live' : 'quotes live, trending not on this plan') : 'skipped — no CMC_API_KEY set'}</li>
</ul>
</section>
<section><h2>Sources</h2>
<ul>${b.sources.map((s) => `<li><code>${s}</code></li>`).join('\n')}</ul>
</section>
<footer>AURA is a market briefing agent, not a financial advisor. Nothing here is investment advice or a price prediction.</footer>
</body>
</html>
`;
}
