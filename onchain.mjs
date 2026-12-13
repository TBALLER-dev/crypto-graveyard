import { DataError, validAddress } from './report.mjs';

const coinGecko = 'https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/';
const solanaRpc = 'https://api.mainnet-beta.solana.com';
const tokenPrograms = new Set([
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
]);

function nonnegative(input) {
  if (typeof input !== 'number' && !(typeof input === 'string' && input.trim())) return null;
  const value = Number(input);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function count(input) {
  const value = nonnegative(input);
  return Number.isSafeInteger(value) ? value : null;
}

function timestamp(input, now) {
  return Number.isFinite(input) && input > 0 && input <= now ? new Date(input).toISOString() : null;
}

function authority(info, field) {
  if (!info || !Object.hasOwn(info, field)) return null;
  if (info[field] === null) return { active: false, address: null };
  return validAddress(info[field]) ? { active: true, address: info[field] } : null;
}

function largestPool(mint, response) {
  const rows = Array.isArray(response?.data) ? response.data : [];
  const dexes = Array.isArray(response?.included) ? response.included : [];
  const relatedMint = 'solana_' + mint;
  const byAddress = new Map();
  for (const row of rows) {
    const attrs = row?.attributes;
    const relationships = row?.relationships;
    const related = [relationships?.base_token?.data?.id, relationships?.quote_token?.data?.id];
    const liquidity = nonnegative(attrs?.reserve_in_usd);
    if (!validAddress(attrs?.address) || liquidity === null || !related.includes(relatedMint)) continue;
    const previous = byAddress.get(attrs.address);
    if (!previous || liquidity > previous.liquidity) byAddress.set(attrs.address, { row, liquidity });
  }
  let largest;
  for (const entry of byAddress.values()) {
    if (!largest || entry.liquidity > largest.liquidity) largest = entry;
  }
  if (!largest) return null;
  const { row, liquidity } = largest;
  const attrs = row.attributes;
  const dexId = row.relationships?.dex?.data?.id;
  const dexName = dexes.find(item => item?.type === 'dex' && item.id === dexId)?.attributes?.name;
  return {
    address: attrs.address,
    name: typeof attrs.name === 'string' && attrs.name.trim() ? attrs.name.trim().slice(0, 100) : 'Indexed pool',
    dex: typeof dexName === 'string' && dexName.trim() ? dexName.trim().slice(0, 100) : null,
    liquidity,
    buys: count(attrs.transactions?.h24?.buys),
    sells: count(attrs.transactions?.h24?.sells),
    coverage: byAddress.size
  };
}

export function onchainReadings(mint, token, details, pools, rpc, now = Date.now()) {
  const attrs = token?.data?.attributes?.address === mint ? token.data.attributes : null;
  const meta = details?.data?.attributes?.address === mint ? details.data.attributes : null;
  const account = rpc?.result?.value;
  const parsed = account?.data?.parsed;
  const info = tokenPrograms.has(account?.owner) && parsed?.type === 'mint' ? parsed.info : null;
  return {
    retrievedAt: new Date(now).toISOString(),
    liquidity: nonnegative(attrs?.total_reserve_in_usd),
    lastTrade: timestamp(nonnegative(attrs?.last_trade_timestamp) * 1000, now),
    holders: count(meta?.holders?.count),
    holdersUpdated: timestamp(Date.parse(meta?.holders?.last_updated), now),
    pool: largestPool(mint, pools),
    mintAuthority: authority(info, 'mintAuthority'),
    freezeAuthority: authority(info, 'freezeAuthority')
  };
}

async function readJson(fetcher, url, options) {
  try {
    const response = await fetcher(url, { ...options, signal: AbortSignal.timeout(6500) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export function createOnchainActivity(key, { fetcher = fetch, now = Date.now } = {}) {
  const cache = new Map();
  const pending = new Map();
  return function lookup(mint) {
    if (!validAddress(mint)) throw new DataError(400, 'Enter a valid Solana token mint.');
    if (pending.has(mint)) return pending.get(mint);
    const cached = cache.get(mint);
    if (cached && cached.expires > now()) return cached.data;
    if (pending.size >= 8) throw new DataError(429, 'On-chain activity is busy. Try again shortly.');

    const path = coinGecko + mint;
    const headers = { 'x-cg-pro-api-key': key };
    const job = Promise.all([
      key ? readJson(fetcher, path + '?include_inactive_source=true', { headers }) : null,
      key ? readJson(fetcher, path + '/info', { headers }) : null,
      key ? readJson(fetcher, path + '/pools?include=dex', { headers }) : null,
      readJson(fetcher, solanaRpc, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo',
          params: [mint, { encoding: 'jsonParsed', commitment: 'finalized' }] })
      })
    ]).then(([token, details, pools, rpc]) => {
      const observed = now();
      const data = onchainReadings(mint, token, details, pools, rpc, observed);
      const hasReadings = data.liquidity !== null || data.holders !== null || data.pool ||
        data.lastTrade || data.mintAuthority || data.freezeAuthority;
      const expires = observed + (hasReadings ? 300_000 : 60_000);
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
      cache.set(mint, { data, expires });
      return data;
    }).finally(() => pending.delete(mint));
    pending.set(mint, job);
    return job;
  };
}
