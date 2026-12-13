const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function validAddress(address) {
  if (typeof address !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
  let value = 0n;
  for (const char of address) value = value * 58n + BigInt(alphabet.indexOf(char));
  const bytes = value === 0n ? 0 : Math.ceil(value.toString(16).length / 2);
  return bytes + address.match(/^1*/)[0].length === 32;
}

const base = 'https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/';
const day = 86400;
export const wrappedSol = 'So11111111111111111111111111111111111111112';

export class DataError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function number(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function report(token, history, mint, now = Date.now(), historyState = "partial") {
  const a = token?.data?.attributes;
  if (!a || a.address !== mint) throw new DataError(502, 'CoinGecko returned a different token or an unexpected response.');
  const raw = history?.data?.attributes?.ohlcv_list;
  const today = Math.floor(now / (day * 1000)) * day;
  const candles = new Map();
  for (const row of Array.isArray(raw) ? raw : []) {
    if (!Array.isArray(row)) continue;
    const [date, , high, , close, volumeUsd = null] = row.map(number);
    if (date === null || date <= 0 || date > today || !high || !close || close > high) continue;
    candles.set(date, { date, high, close, volumeUsd });
  }
  const series = [...candles.values()].sort((a, b) => a.date - b.date);
  const peak = series.reduce((best, next) => !best || next.high > best.high ? next : best, null);
  const mark = series.at(-1) ?? null;
  const volume = number(a.volume_usd?.h24);
  const lastTrade = number(a.last_trade_timestamp);
  // Use the same candle source for both sides of the peak comparison.
  return {
    mint, name: typeof a.name === 'string' ? a.name.slice(0, 80) : 'Unnamed token',
    symbol: typeof a.symbol === 'string' ? a.symbol.slice(0, 24) : 'Unknown',
    logoUrl: typeof a.image_url === 'string' &&
      /^https:\/\/coin-images\.coingecko\.com\/coins\/images\/\d+\//.test(a.image_url) &&
      !/missing|placeholder/i.test(a.image_url) ? a.image_url : null,
    coinId: typeof a.coingecko_coin_id === 'string' ? a.coingecko_coin_id : null,
    marketCap: number(a.market_cap_usd) || null, fdv: number(a.fdv_usd) || null,
    totalSupply: number(a.normalized_total_supply) || null,
    price: number(a.price_usd), liquidity: number(a.total_reserve_in_usd), volume,
    lastTrade: lastTrade && lastTrade * 1000 <= now ? lastTrade : null,
    asOf: new Date(now).toISOString(), peak, mark, series,
    drop: peak && mark ? ((peak.high - mark.close) / peak.high) * 100 : null,
    historyState: Array.isArray(raw) && series.length ? historyState : 'unavailable'
  };
}

export async function getReport(mint, key, fetcher = fetch) {
  if (!validAddress(mint)) throw new DataError(400, 'Enter a valid public Solana token mint address.');
  if (!key) throw new DataError(503, 'Live lookups need a CoinGecko Pro key. See the README to set it up.');
  async function get(suffix) {
    const response = await fetcher(base + mint + suffix, {
      headers: { 'x-cg-pro-api-key': key },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) {
      const messages = {
        401: 'CoinGecko rejected the server key. Check your Pro API key.',
        403: 'CoinGecko denied access to this endpoint for your plan.',
        404: 'No indexed Solana token was found for this mint.',
        429: 'CoinGecko is rate limiting requests. Try again shortly.'
      };
      throw new DataError(response.status, messages[response.status] ?? 'CoinGecko is temporarily unavailable.');
    }
    return response.json();
  }
  async function history() {
    const rows = [];
    const deadline = Date.now() + 16_000;
    let before;
    for (let page = 0; page < 20 && Date.now() < deadline; page++) {
      const query = new URLSearchParams({ limit: '180', currency: 'usd', include_inactive_source: 'true' });
      if (before !== undefined) query.set('before_timestamp', before);
      let list;
      try {
        const answer = await get('/ohlcv/day?' + query);
        list = answer?.data?.attributes?.ohlcv_list;
      } catch {
        break;
      }
      if (!Array.isArray(list)) break;
      if (!list.length) return { rows, state: 'exhausted' };
      const dates = list.map(row => number(row?.[0])).filter(date => date !== null && date > 0);
      if (!dates.length) break;
      const oldest = Math.min(...dates);
      if (before !== undefined && oldest > before) break;
      rows.push(...list);
      before = oldest - 1;
    }
    return { rows, state: 'partial' };
  }
  const token = await get('?include_inactive_source=true');
  if (token?.data === null || (Array.isArray(token?.data) && !token.data.length)) {
    throw new DataError(404, 'No indexed Solana token was found for this mint.');
  }
  if (token?.data?.attributes?.address !== mint) {
    throw new DataError(502, 'CoinGecko returned a different token or an unexpected response.');
  }
  const { rows, state } = await history();
  return report(token, { data: { attributes: { ohlcv_list: rows } } }, mint, Date.now(), state);
}
