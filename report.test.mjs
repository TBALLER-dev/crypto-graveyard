import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getReport, report, validAddress, wrappedSol } from './report.mjs';

const token = { data: { attributes: {
  address: wrappedSol, name: 'Wrapped SOL', symbol: 'SOL', total_reserve_in_usd: '0',
  volume_usd: { h24: null }, price_usd: '25'
} } };
const latest = [Date.UTC(2026, 11, 10) / 1000, 22, 28, 18, 20, 100];
const historic = [Date.UTC(2022, 10, 8) / 1000, 90, 100, 82, 85, 100];
const history = rows => ({ data: { attributes: { ohlcv_list: rows } } });

test('validates the decoded length of the token mint', () => {
  assert.equal(validAddress(wrappedSol), true);
  assert.equal(validAddress('z'.repeat(44)), false);
});

test('retains a peak from years earlier and uses latest candle close for the drawdown', () => {
  const result = report(token, history([latest, historic]), wrappedSol, Date.UTC(2026, 11, 11), 'exhausted');
  assert.equal(result.peak.date, historic[0]);
  assert.equal(result.mark.close, 20);
  assert.equal(result.drop, 80);
  assert.equal(result.price, 25);
  assert.equal(result.liquidity, 0);
  assert.equal(result.volume, null);
});

test('pages backward from the oldest candle and confirms the returned endpoint', async () => {
  const urls = [];
  const result = await getReport(wrappedSol, 'test-key', async (url, options) => {
    urls.push(new URL(url));
    assert.equal(options.headers['x-cg-pro-api-key'], 'test-key');
    if (urls.length === 1) return Response.json(token);
    if (urls.length === 2) return Response.json(history([latest]));
    if (urls.length === 3) return Response.json(history([historic]));
    return Response.json(history([]));
  });
  assert.match(urls[0].pathname, /\/networks\/solana\/tokens\//);
  assert.equal(urls[2].searchParams.get('before_timestamp'), String(latest[0] - 1));
  assert.equal(urls[3].searchParams.get('before_timestamp'), String(historic[0] - 1));
  assert.equal(result.historyState, 'exhausted');
  assert.equal(result.series.length, 2);
});

test('partial history remains visibly partial while a missing feed preserves the snapshot', async () => {
  for (const withCandle of [true, false]) {
    let call = 0;
    const result = await getReport(wrappedSol, 'test-key', async () => {
      call++;
      if (call === 1) return Response.json(token);
      if (withCandle && call === 2) return Response.json(history([historic]));
      return new Response('', { status: 403 });
    });
    assert.equal(result.price, 25);
    assert.equal(result.historyState, withCandle ? 'partial' : 'unavailable');
    if (!withCandle) assert.equal(result.drop, null);
  }
});

test('missing key and wrong token are surfaced as errors', async () => {
  await assert.rejects(getReport(wrappedSol, ''), { status: 503 });
  await assert.rejects(getReport(wrappedSol, 'test-key', async () => Response.json({ data: {} })), { status: 502 });
});

test('curated archive has unique valid mints and handles tiny prices and missing activity', async () => {
  const { archive, belowPeak, activityLabel } = await import('./public/archive.js');
  assert.equal(new Set(archive.map(token => token.mint)).size, archive.length);
  assert.ok(archive.every(token => validAddress(token.mint) && (token.athIssue ? token.peak === null : token.peak > token.price)));
  assert.equal(belowPeak({ peak: 10.2, price: .000104 }), '>99.99%');
  assert.equal(activityLabel(null), 'Activity unknown');
  assert.equal(activityLabel(0), 'No reported 24h volume');
  assert.equal(activityLabel(7.6), 'Thin activity');
});

test('uses daily reported market cap and only same-date supply for historical FDV', async () => {
  const { valuationSeries } = await import('./valuation.mjs');
  const first = Date.UTC(2021, 1, 1);
  const later = Date.UTC(2021, 1, 2);
  const third = Date.UTC(2021, 1, 3);
  const chart = { prices: [[first, 2], [later, 4]], market_caps: [[later, 30], [first, 20], [third, 0]] };
  assert.deepEqual(valuationSeries(chart, { total_supply: [[later, '100'], [third, '200']] }), {
    cap: [[first, 20], [later, 30]], fdv: [[later, 400]]
  });
  assert.deepEqual(valuationSeries(chart, null).fdv, []);
});

test('ticker search preserves distinct Solana mints and filters unrelated and non-Solana results', async () => {
  const { matches } = await import('./search.mjs');
  const duplicate = { attributes: { address: wrappedSol, name: 'Test token', symbol: 'SAMO' }, type: 'token' };
  const found = matches('samo', [{ ...duplicate, id: 'eth_' + wrappedSol }, { ...duplicate, id: 'solana_' + wrappedSol }]);
  assert.equal(found.length, 2);
  assert.equal(found[1].mint, wrappedSol);
  assert.equal(matches('unrelated', [{ ...duplicate, id: 'solana_' + wrappedSol }]).length, 0);
});

test('historical peak market cap uses only positive daily samples', async () => {
  const { peakMarketCap } = await import('./valuation.mjs');
  const first = Date.UTC(2021, 1, 1);
  const later = Date.UTC(2021, 1, 2);
  assert.equal(peakMarketCap({ market_caps: [[first, 125], [later, 20], [later + 3000, 900]] }), 125);
  assert.equal(peakMarketCap({ market_caps: [[first, 0]] }), null);
});

test('Graves of the Day are shared throughout a UTC day and rotate at midnight', async () => {
  const { archive, gravesOfTheDay, dayMs } = await import('./public/archive.js');
  const midnight = Date.UTC(2026, 11, 12);
  const first = gravesOfTheDay(archive, midnight);
  const last = gravesOfTheDay([...archive].reverse(), midnight + dayMs - 1);
  const next = gravesOfTheDay(archive, midnight + dayMs);
  assert.equal(first.length, 4);
  assert.deepEqual(first, last);
  assert.equal(next.length, 4);
  assert.equal(new Set([...first, ...next].map(token => token.id)).size, 8);
});

test('community tombstones persist once per mint, including concurrent submissions', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createTombstoneStore } = await import('./tombstones.mjs');
  const folder = await mkdtemp(join(tmpdir(), 'graveyard-test-'));
  try {
    const file = join(folder, 'tombstones.json');
    const store = createTombstoneStore(file, []);
    const start = Date.UTC(2025, 0, 1) / 1000;
    const lookup = async mint => ({
      mint, name: 'Wrapped SOL', symbol: 'SOL', price: 20, peak: { high: 100 },
      series: [0, 1, 90].map(day => ({ date: start + day * 86400, close: 20, volumeUsd: 100_000 }))
    });
    const results = await Promise.allSettled([store.add(wrappedSol, lookup), store.add(wrappedSol, lookup)]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
    assert.equal((await createTombstoneStore(file, []).list())[0].mint, wrappedSol);
    await assert.rejects(store.add('not-a-mint', lookup), { status: 400 });
    await assert.rejects(createTombstoneStore(file, [{ mint: wrappedSol }]).add(wrappedSol, lookup), { status: 409 });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('automatic tombstone eligibility reports all failures and counts distinct volume days', async () => {
  const { failedTombstoneChecks } = await import('./eligibility.mjs');
  const start = Date.UTC(2025, 0, 1) / 1000;
  const candle = (day, close, volumeUsd) => ({ date: start + day * 86400, close, volumeUsd });
  const base = { price: 20, peak: { high: 100 } };
  const eligible = { ...base, series: [candle(0, 80, 100_000), candle(1, 70, 100_000), candle(90, 20, 100_000)] };
  assert.deepEqual(failedTombstoneChecks(eligible), []);
  const failing = { ...base, series: [candle(0, 80, 100_000), candle(0, 75, 200_000), candle(89, 21, 99_999)] };
  const failures = failedTombstoneChecks(failing);
  assert.equal(failures.length, 3);
  assert.match(failures[0], /89 days/);
  assert.match(failures[1], /79\.00%/);
  assert.match(failures[2], /1 qualifying day/);
});

test('rejected submissions return failed checks and never reach the store', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createTombstoneStore } = await import('./tombstones.mjs');
  const folder = await mkdtemp(join(tmpdir(), 'graveyard-eligibility-'));
  try {
    const store = createTombstoneStore(join(folder, 'tombstones.json'), []);
    await assert.rejects(store.add(wrappedSol, async () => ({
      mint: wrappedSol, price: 25, peak: { high: 40 }, series: []
    })), error => error.status === 422 && error.failedChecks.length === 3);
    assert.deepEqual(await store.list(), []);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('a one-candle archive record has no comparable drawdown and is excluded from Graves of the Day', async () => {
  const { belowPeak, gravesOfTheDay } = await import('./public/archive.js');
  const limited = { peak: 1, price: 1, limitedHistory: true };
  assert.equal(belowPeak(limited), 'Unavailable');
  assert.deepEqual(gravesOfTheDay([limited]), []);
});

test('Resurrection Watch requires fresh prices and all three comeback signals', async () => {
  const { resurrectionReading } = await import('./public/archive.js');
  const now = Date.UTC(2026, 11, 12);
  const quote = { peak: 10, price: 5, change7d: 10, volume: 0, volume7d: 100_000, updated: new Date(now).toISOString() };
  assert.deepEqual(resurrectionReading(quote, now), { drawdown: 50, priceQualifies: true, qualifies: true });
  for (const fields of [{ change7d: 9.99 }, { volume7d: 99_999 }, { volume7d: null, volume: 200_000 }, { price: 5.01 }]) {
    assert.equal(resurrectionReading({ ...quote, ...fields }, now).qualifies, false);
  }
  assert.equal(resurrectionReading({ ...quote, change7d: null }, now), null);
  assert.equal(resurrectionReading({ ...quote, updated: new Date(now - 86_400_001).toISOString() }, now), null);
});

test('seven-day volume sums seven completed UTC samples and rejects gaps', async () => {
  const { completedWeekVolume } = await import('./valuation.mjs');
  const day = 86_400_000;
  const midnight = Date.UTC(2026, 11, 12);
  const rows = Array.from({ length: 7 }, (_, index) => [midnight - index * day, index * 10]);
  assert.equal(completedWeekVolume({ total_volumes: [...rows, [midnight + 3_600_000, 1000]] }, midnight + 7_200_000), 210);
  assert.equal(completedWeekVolume({ total_volumes: rows.filter((_, index) => index !== 2) }, midnight), null);
  const prior = rows.map(([time, volume]) => [time - day, volume]);
  assert.equal(completedWeekVolume({ total_volumes: prior }, midnight + 60_000), 210);
  assert.equal(completedWeekVolume({ total_volumes: prior }, midnight + 3_600_000), null);
});

test('flowers are shared, idempotent per browser and grave, and persist across restarts', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { randomUUID } = await import('node:crypto');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createFlowerStore } = await import('./flowers.mjs');
  const folder = await mkdtemp(join(tmpdir(), 'graveyard-flowers-'));
  try {
    const file = join(folder, 'flowers.json');
    const store = createFlowerStore(file);
    const visitor = randomUUID();
    const other = randomUUID();
    assert.deepEqual(await store.status(wrappedSol, visitor), { count: 0, left: false });
    await Promise.all([store.leave(wrappedSol, visitor), store.leave(wrappedSol, visitor)]);
    assert.deepEqual(await store.status(wrappedSol, other), { count: 1, left: false });
    assert.deepEqual(await store.leave(wrappedSol, other), { count: 2, left: true });
    assert.deepEqual(await createFlowerStore(file).status(wrappedSol, visitor), { count: 2, left: true });
    assert.deepEqual(await store.status('different-grave', visitor), { count: 0, left: false });
    assert.deepEqual(await store.counts(), { [wrappedSol]: 2 });
    await assert.rejects(store.status(wrappedSol, 'invalid'), { status: 400 });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('weekly volume baselines exclude the latest rolling 24h and pool totals exclude today', async () => {
  const { previousDailyVolumeAverage, completedPoolWeek } = await import('./valuation.mjs');
  const day = 86_400_000;
  const today = Date.UTC(2026, 11, 12);
  const dailyVolumes = [[today, 9999], ...Array.from({ length: 7 }, (_, index) => [today - (index + 1) * day, 10])];
  assert.equal(previousDailyVolumeAverage({ total_volumes: dailyVolumes }, today + day / 2), 10);
  assert.equal(previousDailyVolumeAverage({ total_volumes: dailyVolumes.slice(0, -1) }, today + day / 2), null);
  const candles = Array.from({ length: 8 }, (_, index) => [(today - index * day) / 1000, 1, 1, 1, 1, index ? 10 : 9999]);
  assert.equal(completedPoolWeek(candles, today + day / 2), 70);
  assert.equal(completedPoolWeek(candles.slice(0, -1), today + day / 2), null);
  assert.equal(completedPoolWeek(candles.map(row => [...row.slice(0, 5), 0]), today + day / 2), 0);
});

test('gravestone prices compact five or more leading decimal zeros', async () => {
  const { compactTinyPrice } = await import('./public/archive.js');
  assert.equal(compactTinyPrice('$0.0000001604'), '$0.0₆1604');
  assert.equal(compactTinyPrice('$0.000004100'), '$0.0₅4100');
  assert.equal(compactTinyPrice('$0.00004010'), '$0.00004010');
  assert.equal(compactTinyPrice('$0.00000000000012'), '$0.0₁₂12');
  assert.equal(compactTinyPrice('$0.00'), '$0.00');
  assert.equal(compactTinyPrice('Unavailable'), 'Unavailable');
});

test('Resurrection Watch measures volume surges only against a positive reported baseline', async () => {
  const { resurrectionVolumeMultiplier } = await import('./public/archive.js');
  assert.equal(resurrectionVolumeMultiplier({ volume: 300, previousVolumeAverage: 125 }), 2.4);
  assert.equal(resurrectionVolumeMultiplier({ volume: 0, previousVolumeAverage: 125 }), 0);
  assert.equal(resurrectionVolumeMultiplier({ volume: 200, previousVolumeAverage: 0 }), null);
  assert.equal(resurrectionVolumeMultiplier({ volume: null, previousVolumeAverage: 125 }), null);
});

test('combined market cap decline sums only comparable market-cap pairs', async () => {
  const { combinedMarketCapDecline } = await import('./valuation.mjs');
  const peaks = new Map([['first', 120], ['second', 200], ['missing-current', 70]]);
  const quotes = [
    { id: 'first', marketCap: 40 },
    { id: 'second', marketCap: 180 },
    { id: 'missing-current', marketCap: null },
    { id: 'missing-peak', marketCap: 5 }
  ];
  assert.deepEqual(combinedMarketCapDecline(quotes, id => peaks.get(id)), { total: 100, count: 2 });
  assert.deepEqual(combinedMarketCapDecline(quotes, () => null), { total: null, count: 0 });
});

test('Average Fall uses unrounded ATH declines and excludes incomparable records', async () => {
  const { averageFall } = await import('./public/archive.js');
  const tokens = [
    { id: 'snapshot', peak: 3, price: 1 },
    { id: 'live', peak: 4, price: 3 },
    { indexed: true, peak: 4, price: 1 },
    { limitedHistory: true, peak: 4, price: 1 },
    { peak: 0, price: 0 },
    { peak: 4, price: null },
    { peak: 4, price: 5 }
  ];
  const quotes = new Map([['live', { peak: 5, price: 1 }]]);
  const result = averageFall(tokens, quotes);
  assert.equal(result.count, 2);
  assert.equal(result.average, ((1 - 3) / 3 * 100 - 80) / 2);
  assert.deepEqual(averageFall(tokens.slice(2), quotes), { average: null, count: 0 });
});

test('obituary comparisons exclude pool snapshots and unavailable caps', async () => {
  const { obituaryMarketCap } = await import('./public/obituary.js');
  assert.deepEqual(obituaryMarketCap({ marketCap: 25 }, 100), { difference: 75, percent: 75 });
  assert.deepEqual(obituaryMarketCap({ marketCap: 120 }, 100), { difference: -20, percent: -20 });
  assert.equal(obituaryMarketCap({ indexed: true, marketCap: 25 }, 100), null);
  assert.equal(obituaryMarketCap({ marketCap: null }, 100), null);
});

test('obituary text distinguishes pool history and reported zero volume from missing values', async () => {
  const { obituaryNarrative } = await import('./public/obituary.js');
  const money = value => '$' + value;
  const format = { price: money, usd: money, volume: money };
  const text = obituaryNarrative({ name: 'Token', indexed: true, peak: 2, price: 0.5, volume: 9 }, {
    ...format, peakCap: 100, volume7d: 0
  });
  assert.match(text, /available Solana pool history/);
  assert.match(text, /75% below that high/);
  assert.match(text, /\$0 in trading volume over seven completed UTC days/);
  assert.doesNotMatch(text, /all-time high|market cap went/);
  assert.doesNotMatch(obituaryNarrative({ name: 'Token', volume: null }, format), /\$0|trading volume/);
});

test('obituary chart ranges are anchored to the last available observation', async () => {
  const { chartPointsInRange } = await import('./public/obituary.js');
  const day = 86_400_000;
  const points = [[day, 4], [2 * day, 0], [61 * day, 9], [91 * day, 10]];
  assert.deepEqual(chartPointsInRange(points, '30'), points.slice(2));
  assert.deepEqual(chartPointsInRange(points, 'all'), points);
});

test('Most Mourned orders persisted rose counts and excludes zero and unknown votes', async () => {
  const { mostMourned } = await import('./public/archive.js');
  const tokens = [
    { mint: 'z', name: 'Zeta' }, { mint: 'a', name: 'Alpha' },
    { mint: 'b', name: 'Beta' }, { mint: 'c', name: 'Charlie' }, { mint: 'd', name: 'Delta' }
  ];
  const roses = new Map([['z', 3], ['b', 4], ['a', 3], ['d', 0], ['removed', 100]]);
  assert.deepEqual(mostMourned(tokens, roses).map(({ token, roses: count, rank }) => [token.mint, count, rank]),
    [['b', 4, 1], ['a', 3, 2], ['z', 3, 2]]);
});

test('rose rate limiter blocks repeated attempts and resets at the next interval', async () => {
  const { createRoseRateLimiter } = await import('./flowers.mjs');
  let now = 0;
  const allow = createRoseRateLimiter({ limit: 2, interval: 1000, now: () => now });
  assert.equal(allow('address-a'), true);
  assert.equal(allow('address-a'), true);
  assert.equal(allow('address-a'), false);
  assert.equal(allow('address-b'), true);
  now = 1000;
  assert.equal(allow('address-a'), true);
});

test('a flagged ATH stays unavailable after a live market refresh', async () => {
  const { archive, listedPeak, belowPeak, withDailyChartHigh, averageFall, resurrectionReading } = await import('./public/archive.js');
  const peep = archive.find(token => token.id === 'peepo-sol');
  const updated = new Date().toISOString();
  const market = { ath: 30_927_359, ath_date: '2023-12-13T11:04:52.000Z' };
  const fields = listedPeak(peep, market, market.ath_date);
  assert.deepEqual(fields, { peak: null, peakDate: null });
  assert.equal(belowPeak({ ...peep, ...fields }), 'Unavailable');
  const displayed = withDailyChartHigh({ ...peep, ...fields });
  assert.equal(displayed.peak, 0.0003756155437017804);
  assert.equal(displayed.peakDate, '2023-12-11T00:00:00.000Z');
  assert.notEqual(belowPeak(displayed), 'Unavailable');
  assert.deepEqual(averageFall([displayed], new Map()), { average: null, count: 0 });
  assert.equal(resurrectionReading({ ...peep, ...fields, updated, change7d: 150, volume7d: 1_000_000 }), null);
  assert.deepEqual(listedPeak({ peak: 2 }, { ath: 2 }, market.ath_date), { peak: 2, peakDate: market.ath_date });
});

test('Signs of Life selects the largest matching pool and distinguishes missing data from zero', async () => {
  const { onchainReadings } = await import('./onchain.mjs');
  const mint = wrappedSol;
  const other = '2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump';
  const pool = (address, reserve, pair) => ({
    attributes: { address, reserve_in_usd: reserve, name: 'Token / SOL', transactions: { h24: { buys: 0 } } },
    relationships: { base_token: { data: { id: 'solana_' + pair } }, dex: { data: { id: 'raydium' } } }
  });
  const pools = {
    data: [pool(mint, '100', mint), pool(other, '1000', mint), pool(other, '9000', other)],
    included: [{ type: 'dex', id: 'raydium', attributes: { name: 'Raydium' } }]
  };
  const response = onchainReadings(mint, { data: { attributes: { address: mint, total_reserve_in_usd: '0' } } },
    { data: { attributes: { address: other, holders: { count: 100 } } } }, pools,
    { result: { value: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      data: { parsed: { type: 'mint', info: { mintAuthority: null, freezeAuthority: other } } } } } });
  assert.equal(response.liquidity, 0);
  assert.equal(response.holders, null);
  assert.deepEqual(response.pool, {
    address: other, name: 'Token / SOL', dex: 'Raydium', liquidity: 1000, buys: 0, sells: null, coverage: 2
  });
  assert.deepEqual(response.mintAuthority, { active: false, address: null });
  assert.deepEqual(response.freezeAuthority, { active: true, address: other });
});

test('Signs of Life deduplicates concurrent requests and reuses its cache', async () => {
  const { createOnchainActivity } = await import('./onchain.mjs');
  let requests = 0;
  const lookup = createOnchainActivity('test-key', {
    fetcher: async () => {
      requests++;
      return Response.json({ data: { attributes: { address: wrappedSol, total_reserve_in_usd: '10' } } });
    }
  });
  await Promise.all([lookup(wrappedSol), lookup(wrappedSol)]);
  assert.equal(requests, 4);
  assert.equal((await lookup(wrappedSol)).liquidity, 10);
  assert.equal(requests, 4);
});

test('Time Machine assigns verified ATH years in UTC and keeps alternate highs unclassified', async () => {
  const { verifiedAthYear } = await import('./public/archive.js');
  const token = { peak: 10 };
  const fallback = '2021-07-01T00:00:00Z';
  assert.equal(verifiedAthYear(token, null, fallback), 2021);
  assert.equal(verifiedAthYear(token, { peak: 12, peakDate: '2028-01-01T01:00:00+02:00' }, fallback), 2027);
  assert.equal(verifiedAthYear(token, { peak: 12, peakDate: null }, fallback), null);
  assert.equal(verifiedAthYear(token, null, 'unknown'), null);
  for (const flag of ['indexed', 'dailyHigh', 'limitedHistory', 'athIssue']) {
    assert.equal(verifiedAthYear({ ...token, [flag]: true }, null, fallback), null);
  }
});

test('era market cap totals use comparable pairs and rank the biggest dollar decline', async () => {
  const { marketCapDeclineStats } = await import('./public/archive.js');
  const peaks = new Map([['a', 400], ['b', 700], ['c', 100]]);
  const getPeak = id => peaks.get(id);
  assert.deepEqual(marketCapDeclineStats([
    { id: 'a', marketCap: 300 }, { id: 'b', marketCap: 200 },
    { id: 'c', marketCap: 110 }, { id: 'missing', marketCap: 1 }
  ], getPeak), { total: 590, count: 3, biggest: { id: 'b', decline: 500 } });
  assert.deepEqual(marketCapDeclineStats([{ id: 'c', marketCap: 110 }], getPeak),
    { total: -10, count: 1, biggest: null });
});

test('archive sorting distinguishes missing observations, zero volume and alternate peak dates', async () => {
  const { archiveSortValue, compareArchiveReadings } = await import('./public/archive.js');
  const token = { peak: 10, price: 1, peakDate: '2021-10-01T00:00:00Z', marketCap: 150 };
  assert.equal(archiveSortValue('drop', token), 90);
  assert.equal(archiveSortValue('drop', { ...token, price: null }), null);
  assert.equal(archiveSortValue('drop', { ...token, indexed: true }), 90);
  const daily = { ...token, athIssue: true, dailyHigh: { price: 4, date: '2023-12-11T00:00:00Z' } };
  assert.equal(archiveSortValue('drop', daily), 75);
  assert.equal(archiveSortValue('peak-old', daily), Date.parse(daily.dailyHigh.date));
  assert.equal(archiveSortValue('peak-new', { ...token, limitedHistory: true }), null);
  assert.equal(archiveSortValue('cap-decline', token, 450), 300);
  assert.equal(archiveSortValue('cap-decline', { ...token, indexed: true }, 450), null);
  assert.equal(archiveSortValue('peak-cap', token, null), null);
  assert.equal(archiveSortValue('volume-low', token, null, 0), 0);
  for (const direction of [-1, 1]) assert.ok(compareArchiveReadings(null, 0, direction) > 0);
});

test('search snapshots attach pool metrics only to the matching Solana tokens', async () => {
  const { matches } = await import('./search.mjs');
  const base = { id: 'solana_' + wrappedSol, type: 'token',
    attributes: { address: wrappedSol, name: 'Test lookup', symbol: 'TEST' } };
  const pool = { id: 'solana_' + wrappedSol, type: 'pool',
    relationships: { base_token: { data: { id: base.id } } },
    attributes: { address: wrappedSol, base_token_price_usd: '0.25', market_cap_usd: null,
      volume_usd: { h24: '0' } } };
  const [result] = matches('test', [base], [pool]);
  assert.equal(result.price, .25);
  assert.equal(result.marketCap, null);
  assert.equal(result.volume, 0);
  assert.equal(result.poolSnapshot, true);
  assert.equal(matches('test', [base], [{ ...pool, id: 'eth_' + wrappedSol }])[0].price, undefined);
});
