// AURA — market signals. Pure functions over CMC response data.
// No network, no I/O, no price predictions: every signal is a description
// of what already happened, computed deterministically from the data.
//
// Inputs are the `data` arrays/objects of CMC responses:
//   listings: listings/latest `data` (array of coins with quote.USD)
//   fearGreed: fear-and-greed v3 `data` ({ value, value_classification })
//   globalMetrics: global-metrics/quotes/latest `data`

// Top N gainers and losers by 24h percent change, with volume attached.
export function topMovers(listings, n = 5) {
  const rows = (listings ?? [])
    .map((c) => ({
      symbol: c.symbol,
      name: c.name,
      price: c.quote?.USD?.price ?? null,
      change24h: c.quote?.USD?.percent_change_24h ?? null,
      change7d: c.quote?.USD?.percent_change_7d ?? null,
      volume24h: c.quote?.USD?.volume_24h ?? null,
      marketCap: c.quote?.USD?.market_cap ?? null,
    }))
    .filter((r) => typeof r.change24h === 'number');
  const sorted = [...rows].sort((a, b) => b.change24h - a.change24h);
  return {
    gainers: sorted.slice(0, n),
    losers: sorted.slice(-n).reverse(),
  };
}

// Market breadth across the fetched universe: how many coins are up vs down.
export function breadth(listings) {
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  for (const c of listings ?? []) {
    const ch = c.quote?.USD?.percent_change_24h;
    if (typeof ch !== 'number') continue;
    if (ch > 0) advancers += 1;
    else if (ch < 0) decliners += 1;
    else unchanged += 1;
  }
  const counted = advancers + decliners + unchanged;
  return {
    advancers,
    decliners,
    unchanged,
    counted,
    // 0..1, 0.5 = perfectly balanced. Above 0.5 = broad advance.
    breadthRatio: counted === 0 ? null : advancers / counted,
    verdict:
      counted === 0
        ? 'no data'
        : advancers / counted >= 0.65
          ? 'broad advance'
          : advancers / counted <= 0.35
            ? 'broad decline'
            : 'mixed',
  };
}

// Headline numbers for BTC / ETH / total market, from the listings array.
export function marketSnapshot(listings) {
  const bySymbol = new Map((listings ?? []).map((c) => [c.symbol, c]));
  const pick = (symbol) => {
    const c = bySymbol.get(symbol);
    if (!c) return null;
    const q = c.quote?.USD ?? {};
    return {
      symbol,
      name: c.name,
      price: q.price ?? null,
      change24h: q.percent_change_24h ?? null,
      change7d: q.percent_change_7d ?? null,
      marketCap: q.market_cap ?? null,
      volume24h: q.volume_24h ?? null,
    };
  };
  const totalMcapTopN = (listings ?? []).reduce(
    (sum, c) => sum + (c.quote?.USD?.market_cap ?? 0),
    0,
  );
  return { btc: pick('BTC'), eth: pick('ETH'), totalMcapTopN, coinsCounted: listings?.length ?? 0 };
}

// BTC dominance derived from the fetched listings (BTC mcap / sum of the
// fetched universe). Labelled "derived" in output — the authoritative
// figure comes from global-metrics when available.
export function derivedBtcDominance(listings) {
  const snap = marketSnapshot(listings);
  if (!snap.btc?.marketCap || snap.totalMcapTopN <= 0) return null;
  return (snap.btc.marketCap / snap.totalMcapTopN) * 100;
}

// Sentiment-vs-price divergence. A description of the current combination,
// never a prediction. Fear & Greed value 0-100; btcChange24h in percent.
export function sentimentDivergence(fearGreedValue, btcChange24h) {
  if (typeof fearGreedValue !== 'number' || typeof btcChange24h !== 'number') {
    return { label: 'insufficient data', note: 'Need both a Fear & Greed value and BTC 24h change.' };
  }
  const extremeFear = fearGreedValue <= 25;
  const fear = fearGreedValue <= 45;
  const greed = fearGreedValue >= 55;
  const extremeGreed = fearGreedValue >= 75;
  const up = btcChange24h > 0.5;
  const down = btcChange24h < -0.5;

  if (extremeFear && up)
    return {
      label: 'fearful rally',
      note: 'Sentiment is extremely fearful while BTC rose in the last 24h — fear and price disagree.',
    };
  if (extremeFear && down)
    return {
      label: 'panic selling',
      note: 'Extreme fear and falling prices agree — the market is selling into fear.',
    };
  if (extremeGreed && down)
    return {
      label: 'greedy dip',
      note: 'Sentiment is extremely greedy while BTC fell — greed and price disagree.',
    };
  if (extremeGreed && up)
    return {
      label: 'euphoric rally',
      note: 'Extreme greed and rising prices agree — the market is buying into greed.',
    };
  if (fear && down)
    return { label: 'fearful decline', note: 'Fearful sentiment with falling prices.' };
  if (greed && up)
    return { label: 'confident rally', note: 'Greedy sentiment with rising prices.' };
  if (fear && up)
    return { label: 'cautious bounce', note: 'Fearful sentiment, but prices rose in the last 24h.' };
  if (greed && down)
    return { label: 'complacent dip', note: 'Greedy sentiment, but prices fell in the last 24h.' };
  return { label: 'neutral', note: 'Sentiment and price are both near neutral.' };
}

// Overlap between community-trending tokens and the day's movers:
// "talked about AND moving" is a stronger signal than either alone.
export function trendingOverlap(trendingSymbols, movers) {
  const trending = new Set((trendingSymbols ?? []).map((s) => String(s).toUpperCase()));
  const all = [...(movers?.gainers ?? []), ...(movers?.losers ?? [])];
  return all.filter((m) => trending.has(m.symbol)).map((m) => m.symbol);
}

// Coins whose 30d move is large in either direction (momentum watch).
export function momentumWatch(listings, thresholdPct = 30) {
  return (listings ?? [])
    .map((c) => ({
      symbol: c.symbol,
      name: c.name,
      price: c.quote?.USD?.price ?? null,
      change30d: c.quote?.USD?.percent_change_30d ?? null,
    }))
    .filter((r) => typeof r.change30d === 'number' && Math.abs(r.change30d) >= thresholdPct)
    .sort((a, b) => Math.abs(b.change30d) - Math.abs(a.change30d));
}
