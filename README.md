# Crypto Graveyard

![Crypto Graveyard promotional artwork featuring Solana tombstones and CoinGecko API attribution](public/og-image.jpg)

Crypto Graveyard is a historical archive of fallen Solana tokens. It records what tokens were once worth, how far they fell, and where trading activity is returning. It was built for the Long Tail Solana Hackathon using CoinGecko market and on-chain data.

[Live website](https://crypto-graveyard.up.railway.app/) · [Long Tail Solana Hackathon](https://superteam.fun/earn/hackathon/long-tail)

## Features

| Area | What it does |
| --- | --- |
| Homepage | The Aftermath summarizes the archive. Four Graves of the Day rotate at midnight UTC. |
| The Burial Grounds | Search by name, ticker, or mint. Sort by price or market cap decline, valuation, volume, date, roses, or name. Wander reshuffles the available graves. |
| Graveyard Time Machine | Browse market eras by verified ATH year, with era-level totals, average fall, and the biggest comparable market cap decline. |
| Token obituaries | Direct links at `/grave/<solana-mint>`, Peak vs. Current comparisons, 24h and 7d volume, factual written obituaries, historical charts, and expandable Signs of Life and methodology. Copy the mint or obituary link, share on X, or preview and save the tombstone as a PNG. |
| Resurrection Watch | Compare qualifying comebacks by 7d gain, trading volume, or volume surge. Cards also show 30d change, current market cap, drawdown, and the volume multiplier where available. |
| Find a Grave | Search by Solana name, ticker, or mint. Compare verified mint addresses, preview archived tombstones, and save results in browser storage. |
| Most Mourned | Rank tokens by persisted roses, with shared ranks for ties. Visitors can leave a rose or preview a tombstone from the leaderboard. |
| Request a Burial | Review a Solana mint against the archive’s eligibility rules. The server checks the mint, history, volume, drawdown, and duplicates before saving a qualifying tombstone. |

## Run locally

Requires [Node.js 22 or newer](https://nodejs.org/en/download). There are no runtime packages to install.

```sh
cp -n .env.example .env
npm start
```

Open [http://127.0.0.1:3100](http://127.0.0.1:3100). Bundled archive snapshots are available without an API key. For live data, set `COINGECKO_API_KEY` in the private `.env` file to a CoinGecko Pro key with access to the endpoints you need. Restart the server after changing it.

```sh
npm test              # Run the local automated checks
npm run check:api     # Verify your key with a Solana token and history request
```

The API check can also take a public mint with `npm run check:api -- TOKEN_MINT`. When self-hosting, configure the key in the host’s private settings and set `HOST=0.0.0.0` and the host-provided `PORT`. Set `TOMBSTONES_FILE` and `FLOWERS_FILE` to private files on a persistent volume and run one server instance, since writes are coordinated within that process.

## Technology and integrations

- **Stack** · Node.js native HTTP server and test runner, vanilla JavaScript modules, HTML, CSS, and local JSON persistence. The live site is hosted on Railway.
- **CoinGecko API** · [Coins Markets](https://docs.coingecko.com/reference/coins-markets) provides listed prices and ATH readings. [Market Chart](https://docs.coingecko.com/reference/coins-id-market-chart) supplies historical prices, market caps, and volume. [On-chain token data](https://docs.coingecko.com/reference/token-data-contract-address), pool data, and [OHLCV](https://docs.coingecko.com/reference/token-ohlcv-token-address) cover indexed Solana DEX activity. Requests and caching run on the server. The API key stays server-side.
- **Solana** · Records are identified by validated 32-byte Base58 mint addresses. The app uses Solana’s public RPC to read mint and freeze authority statuses, and links to Solana explorer records. Browsing, sharing, and leaving roses require no wallet connection or transaction.

## Data methodology

- **Price highs and eras.** Listed tokens use CoinGecko’s recorded ATH. Daily chart highs and indexed pool highs are labeled separately. Era filters group verified price ATHs by UTC year. All Eras retains records without a verified date.
- **Valuation and archive totals.** Historical peak market cap comes from the available daily series. Peak FDV is estimated with the historical price and matching historical supply where available. Total market cap decline sums comparable peak-to-current declines and is a change in valuation. Average Fall is the arithmetic mean of unrounded drawdowns from verified ATHs. Missing or incomparable readings are excluded.
- **Volume and Resurrection Watch.** Weekly volume uses seven completed UTC days with sufficient observations. A token needs at least a 10% 7d price gain, $100K in 7d trading volume, and a price at least 50% below its ATH, using a quote updated within the last 24 hours. The volume multiplier compares the latest 24h volume with the preceding seven-day daily average. A 2× reading flags a volume spike as an additional indicator.
- **Solana DEX activity.** Signs of Life labels the scope of indexed liquidity, the displayed pool and DEX, and pool-specific buy and sell counts. Global and indexed volume are distinguished. Missing readings stay unavailable. Source timestamps and coverage notes are available in each obituary. Authority status describes the mint configuration and does not establish token safety.
- **New burials and roses.** New submissions require a unique verified mint, at least 90 days of indexed price history, an indexed close at least 80% below the indexed high, and at least $100K in daily volume on three distinct UTC days. Roses are limited to one per grave per browser identity. The server stores a per-grave hash of that identity.

## Screenshots

![The Burial Grounds archive and era selector](screenshots/burial-grounds.jpg)

![A token obituary with peak and current data](screenshots/obituary.jpg)

![Resurrection Watch comeback cards](screenshots/resurrection-watch.jpg)
