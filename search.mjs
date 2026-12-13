import { archive } from './public/archive.js';
import { validAddress } from './report.mjs';

function reading(raw) {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function matches(query, included = [], pools = []) {
  const normalized = query.toLowerCase();
  const tokens = new Map();
  for (const token of archive) tokens.set(token.mint, token);
  for (const row of Array.isArray(included) ? included : []) {
    const a = row?.attributes;
    if (row?.type !== 'token' || !validAddress(a?.address) || row.id !== 'solana_' + a.address ||
        typeof a.name !== 'string' || typeof a.symbol !== 'string' || tokens.has(a.address)) continue;
    const logoUrl = typeof a.image_url === 'string' &&
      /^https:\/\/coin-images\.coingecko\.com\/coins\/images\/\d+\//.test(a.image_url) &&
      !/missing|placeholder/i.test(a.image_url) ? a.image_url : null;
    tokens.set(a.address, { mint: a.address, name: a.name.slice(0, 100), symbol: a.symbol.slice(0, 28), logoUrl });
  }

  const snapshots = new Map();
  for (const pool of Array.isArray(pools) ? pools : []) {
    const attributes = pool?.attributes;
    if (pool?.type !== 'pool' || !validAddress(attributes?.address) || pool.id !== 'solana_' + attributes.address) continue;
    for (const side of ['base', 'quote']) {
      const id = pool.relationships?.[side + '_token']?.data?.id;
      const mint = typeof id === 'string' && id.startsWith('solana_') ? id.slice(7) : null;
      if (!tokens.has(mint)) continue;
      const reserve = reading(attributes.reserve_in_usd) ?? -1;
      if (snapshots.has(mint) && snapshots.get(mint).reserve >= reserve) continue;
      snapshots.set(mint, { reserve, price: reading(attributes[side + '_token_price_usd']),
        marketCap: side === 'base' ? reading(attributes.market_cap_usd) || null : null,
        volume: reading(attributes.volume_usd?.h24), poolSnapshot: true });
    }
  }

  return [...tokens.values()].filter(token =>
    token.symbol.toLowerCase().includes(normalized) || token.name.toLowerCase().includes(normalized))
    .sort((a, b) => Number(b.symbol.toLowerCase() === normalized) - Number(a.symbol.toLowerCase() === normalized))
    .slice(0, 12).map(({ mint, name, symbol, logoUrl }) => {
      const { reserve, ...snapshot } = snapshots.get(mint) ?? {};
      return { mint, name, symbol, ...(logoUrl ? { logoUrl } : {}), ...snapshot };
    });
}
