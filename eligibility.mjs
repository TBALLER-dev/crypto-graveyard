const daySeconds = 86_400;
const minimumDays = 90;
const minimumDailyVolume = 100_000;
const requiredVolumeDays = 3;

export function failedTombstoneChecks(data) {
  const failures = [];
  if (!Number.isFinite(data.price) || data.price <= 0) {
    failures.push('CoinGecko did not return a usable current Solana price.');
  }

  const series = data.series ?? [];
  const first = series[0];
  const latest = series.at(-1);
  const span = first && latest ? Math.floor((latest.date - first.date) / daySeconds) : 0;
  if (span < minimumDays) {
    failures.push('Needs at least 90 days between the first and latest indexed price candles. CoinGecko returned a span of ' + span + ' days.');
  }

  const high = data.peak?.high;
  const close = latest?.close;
  if (!(high > 0) || !(close > 0)) {
    failures.push('Could not verify an indexed price decline of at least 80%.');
  } else if (close > high * 0.2) {
    const drop = (100 * (1 - close / high)).toFixed(2);
    failures.push('Needs a price at least 80% below the indexed high. The latest indexed close is ' + drop + '% below it.');
  }

  const volumeDays = new Set(series.filter(row => row.volumeUsd >= minimumDailyVolume)
    .map(row => Math.floor(row.date / daySeconds))).size;
  if (volumeDays < requiredVolumeDays) {
    failures.push('Needs at least $100,000 in indexed daily trading volume on three separate UTC days. CoinGecko returned ' +
      volumeDays + (volumeDays === 1 ? ' qualifying day.' : ' qualifying days.'));
  }
  return failures;
}
