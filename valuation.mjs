import { marketCapDeclineStats } from './public/archive.js';

const endpoint = 'https://pro-api.coingecko.com/api/v3/coins/';
const day = 86400000;

function daily(rows, minimum = Number.MIN_VALUE) {
  const values = new Map();
  if (!Array.isArray(rows)) return values;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [time, raw] = row;
    const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    // CoinGecko's daily history is sampled at midnight UTC.
    if (Number.isSafeInteger(time) && time > 0 && time % day === 0 &&
        typeof value === 'number' && Number.isFinite(value) && value >= minimum) values.set(time, value);
  }
  return values;
}

const series = values => [...values].sort(([a], [b]) => a - b);

export function valuationSeries(chart, supply) {
  const prices = daily(chart?.prices);
  const cap = series(daily(chart?.market_caps));
  const fdv = new Map();
  for (const [time, units] of daily(supply?.total_supply)) {
    if (!prices.has(time)) continue;
    const value = units * prices.get(time);
    if (Number.isFinite(value)) fdv.set(time, value);
  }
  return { cap, fdv: series(fdv) };
}

async function get(id, key, path, fetcher = fetch) {
  try {
    const response = await fetcher(endpoint + encodeURIComponent(id) + '/' + path, {
      headers: { 'x-cg-pro-api-key': key }, signal: AbortSignal.timeout(6500)
    });
    return { status: response.status, data: response.ok ? await response.json() : null };
  } catch {
    return { status: 0, data: null };
  }
}

export function getMarketChart(id, key) {
  return get(id, key, 'market_chart?vs_currency=usd&days=max&interval=daily');
}

export function peakMarketCap(chart) {
  return [...daily(chart?.market_caps).values()].reduce((peak, value) => Math.max(peak, value), 0) || null;
}

export function completedWeekVolume(chart, now = Date.now()) {
  const volumes = daily(chart?.total_volumes, 0);
  const midnight = Math.floor(now / day) * day;
  // The latest midnight sample may take up to 35 minutes to appear.
  const end = !volumes.has(midnight) && now - midnight < 35 * 60_000 ? midnight - day : midnight;
  return sumWeek(volumes, end);
}

function sumWeek(volumes, end) {
  let sum = 0;
  for (let offset = 0; offset < 7; offset++) {
    const volume = volumes.get(end - offset * day);
    if (volume === undefined) return null;
    sum += volume;
  }
  return Number.isFinite(sum) ? sum : null;
}

export function previousDailyVolumeAverage(chart, quoteTime) {
  if (!Number.isFinite(quoteTime)) return null;
  // Match whole UTC days ending before the latest rolling 24-hour window starts.
  const end = Math.floor((quoteTime - day) / day) * day;
  const total = sumWeek(daily(chart?.total_volumes, 0), end);
  return total === null ? null : total / 7;
}

export function completedPoolWeek(rows, now = Date.now()) {
  // Pool candles are stamped at the start of the day, unlike market volume samples.
  const volumes = daily(Array.isArray(rows) ? rows.filter(Array.isArray)
    .map(([time, , , , , volume]) => [time * 1000 + day, volume]) : null, 0);
  return sumWeek(volumes, Math.floor(now / day) * day);
}

export async function getValuation(id, key, marketChart = getMarketChart(id, key)) {
  const [chart, supply] = await Promise.all([
    marketChart,
    get(id, key, 'total_supply_chart?days=max')
  ]);
  return { ...valuationSeries(chart.data, supply.data),
    price: series(daily(chart.data?.prices)), volume: series(daily(chart.data?.total_volumes, 0)),
    capStatus: chart.status, supplyStatus: supply.status };
}

export function combinedMarketCapDecline(quotes, getPeak) {
  const { total, count } = marketCapDeclineStats(quotes, getPeak);
  return { total, count };
}
