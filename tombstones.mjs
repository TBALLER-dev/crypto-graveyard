import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { failedTombstoneChecks } from './eligibility.mjs';
import { DataError, validAddress } from './report.mjs';

export function createTombstoneStore(file, archive) {
  let writes = Promise.resolve();

  async function list() {
    try {
      const entries = JSON.parse(await readFile(file, 'utf8'));
      if (!Array.isArray(entries)) throw new Error('Expected a list of tombstones');
      return entries;
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw new DataError(500, 'The tombstone archive could not be read.');
    }
  }

  async function add(mint, lookup) {
    if (!validAddress(mint)) throw new DataError(400, 'Enter a valid Solana token mint.');
    if (archive.some(token => token.mint === mint)) throw new DataError(409, 'That mint is already in the graveyard.');
    if ((await list()).some(token => token.mint === mint)) throw new DataError(409, 'That mint is already in the graveyard.');
    const data = await lookup(mint);
    if (data.mint !== mint) throw new DataError(502, 'CoinGecko returned a different Solana mint.');
    const failedChecks = failedTombstoneChecks(data);
    if (failedChecks.length) {
      const error = new DataError(422, 'This token does not qualify for a new tombstone.');
      error.failedChecks = failedChecks;
      throw error;
    }
    const entry = {
      id: 'community-' + mint, mint, name: data.name, symbol: data.symbol,
      icon: '✦', tone: 'purple', indexed: true, community: true,
      source: 'https://www.geckoterminal.com/solana/tokens/' + mint,
      updated: data.asOf, peak: data.peak?.high ?? null,
      peakDate: Number.isFinite(data.peak?.date) ? new Date(data.peak.date * 1000).toISOString() : null,
      price: data.price, volume: data.volume,
      marketCap: data.marketCap, fdv: data.fdv, totalSupply: data.totalSupply, coinId: data.coinId, logoUrl: data.logoUrl
    };

    const job = writes.then(async () => {
      const existing = await list();
      if (existing.some(token => token.mint === mint)) throw new DataError(409, 'That mint is already in the graveyard.');
      const temporary = file + '.tmp';
      try {
        await writeFile(temporary, JSON.stringify([...existing, entry], null, 2) + '\n', { mode: 0o600 });
        await rename(temporary, file);
      } catch {
        await unlink(temporary).catch(() => {});
        throw new DataError(500, 'The tombstone could not be saved. Try again shortly.');
      }
      return entry;
    });
    writes = job.catch(() => {});
    return job;
  }

  return { list, add };
}
