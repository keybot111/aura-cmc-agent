// Tests for src/signals.mjs — pure functions, deterministic.
// Run: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  topMovers,
  breadth,
  marketSnapshot,
  derivedBtcDominance,
  sentimentDivergence,
  trendingOverlap,
  momentumWatch,
} from '../src/signals.mjs';

const coin = (symbol, change24h, extra = {}) => ({
  symbol,
  name: symbol,
  quote: {
    USD: {
      price: 100,
      percent_change_24h: change24h,
      percent_change_7d: 1,
      percent_change_30d: 5,
      volume_24h: 1000,
      market_cap: 100000,
      ...extra,
    },
  },
});

test('topMovers returns top 5 gainers and losers sorted', () => {
  const listings = [
    coin('AAA', 12),
    coin('BBB', -8),
    coin('CCC', 3),
    coin('DDD', 25),
    coin('EEE', -1),
    coin('FFF', 7),
    coin('GGG', 0.5),
  ];
  const { gainers, losers } = topMovers(listings, 2);
  assert.deepEqual(
    gainers.map((g) => g.symbol),
    ['DDD', 'AAA'],
  );
  assert.deepEqual(
    losers.map((l) => l.symbol),
    ['BBB', 'EEE'],
  );
});

test('topMovers skips coins without a numeric 24h change', () => {
  const listings = [coin('AAA', 5), { symbol: 'XXX', name: 'X', quote: { USD: {} } }];
  const { gainers } = topMovers(listings, 5);
  assert.equal(gainers.length, 1);
  assert.equal(gainers[0].symbol, 'AAA');
});

test('breadth counts advancers/decliners and classifies the verdict', () => {
  const b = breadth([coin('A', 1), coin('B', 2), coin('C', -1), coin('D', 0)]);
  assert.equal(b.advancers, 2);
  assert.equal(b.decliners, 1);
  assert.equal(b.unchanged, 1);
  assert.equal(b.counted, 4);
  assert.equal(b.breadthRatio, 0.5);
  assert.equal(b.verdict, 'mixed');

  const broad = breadth([coin('A', 1), coin('B', 2), coin('C', 3), coin('D', 4)]);
  assert.equal(broad.verdict, 'broad advance');
  const narrow = breadth([coin('A', -1), coin('B', -2), coin('C', -3), coin('D', 1)]);
  assert.equal(narrow.verdict, 'broad decline');
  assert.equal(breadth([]).verdict, 'no data');
});

test('marketSnapshot picks BTC and ETH and sums top-N market cap', () => {
  const snap = marketSnapshot([
    coin('BTC', 1, { market_cap: 1_000_000 }),
    coin('ETH', -2, { market_cap: 400_000 }),
    coin('XRP', 0, { market_cap: 100_000 }),
  ]);
  assert.equal(snap.btc.symbol, 'BTC');
  assert.equal(snap.eth.change24h, -2);
  assert.equal(snap.totalMcapTopN, 1_500_000);
  assert.equal(snap.coinsCounted, 3);
  assert.equal(marketSnapshot([]).btc, null);
});

test('derivedBtcDominance divides BTC mcap by the fetched universe', () => {
  const dom = derivedBtcDominance([
    coin('BTC', 1, { market_cap: 600 }),
    coin('ETH', 1, { market_cap: 400 }),
  ]);
  assert.equal(dom, 60);
  assert.equal(derivedBtcDominance([]), null);
});

test('sentimentDivergence covers the full combination table', () => {
  const cases = [
    [9, 2, 'fearful rally'],
    [9, -3, 'panic selling'],
    [90, -3, 'greedy dip'],
    [90, 2, 'euphoric rally'],
    [30, -2, 'fearful decline'],
    [60, 2, 'confident rally'],
    [30, 2, 'cautious bounce'],
    [60, -2, 'complacent dip'],
    [50, 0.1, 'neutral'],
  ];
  for (const [value, change, label] of cases) {
    assert.equal(sentimentDivergence(value, change).label, label, `value=${value} change=${change}`);
  }
  assert.equal(sentimentDivergence(null, 1).label, 'insufficient data');
  assert.equal(sentimentDivergence(50, null).label, 'insufficient data');
});

test('trendingOverlap finds tokens that are both trending and moving', () => {
  const movers = { gainers: [{ symbol: 'SOL' }, { symbol: 'DOGE' }], losers: [{ symbol: 'ADA' }] };
  assert.deepEqual(trendingOverlap(['sol', 'BTC'], movers), ['SOL']);
  assert.deepEqual(trendingOverlap([], movers), []);
});

test('momentumWatch filters by 30d threshold and sorts by magnitude', () => {
  const rows = momentumWatch(
    [coin('A', 1, { percent_change_30d: 45 }), coin('B', 1, { percent_change_30d: -80 }), coin('C', 1, { percent_change_30d: 10 })],
    30,
  );
  assert.deepEqual(
    rows.map((r) => r.symbol),
    ['B', 'A'],
  );
});
