import { getReport, wrappedSol } from './report.mjs';

try {
  const result = await getReport(process.argv[2] ?? wrappedSol, process.env.COINGECKO_API_KEY?.trim());
  console.log('Solana token snapshot: OK (' + result.symbol + ')');
  console.log('Solana daily price history: ' + (result.historyState !== 'unavailable'
    ? 'OK (' + result.series.length + ' usable candles, ' + result.historyState + ')'
    : 'Unavailable. Check your key, plan or token coverage using the CoinGecko OHLCV reference.'));
  if (result.historyState === 'unavailable') process.exitCode = 1;
} catch (error) {
  console.error(error.status ? 'HTTP ' + error.status + ' — ' + error.message : 'CoinGecko connection failed.');
  process.exitCode = 1;
}
