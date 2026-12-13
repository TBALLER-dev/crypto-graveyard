import { additionalTokens } from './archive-roster.js';

export const observedOn = 'December 11, 2026';

export const archive = [
  {
    id: 'samoyedcoin', symbol: 'SAMO', name: 'Samoyedcoin', icon: '♧', tone: 'mint',
    source: 'https://www.coingecko.com/en/coins/samoyedcoin',
    mint: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    peak: .2370, price: .0001842, volume: 14754.77,
    note: 'One of Solana’s early dog coins. CoinGecko listed Orca among the venues still trading it.'
  },
  {
    id: 'step-finance', symbol: 'STEP', name: 'Step Finance', icon: '▥', tone: 'rose',
    source: 'https://www.coingecko.com/en/coins/step-finance',
    mint: 'StepAscQoEioFxxWGnh2sLBDFp9d8rvKz2Yp39iDpyT',
    peak: 10.20, price: .0001040, volume: 101.63,
    note: 'The token behind a Solana portfolio dashboard. CoinGecko reported trading on Raydium in this snapshot.'
  },
  {
    id: 'bonfida', symbol: 'FIDA', name: 'Bonfida', icon: '✦', tone: 'purple',
    source: 'https://www.coingecko.com/en/coins/bonfida-sns',
    mint: 'EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp',
    peak: 18.77, price: .01119, volume: 1549263.01,
    note: 'The legacy token associated with Solana Name Service. The reported volume includes centralized exchanges.'
  },
  {
    id: 'solend', symbol: 'SLND', name: 'Solend', icon: '☾', tone: 'gold',
    source: 'https://www.coingecko.com/en/coins/solend',
    mint: 'SLNDpmoWTVADgEdndyvWzroNL7zSi1dF9PC3xHGtPwp',
    peak: 16.65, price: .1552, volume: 7.60,
    note: 'The legacy token of a Solana lending protocol. CoinGecko still showed a small amount of activity on Raydium.'
  },
  {
    id: 'serum', symbol: 'SRM', name: 'Serum', icon: '◈', tone: 'mint',
    source: 'https://www.coingecko.com/en/coins/serum',
    mint: 'SRMuApVNdxXokk5GT7XD5cUUgXMBCoAz2LHeuAoKWRt',
    peak: 13.78, price: .00295575, volume: 4419.68,
    note: 'The token of Serum, an early Solana order-book exchange.'
  },
  {
    id: 'mango-markets', symbol: 'MNGO', name: 'Mango', icon: '◐', tone: 'gold',
    source: 'https://www.coingecko.com/en/coins/mango',
    mint: 'MangoCzJ36AjZyKwVj3VnYU4GTonjfVEnJmvvWaxLac',
    peak: .498845, price: .02902125, volume: 182.34,
    note: 'The governance token of Mango Markets, a Solana lending and trading protocol.'
  },
  {
    id: 'raydium', symbol: 'RAY', name: 'Raydium', icon: '✧', tone: 'purple',
    source: 'https://www.coingecko.com/en/coins/raydium',
    mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    peak: 16.83, price: 1.14, volume: 11433876,
    note: 'The token of Raydium, a Solana decentralized exchange and automated market maker.'
  },
  {
    id: 'orca', symbol: 'ORCA', name: 'Orca', icon: '≈', tone: 'mint',
    source: 'https://www.coingecko.com/en/coins/orca',
    mint: 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE',
    peak: 20.33, price: .994839, volume: 6284964,
    note: 'The token of Orca, a Solana decentralized exchange built around liquidity pools.'
  },
  {
    id: 'cope', symbol: 'COPE', name: 'Cope', icon: '✦', tone: 'rose',
    source: 'https://www.coingecko.com/en/coins/cope',
    mint: '8HGyAAB1yoM1ttS7pXjHMa3dukTFGQggnFFH3hJZgzQh',
    peak: 8.54, price: .00176285, volume: 187.81,
    note: 'An early Solana community token associated with trader performance rankings.'
  },
  ...additionalTokens.map((token, index) => ({
    ...token,
    tone: ['mint', 'rose', 'purple', 'gold'][index % 4],
    icon: ['✦', '◈', '☾', '✧'][index % 4]
  }))
];

export function compactTinyPrice(decimalPrice) {
  const match = /^\$0\.(0{5,})([1-9]\d*)$/.exec(decimalPrice);
  if (!match) return decimalPrice;
  const zeros = String(match[1].length).replace(/\d/g, digit => '₀₁₂₃₄₅₆₇₈₉'[Number(digit)]);
  return '$0.0' + zeros + match[2];
}

export function listedPeak(token, { ath, ath_date: date }, fallbackDate) {
  if (token.athIssue) return { peak: null, peakDate: null };
  return {
    peak: ath,
    peakDate: typeof date === 'string' && Number.isFinite(Date.parse(date))
      ? date : token.peak === ath ? fallbackDate ?? null : null
  };
}

export function withDailyChartHigh(token) {
  if (!token.dailyHigh) return token;
  return { ...token, peak: token.dailyHigh.price, peakDate: token.dailyHigh.date };
}

export function belowPeak({ peak, price, limitedHistory }) {
  if (limitedHistory || !(peak > 0) || !Number.isFinite(price)) return 'Unavailable';
  const decline = ((peak - price) / peak) * 100;
  if (decline < 0) return '0.00%';
  return decline > 99.99 && decline < 100 ? '>99.99%' : decline.toFixed(2) + '%';
}

export function verifiedAthYear(token, quote, fallbackDate) {
  if (token.indexed || token.dailyHigh || token.limitedHistory || token.athIssue) return null;
  const peak = quote ? quote.peak : token.peak;
  const date = quote ? quote.peakDate : token.peakDate ?? fallbackDate;
  if (!Number.isFinite(peak) || peak <= 0 || typeof date !== 'string' || !Number.isFinite(Date.parse(date))) return null;
  return new Date(date).getUTCFullYear();
}

export function archiveSortValue(order, token, peakCap, weeklyVolume) {
  const positive = value => Number.isFinite(value) && value > 0;
  if (order === 'drop') {
    const { peak, price } = withDailyChartHigh(token);
    return !token.limitedHistory && (!token.athIssue || token.dailyHigh) && positive(peak) && Number.isFinite(price) && price >= 0
      ? Math.max(0, (peak - price) / peak * 100) : null;
  }
  if (order === 'peak-old' || order === 'peak-new') {
    const { peak, peakDate } = withDailyChartHigh(token);
    const date = Date.parse(peakDate);
    return !token.limitedHistory && (!token.athIssue || token.dailyHigh) && positive(peak) && Number.isFinite(date) ? date : null;
  }
  if (order === 'market-cap' || order === 'market-cap-low') return positive(token.marketCap) ? token.marketCap : null;
  if (order === 'peak-cap') return !token.indexed && positive(peakCap) ? peakCap : null;
  if (order === 'cap-decline') {
    return !token.indexed && positive(peakCap) && positive(token.marketCap) ? peakCap - token.marketCap : null;
  }
  return Number.isFinite(weeklyVolume) && weeklyVolume >= 0 ? weeklyVolume : null;
}

export function compareArchiveReadings(first, second, direction) {
  if (first === null || second === null) return Number(first === null) - Number(second === null);
  return direction * (first - second);
}

export function marketCapDeclineStats(quotes, getPeak) {
  let total = 0;
  let count = 0;
  let biggest = null;
  for (const { id, marketCap } of quotes) {
    const peak = getPeak(id);
    if (!Number.isFinite(peak) || peak <= 0 || !Number.isFinite(marketCap) || marketCap <= 0) continue;
    const decline = peak - marketCap;
    total += decline;
    count++;
    if (decline > (biggest?.decline ?? 0)) biggest = { id, decline };
  }
  return { total: count ? total : null, count, biggest };
}

export function averageFall(tokens, marketQuotes) {
  let total = 0;
  let count = 0;
  for (const token of tokens) {
    if (token.indexed || token.limitedHistory || token.athIssue) continue;
    const { peak, price } = marketQuotes.get(token.id) ?? token;
    if (!Number.isFinite(peak) || peak <= 0 || !Number.isFinite(price) || price < 0 || price > peak) continue;
    total += (price - peak) / peak * 100;
    count++;
  }
  return { average: count ? total / count : null, count };
}

export function mostMourned(tokens, roseCounts) {
  const ordered = tokens
    .map(token => ({ token, roses: roseCounts.get(token.mint) ?? 0 }))
    .filter(entry => Number.isSafeInteger(entry.roses) && entry.roses > 0)
    .sort((a, b) => b.roses - a.roses || a.token.name.localeCompare(b.token.name) ||
      a.token.mint.localeCompare(b.token.mint));
  let rank = 0;
  return ordered.map((entry, index) => {
    if (entry.roses !== ordered[index - 1]?.roses) rank = index + 1;
    return { ...entry, rank };
  });
}

export function activityLabel(volume) {
  if (volume === null) return 'Activity unknown';
  if (volume === 0) return 'No reported 24h volume';
  return volume < 1000 ? 'Thin activity' : 'Trading reported';
}

export function shuffled(tokens, random = Math.random) {
  const pool = tokens.slice();
  for (let index = pool.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [pool[index], pool[swap]] = [pool[swap], pool[index]];
  }
  return pool;
}

export const dayMs = 86_400_000;

export function gravesOfTheDay(tokens, now = Date.now()) {
  const eligible = tokens.filter(token => !token.limitedHistory && !token.athIssue)
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  let seed = 422;
  const rotation = shuffled(eligible, () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 0x100000000;
  });
  if (!rotation.length) return [];
  const start = Math.floor(now / dayMs) * 4 % rotation.length;
  return rotation.concat(rotation).slice(start, start + Math.min(4, rotation.length));
}

export const resurrectionRules = Object.freeze({ gain7d: 10, minVolume: 100_000, minDrawdown: 50 });

export function resurrectionVolumeMultiplier({ volume, previousVolumeAverage }) {
  if (!Number.isFinite(volume) || volume < 0 || !Number.isFinite(previousVolumeAverage) || previousVolumeAverage <= 0) {
    return null;
  }
  const multiplier = volume / previousVolumeAverage;
  return Number.isFinite(multiplier) ? multiplier : null;
}

export function resurrectionReading(quote, now = Date.now()) {
  if (!quote) return null;
  const { peak, price, change7d, volume7d, updated } = quote;
  const age = now - Date.parse(updated);
  if (!Number.isFinite(age) || age < 0 || age > 86_400_000 ||
      !Number.isFinite(peak) || peak <= 0 || !Number.isFinite(price) || price <= 0 || price > peak ||
      !Number.isFinite(change7d)) return null;
  const drawdown = (1 - price / peak) * 100;
  const priceQualifies = change7d >= resurrectionRules.gain7d &&
    price <= peak * (1 - resurrectionRules.minDrawdown / 100);
  return { drawdown, priceQualifies, qualifies: priceQualifies &&
    Number.isFinite(volume7d) && volume7d >= resurrectionRules.minVolume };

}
