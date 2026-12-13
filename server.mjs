import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { failedTombstoneChecks } from './eligibility.mjs';
import { createFlowerStore, createRoseRateLimiter } from './flowers.mjs';
import { createOnchainActivity } from './onchain.mjs';
import { createTombstoneStore } from './tombstones.mjs';
import { matches } from './search.mjs';
import { getValuation, getMarketChart, peakMarketCap, completedWeekVolume, previousDailyVolumeAverage, completedPoolWeek, combinedMarketCapDecline } from './valuation.mjs';
import { tokenLogos } from './public/token-logos.js';
import { peakDates } from './public/peak-dates.js';
import { archive, listedPeak, resurrectionReading } from './public/archive.js';
import { getReport, DataError, validAddress } from './report.mjs';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3100);
const key = process.env.COINGECKO_API_KEY?.trim();
const tombstones = createTombstoneStore(
  process.env.TOMBSTONES_FILE || fileURLToPath(new URL('./.tombstones.json', import.meta.url)), archive
);
const flowers = createFlowerStore(
  process.env.FLOWERS_FILE || fileURLToPath(new URL('./.flowers.json', import.meta.url))
);
const allowRoseAttempt = createRoseRateLimiter();
const lookupOnchain = createOnchainActivity(key);
const assets = {
  '/': ['index.html', 'text/html'],
  '/og-image.jpg': ['og-image.jpg', 'image/jpeg'],
  '/coingecko-symbol.svg': ['coingecko-symbol.svg', 'image/svg+xml'],
  '/style.css': ['style.css', 'text/css'],
  '/fonts/barlow-semi-condensed-400.ttf': ['fonts/barlow-semi-condensed-400.ttf', 'font/ttf'],
  '/fonts/barlow-semi-condensed-500.ttf': ['fonts/barlow-semi-condensed-500.ttf', 'font/ttf'],
  '/fonts/barlow-semi-condensed-600.ttf': ['fonts/barlow-semi-condensed-600.ttf', 'font/ttf'],
  '/fonts/barlow-semi-condensed-700.ttf': ['fonts/barlow-semi-condensed-700.ttf', 'font/ttf'],
  '/fonts/cinzel.ttf': ['fonts/cinzel.ttf', 'font/ttf'],
  '/app.js': ['app.js', 'text/javascript'],
  '/obituary.js': ['obituary.js', 'text/javascript'],
  '/archive.js': ['archive.js', 'text/javascript'],
  '/peak-dates.js': ['peak-dates.js', 'text/javascript'],
  '/token-logos.js': ['token-logos.js', 'text/javascript'],
  '/archive-roster.js': ['archive-roster.js', 'text/javascript'],
  '/resurrection-frame.png': ['resurrection-frame.png', 'image/png'],
  '/resurrection-growth.jpg': ['resurrection-growth.jpg', 'image/jpeg'],
  '/resurrection-growth-hd.jpg': ['resurrection-growth-hd.jpg', 'image/jpeg'],
  '/graveyard.jpg': ['graveyard.jpg', 'image/jpeg'],
  '/daily-graves-cemetery.jpg': ['daily-graves-cemetery.jpg', 'image/jpeg'],
  '/burial-grounds-entrance.jpg': ['burial-grounds-entrance.jpg', 'image/jpeg'],
  '/burial-ground-mist.webp': ['burial-ground-mist.webp', 'image/webp'],
  '/revival-forest-light.webp': ['revival-forest-light.webp', 'image/webp'],
  '/find-a-grave-lantern.jpg': ['find-a-grave-lantern.jpg', 'image/jpeg'],
  '/carved-tombstone.png': ['carved-tombstone.png', 'image/png'],
  '/tombstone-stone.jpg': ['tombstone-stone.jpg', 'image/jpeg']
};
const pending = new Map();
const cache = new Map();

async function lookup(mint) {
  if (!validAddress(mint)) throw new DataError(400, 'Enter a valid public Solana token mint address.');
  const hit = cache.get(mint);
  if (hit && Date.now() - hit.time < 60_000) return hit.data;
  if (pending.has(mint)) return pending.get(mint);
  if (pending.size >= 4) throw new DataError(429, 'Crypto Graveyard is busy. Try again shortly.');
  const job = getReport(mint, key).then(data => {
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(mint, { data, time: Date.now() });
    return data;
  }).finally(() => pending.delete(mint));
  pending.set(mint, job);
  return job;
}

const valuationCache = new Map();
const chartCache = new Map();

function lookupChart(id) {
  const hit = chartCache.get(id);
  if (hit && Date.now() - hit.time < (hit.failed ? 60_000 : 1_800_000)) return hit.result;
  if (chartCache.size >= 256) chartCache.delete(chartCache.keys().next().value);
  const entry = { time: Date.now(), failed: false };
  entry.result = getMarketChart(id, key).then(result => {
    entry.failed = result.status !== 200;
    entry.peak = peakMarketCap(result.data);
    return result;
  });
  chartCache.set(id, entry);
  return entry.result;
}

const poolVolumeCache = new Map();

function lookupPoolWeek(mint, now) {
  const midnight = Math.floor(now / 86_400_000);
  const hit = poolVolumeCache.get(mint);
  if (hit && hit.midnight === midnight && Date.now() - hit.time < (hit.failed ? 60_000 : 1_800_000)) {
    return hit.result;
  }
  if (poolVolumeCache.size >= 256) poolVolumeCache.delete(poolVolumeCache.keys().next().value);
  const entry = { midnight, time: Date.now(), failed: false };
  const query = new URLSearchParams({
    limit: '7', currency: 'usd', include_empty_intervals: 'true', include_inactive_source: 'true',
    before_timestamp: String(midnight * 86_400 - 1)
  });
  entry.result = fetch('https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/' +
    encodeURIComponent(mint) + '/ohlcv/day?' + query, {
    headers: { 'x-cg-pro-api-key': key }, signal: AbortSignal.timeout(6500)
  }).then(async response => {
    if (!response.ok) throw new Error();
    const answer = await response.json();
    if (answer.meta?.base?.address !== mint && answer.meta?.quote?.address !== mint) return null;
    return completedPoolWeek(answer.data?.attributes?.ohlcv_list, now);
  }).catch(() => {
    entry.failed = true;
    return null;
  });
  poolVolumeCache.set(mint, entry);
  return entry.result;
}

async function archiveVolumeDetails(ids) {
  if (!ids) return [];
  const requested = new Set(ids.split(',').slice(0, 12));
  const selected = [...archive, ...await tombstones.list()].filter(token => requested.has(token.id));
  const now = Date.now();
  return Promise.all(selected.map(async ({ id, indexed, mint }) => {
    if (!key) return { id, volume7d: null, historicalMarketCap: null };
    if (indexed) return { id, volume7d: await lookupPoolWeek(mint, now), historicalMarketCap: null, pool: true };
    const chart = await lookupChart(id);
    return { id, volume7d: completedWeekVolume(chart.data, now), historicalMarketCap: peakMarketCap(chart.data) };
  }));
}

async function archivePeaks(ids) {
  if (!key || !ids) return [];
  const requested = new Set(ids.split(',').slice(0, 4));
  const selected = archive.filter(({ id, indexed }) => !indexed && requested.has(id));
  return Promise.all(selected.map(async ({ id }) => {
    const chart = await lookupChart(id);
    return { id, historicalMarketCap: peakMarketCap(chart.data) };
  }));
}

async function lookupValuation(id) {
  if (!id || !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(id)) throw new DataError(400, 'Invalid CoinGecko coin ID.');
  if (!key) throw new DataError(503, 'Historical valuations need a CoinGecko key.');
  const hit = valuationCache.get(id);
  if (hit && Date.now() - hit.time < 300_000) return hit.result;
  if (valuationCache.size >= 64) valuationCache.delete(valuationCache.keys().next().value);
  const result = getValuation(id, key, lookupChart(id));
  valuationCache.set(id, { time: Date.now(), result });
  return result;
}

const searchCache = new Map();

async function search(query) {
  query = query?.trim().replace(/^\$/, '').trim().toLowerCase();
  if (!query || query.length < 2 || query.length > 80) throw new DataError(400, 'Enter a ticker or name of 2 to 80 characters.');
  const fallback = matches(query);
  if (!key) {
    if (fallback.length) return fallback;
    throw new DataError(503, 'Search beyond the featured archive needs a CoinGecko key.');
  }
  const hit = searchCache.get(query);
  if (hit && Date.now() - hit.time < 60_000) return hit.job;
  if (searchCache.size >= 64) searchCache.delete(searchCache.keys().next().value);
  const params = new URLSearchParams({ query, network: 'solana', include: 'base_token,quote_token' });
  const job = fetch('https://pro-api.coingecko.com/api/v3/onchain/search/pools?' + params, {
    headers: { 'x-cg-pro-api-key': key }, signal: AbortSignal.timeout(6500)
  }).then(async response => {
    if (!response.ok) throw new DataError(502, 'CoinGecko search is temporarily unavailable. Try again shortly.');
    const payload = await response.json();
    return matches(query, payload?.included, payload?.data);
  }).catch(() => {
    if (fallback.length) return fallback;
    throw new DataError(502, 'CoinGecko search is temporarily unavailable. Try again shortly.');
  });
  searchCache.set(query, { time: Date.now(), job });
  return job;
}

const listedArchive = new Map(archive.filter(token => !token.indexed).map(token => [token.id, token]));
let marketCache;
let marketRequest;

async function archiveQuotes() {
  if (!key) return [];
  if (marketCache && Date.now() - marketCache.at < 60_000) return marketCache.rows;
  if (marketRequest) return marketRequest;
  const query = new URLSearchParams({
    vs_currency: 'usd', per_page: '250', price_change_percentage: '7d,30d',
    ids: [...listedArchive.keys()].join(',')
  });
  marketRequest = fetch('https://pro-api.coingecko.com/api/v3/coins/markets?' + query, {
    headers: { 'x-cg-pro-api-key': key }, signal: AbortSignal.timeout(5000)
  }).then(async response => {
    if (!response.ok) return [];
    const payload = await response.json();
    if (!Array.isArray(payload)) return [];
    return payload.filter(row => row && listedArchive.has(row.id) &&
      (listedArchive.get(row.id).athIssue || (Number.isFinite(row.ath) && row.ath > 0 && row.current_price <= row.ath)) &&
      Number.isFinite(row.current_price) && row.current_price >= 0 &&
      (row.total_volume === null || (Number.isFinite(row.total_volume) && row.total_volume >= 0)) &&
      typeof row.last_updated === 'string' && Number.isFinite(Date.parse(row.last_updated)))
      .map(row => ({ id: row.id, price: row.current_price,
        ...listedPeak(listedArchive.get(row.id), row, peakDates[row.id]),
        volume: row.total_volume, updated: row.last_updated,
        change7d: Number.isFinite(row.price_change_percentage_7d_in_currency)
          ? row.price_change_percentage_7d_in_currency : null,
        change30d: Number.isFinite(row.price_change_percentage_30d_in_currency)
          ? row.price_change_percentage_30d_in_currency : null,
        marketCap: positive(row.market_cap), fdv: positive(row.fully_diluted_valuation), totalSupply: positive(row.total_supply) }));
  }).catch(() => []).then(rows => {
    marketCache = { rows, at: Date.now() };
    return rows;
  }).finally(() => { marketRequest = undefined; });
  return marketRequest;
}

// Historical market-cap peaks change slowly. Share chart requests with the archive
// and keep the smaller peak values for a day so page loads do not re-fetch history.
const aftermathPeaks = new Map();
let aftermathRequest;

function aftermathMarketCaps() {
  if (aftermathRequest) return aftermathRequest;
  aftermathRequest = (async () => {
    const quotes = (await archiveQuotes()).filter(row => row.marketCap > 0);
    const now = Date.now();
    const pendingPeaks = quotes.filter(({ id }) => (aftermathPeaks.get(id)?.expires ?? 0) <= now);
    for (let start = 0; start < pendingPeaks.length; start += 4) {
      const results = await Promise.all(pendingPeaks.slice(start, start + 4).map(async ({ id }) => {
        const chart = await lookupChart(id);
        if (chart.status === 200 || chart.status === 404) {
          aftermathPeaks.set(id, { peak: peakMarketCap(chart.data), expires: now + 86_400_000 });
        }
        return chart.status;
      }));
      if (results.some(status => [0, 401, 403, 429].includes(status))) break;
    }
    return combinedMarketCapDecline(quotes, id => aftermathPeaks.get(id)?.peak);
  })().finally(() => { aftermathRequest = undefined; });
  return aftermathRequest;
}

let resurrectionRequest;

function resurrectionQuotes() {
  if (resurrectionRequest) return resurrectionRequest;
  resurrectionRequest = (async () => {
    const now = Date.now();
    const rows = (await archiveQuotes()).filter(row => resurrectionReading(row, now));
    const candidates = rows.filter(row => resurrectionReading(row, now).priceQualifies);
    const volumes = new Map();
    for (let start = 0; start < candidates.length; start += 6) {
      await Promise.all(candidates.slice(start, start + 6).map(async ({ id, updated }) => {
        const chart = await lookupChart(id);
        volumes.set(id, {
          volume7d: completedWeekVolume(chart.data, now),
          previousVolumeAverage: previousDailyVolumeAverage(chart.data, Date.parse(updated))
        });
      }));
    }
    return rows.map(row => ({
      ...row, volume7d: null, previousVolumeAverage: null, ...volumes.get(row.id)
    }));
  })().finally(() => { resurrectionRequest = undefined; });
  return resurrectionRequest;
}

const positive = value => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;

async function submissionMint(request) {
  if (request.headers['sec-fetch-site'] === 'cross-site' ||
      !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new DataError(415, 'Use the tombstone form to submit a mint.');
  }
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1024) throw new DataError(413, 'The submission is too large.');
  }
  try {
    return JSON.parse(body)?.mint;
  } catch {
    throw new DataError(400, 'Invalid tombstone submission.');
  }
}

async function sendTokenLogo(response, mint) {
  if (!validAddress(mint)) throw new DataError(400, 'Enter a valid Solana token mint.');
  const source = tokenLogos[mint] ?? (await tombstones.list()).find(token => token.mint === mint)?.logoUrl;
  if (typeof source !== 'string' || !/^https:\/\/coin-images\.coingecko\.com\/coins\/images\/\d+\//.test(source)) {
    throw new DataError(404, 'No token logo is available.');
  }
  const upstream = await fetch(source, {
    redirect: 'error', signal: AbortSignal.timeout(2200)
  });
  const type = upstream.headers.get('content-type')?.split(';')[0];
  if (!upstream.ok || !upstream.body || !/^image\/(png|jpeg|webp|gif|avif)$/.test(type)) {
    await upstream.body?.cancel();
    throw new DataError(404, 'No token logo is available.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of upstream.body) {
    size += chunk.byteLength;
    if (size > 512 * 1024) throw new DataError(413, 'The token logo is too large.');
    chunks.push(chunk);
  }
  return send(response, 200, type, Buffer.concat(chunks, size), 'public, max-age=86400');
}

function send(response, status, type, body, cacheControl = 'no-store') {
  response.writeHead(status, {
    'content-type': type.startsWith('image/') || type.startsWith('font/') ? type : type + '; charset=utf-8',
    'cache-control': cacheControl,
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; img-src 'self' https://coin-images.coingecko.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  });
  response.end(body);
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/api/tombstones' && request.method === 'POST') {
      const mint = await submissionMint(request);
      return send(response, 201, 'application/json', JSON.stringify(await tombstones.add(mint, lookup)));
    }
    if (url.pathname === '/api/flowers' && ['GET', 'POST'].includes(request.method)) {
      if (request.headers['sec-fetch-site'] === 'cross-site') {
        throw new DataError(403, 'Open the graveyard to leave a flower.');
      }
      if (request.method === 'POST' && !allowRoseAttempt(request.socket.remoteAddress)) {
        throw new DataError(429, 'Too many roses in a short time. Try again in a minute.');
      }
      const mint = url.searchParams.get('mint');
      if (!validAddress(mint) || !(archive.some(token => token.mint === mint) ||
          (await tombstones.list()).some(token => token.mint === mint))) {
        throw new DataError(404, 'That tombstone is unavailable.');
      }
      const visitor = request.headers['x-flower-visitor'];
      const result = request.method === 'POST' ? await flowers.leave(mint, visitor) : await flowers.status(mint, visitor);
      return send(response, 200, 'application/json', JSON.stringify(result));
    }
    if (request.method !== 'GET') throw new DataError(405, 'Use GET for this URL.');
    if (url.pathname === '/api/flower-counts') {
      return send(response, 200, 'application/json', JSON.stringify(await flowers.counts()));
    }
    if (url.pathname === '/api/tombstones') {
      return send(response, 200, 'application/json', JSON.stringify(await tombstones.list()));
    }
    if (url.pathname === '/api/tombstone-logo') {
      return await sendTokenLogo(response, url.searchParams.get('mint'));
    }
    if (url.pathname === '/api/archive') {
      const quotes = await archiveQuotes();
      if (url.searchParams.get('include_cached_peaks') !== '1') {
        return send(response, 200, 'application/json', JSON.stringify(quotes));
      }
      const peaks = Object.fromEntries(quotes.flatMap(({ id }) => {
        const peak = aftermathPeaks.get(id)?.peak ?? chartCache.get(id)?.peak;
        return Number.isFinite(peak) && peak > 0 ? [[id, peak]] : [];
      }));
      return send(response, 200, 'application/json', JSON.stringify({ quotes, peaks }));
    }
    if (url.pathname === '/api/aftermath') {
      return send(response, 200, 'application/json', JSON.stringify(await aftermathMarketCaps()));
    }
    if (url.pathname === '/api/resurrection-watch') {
      return send(response, 200, 'application/json', JSON.stringify(await resurrectionQuotes()));
    }
    if (url.pathname === '/api/archive-volume-details') {
      return send(response, 200, 'application/json', JSON.stringify(await archiveVolumeDetails(url.searchParams.get('ids'))));
    }
    if (url.pathname === '/api/archive-peaks') {
      return send(response, 200, 'application/json', JSON.stringify(await archivePeaks(url.searchParams.get('ids'))));
    }
    if (url.pathname === '/api/search') {
      return send(response, 200, 'application/json', JSON.stringify(await search(url.searchParams.get('query'))));
    }
    if (url.pathname === '/api/valuation') {
      return send(response, 200, 'application/json', JSON.stringify(await lookupValuation(url.searchParams.get('id'))));
    }
    if (url.pathname === '/api/onchain-activity') {
      const activity = await lookupOnchain(url.searchParams.get('mint'));
      return send(response, 200, 'application/json', JSON.stringify(activity));
    }
    if (url.pathname === '/api/token') {
      const data = await lookup(url.searchParams.get('mint'));
      return send(response, 200, 'application/json', JSON.stringify({
        ...data, failedTombstoneChecks: failedTombstoneChecks(data)
      }));
    }
    const oldObituaryMint = /^\/obituary\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (oldObituaryMint && validAddress(oldObituaryMint)) {
      response.writeHead(308, { location: '/grave/' + oldObituaryMint + url.search });
      return response.end();
    }
    const obituaryMint = /^\/grave\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    const page = /^\/(graveyard|resurrection|lookup|most-mourned)\/?$/.test(url.pathname) ||
      (obituaryMint && validAddress(obituaryMint));
    const assetPath = page ? '/' : url.pathname;
    const asset = Object.hasOwn(assets, assetPath) && assets[assetPath];
    if (!asset) throw new DataError(404, 'Page not found.');
    return send(response, 200, asset[1], await readFile(new URL('./public/' + asset[0], import.meta.url)));
  } catch (error) {
    const known = error instanceof DataError;
    const status = known ? error.status : 502;
    send(response, status === 401 || status === 403 ? 503 : status, 'application/json',
      JSON.stringify({
        error: known ? error.message : 'Could not reach CoinGecko. Try again shortly.',
        failedChecks: known ? error.failedChecks : undefined
      }));
  }
}).listen(port, host, function () {
  console.log('Crypto Graveyard is listening on ' + host + ':' + this.address().port);
});
