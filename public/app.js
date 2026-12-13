import { peakDates } from './peak-dates.js';
import { tokenLogos } from './token-logos.js';
import { createObituaryChart, obituaryMarketCap, obituaryNarrative } from './obituary.js';
import { archive, observedOn, belowPeak, withDailyChartHigh, archiveSortValue, compareArchiveReadings, verifiedAthYear, marketCapDeclineStats, averageFall, mostMourned, compactTinyPrice, activityLabel, gravesOfTheDay, dayMs, shuffled, resurrectionReading, resurrectionRules, resurrectionVolumeMultiplier } from './archive.js';

const el = id => document.getElementById(id);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const wholeUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const tradingVolume = value => value == null ? 'Unavailable' : value > 0 && value < 1 ? '<$1' : wholeUsd.format(value);
const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2
});
const valuation = value => value == null ? 'Unavailable' : compactUsd.format(value);
function fdvAtPrice(price, supply) {
  const estimate = price * supply;
  return Number.isFinite(estimate) && estimate > 0 ? valuation(estimate) : 'Unavailable';
}
const money = value => value === null ? 'Unavailable' : value > 0 && value < .01
  ? '$' + value.toPrecision(3) : usd.format(value);
const date = epoch => new Date(epoch * 1000).toISOString().slice(0, 10);
const peakDateFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'
});
const storageKey = 'crypto-graveyard-cases-v1';
let saved = [];
try { saved = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch {}
if (!Array.isArray(saved)) saved = [];
let active;
const community = new Map();
let busy = false;
let lookupResultsVersion = 0;

function metrics(data) {
  return [
    ['Below indexed peak', data.drop === null || data.series.length < 2 ? 'Unavailable' : data.drop.toFixed(1) + '%'],
    ['Indexed peak price', money(data.peak?.high ?? null)],
    ['Latest quoted token price', money(data.price)],
    ['Current market cap', valuation(data.marketCap)],
    ['Current FDV', valuation(data.fdv)],
    ['Token reserves across pools', money(data.liquidity)],
    ['24h trading volume', tradingVolume(data.volume)]
  ];
}

function drawChart(ctx, data, x, y, width, height) {
  const series = data.series;
  if (!series.length) return;
  const first = series[0].date;
  const timeSpan = series.at(-1).date - first || 1;
  const highs = data.peak.high;
  ctx.strokeStyle = '#4a5546';
  ctx.lineWidth = 1;
  for (let step = 0; step <= 4; step++) {
    const lineY = y + height * step / 4;
    ctx.beginPath(); ctx.moveTo(x, lineY); ctx.lineTo(x + width, lineY); ctx.stroke();
  }
  ctx.strokeStyle = '#d2f48a';
  ctx.fillStyle = '#d2f48a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const [index, point] of series.entries()) {
    const pointX = x + width * (point.date - first) / timeSpan;
    const pointY = y + height * (1 - point.close / highs);
    if (index === 0) ctx.moveTo(pointX, pointY);
    else ctx.lineTo(pointX, pointY);
  }
  ctx.stroke();
  if (series.length === 1) ctx.fillRect(x - 2, y + height * (1 - series[0].close / highs) - 2, 5, 5);
}

function coverage(data) {
  if (!data.mark) return 'CoinGecko did not return usable historical prices for this token. The current snapshot can still be available.';
  if (data.series.length === 1) return 'CoinGecko returned one daily candle (' + date(data.mark.date) + ' UTC). There is insufficient price history to measure a historical decline.';
  const dates = date(data.series[0].date) + ' to ' + date(data.mark.date) + ' UTC';
  const scope = data.historyState === 'partial'
    ? 'Retrieval ended early. Older highs may be missing.'
    : 'This is the history returned for the pool indexed by CoinGecko. Earlier pools may be missing.';
  return dates + ' · ' + data.series.length + ' daily candles. The comparison uses the latest returned close and the highest daily high (' +
    date(data.peak.date) + ' UTC). The latest close and the quoted price can be stale on inactive tokens. ' + scope;
}

function show(data) {
  active = data;
  el('case').hidden = false;
  el('scope').textContent = data.mint ? 'SOLANA CASE FILE' : 'FICTIONAL CASE · SAMPLE DATA';
  el('title').textContent = data.name + ' (' + data.symbol + ')';
  el('identity').textContent = data.mint || 'Illustrative token';
  el('save').hidden = !data.mint;
  el('lookup-permalink').hidden = !data.mint;
  if (data.mint) el('lookup-permalink').href = obituaryPath(data.mint);
  el('tombstone-status').textContent = '';
  updateTombstoneButton();
  el('metrics').replaceChildren(...metrics(data).map(([label, value]) => {
    const box = document.createElement('div');
    const name = document.createElement('span');
    const metric = document.createElement('strong');
    box.className = 'metric';
    name.textContent = label;
    metric.textContent = value;
    box.append(name, metric);
    return box;
  }));
  el('coverage').textContent = coverage(data);
  el('lookup-source').hidden = !data.mint;
  el('activity').textContent = (data.lastTrade ? 'Last indexed trade: ' + new Date(data.lastTrade * 1000).toISOString().replace('T',' ').slice(0,16) + ' UTC.' : 'Last trade time unavailable.') +
    ' Snapshot retrieved ' + data.asOf.slice(0, 10) + ' UTC.';
  const canvas = el('chart');
  canvas.hidden = !data.series.length;
  const context = canvas.getContext('2d');
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    drawChart(context, data, 5, 4, 990, 241);
  }
  loadValuation(el('token-valuation'), data.coinId);
  el('title').focus();
}

async function lookup(mint) {
  if (busy) return;
  busy = true;
  el('case').hidden = true;
  el('submit').disabled = true;
  lookupStatus('loading', 'Opening the token’s indexed price history…');
  try {
    const data = await tokenReportData(mint);
    lookupStatus('', '');
    show(data);
  } catch (error) {
    lookupStatus('error', error instanceof TypeError ? 'Could not reach Crypto Graveyard. Try searching again.' : error.message);
  } finally {
    busy = false;
    el('submit').disabled = false;
  }
}

el('lookup').addEventListener('submit', event => {
  event.preventDefault();
  searchTokens(el('mint').value.trim());
});
for (const example of document.querySelectorAll('[data-example]')) {
  example.addEventListener('click', () => {
    el('mint').value = example.dataset.example;
    searchTokens(example.dataset.example);
  });
}

function saveGrave({ mint, symbol, name }) {
  if (!mint) return;
  storeSavedGraves([{ mint, symbol, name }, ...saved.filter(item => item.mint !== mint)].slice(0, 24), '$' + symbol + ' saved in this browser.');
}

function storeSavedGraves(next, message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    saved = next;
    el('saved-status').textContent = message;
    showShelf();
  } catch {
    el('saved-status').textContent = 'This browser could not update Saved Graves.';
  }
}

function showShelf() {
  el('saved-empty').hidden = saved.length > 0;
  const savedMints = new Set(saved.map(item => item.mint));
  for (const button of el('search-results').querySelectorAll('[data-save-mint]')) {
    button.textContent = savedMints.has(button.dataset.saveMint) ? 'Saved' : 'Save Grave';
  }
  el('saved').replaceChildren(...saved.map(item => {
    const row = document.createElement('div');
    row.className = 'saved-grave';
    const token = document.createElement('button');
    token.type = 'button';
    token.className = 'quiet';
    token.textContent = '$' + item.symbol + ' · ' + (item.name || item.mint.slice(0, 8));
    token.title = item.mint;
    token.addEventListener('click', () => {
      el('mint').value = item.mint;
      searchTokens(item.mint);
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'quiet';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Remove $' + item.symbol + ' from Saved Graves');
    remove.addEventListener('click', () => storeSavedGraves(saved.filter(entry => entry.mint !== item.mint), 'Removed $' + item.symbol + ' from Saved Graves.'));
    row.append(token, remove);
    return row;
  }));
}
el('save').addEventListener('click', () => { if (active) saveGrave(active); });
showShelf();

el('export').addEventListener('click', () => {
  const data = active;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#171918';
  ctx.fillRect(0, 0, 1080, 1080);
  function line(text, y, font, color = '#f0efe3') {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(text, 70, y, 940);
  }
  line('✦  CRYPTO GRAVEYARD', 95, '800 38px system-ui', '#d2f48a');
  line(data.mint ? data.mint : 'FICTIONAL CASE · SAMPLE DATA', 151, '600 27px system-ui');
  line(data.name + ' · ' + data.symbol, 248, '68px Georgia');
  const list = metrics(data).filter(([label]) => !['Current market cap', 'Current FDV'].includes(label));
  list.forEach(([label, value], index) => {
    line(label + '   ' + value, 328 + index * 56, '800 36px system-ui', index === 0 ? '#d2f48a' : '#f0efe3');
  });
  drawChart(ctx, data, 70, 599, 940, 244);
  const range = data.mark ? date(data.series[0].date) + ' to ' + date(data.mark.date) + ' UTC' : 'Price history unavailable';
  line(range + (data.historyState === 'partial' ? ' · partial retrieval' : ''), 907, '700 29px system-ui');
  line('Peak comparison uses latest indexed daily close · Pool coverage varies', 957, '27px system-ui');
  line(data.mint ? 'Data by CoinGecko · Snapshot ' + data.asOf.slice(0, 10) + ' UTC' : 'Sample illustration · Live data by CoinGecko', 1013, '700 28px system-ui', '#d2f48a');
  savePng(canvas, 'crypto-graveyard-' + (data.mint?.slice(0, 8) || 'sample') + '.png').catch(() => {
    el('status').textContent = 'Could not download the image. Try again.';
  });
});

const updateDate = token => new Date(token.updated).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const smallPrice = new Intl.NumberFormat('en-US', {
  useGrouping: false, minimumSignificantDigits: 4, maximumSignificantDigits: 4
});
function marketPrice(value) {
  if (!Number.isFinite(value)) return 'Unavailable';
  if (value > 0 && value < 1) {
    return '$' + (value < 1e-10 ? value.toPrecision(4) : smallPrice.format(value));
  }
  return money(value);
}
const fullDecimalPrice = new Intl.NumberFormat('en-US', {
  useGrouping: false, maximumSignificantDigits: 21
});

function exactMarketPrice(value) {
  return value > 0 && value < 1 ? '$' + fullDecimalPrice.format(value) : marketPrice(value);
}

function pricedStoneReading(value) {
  const display = value > 0 && value < 1 ? '$' + smallPrice.format(value) : marketPrice(value);
  return ['Price', compactTinyPrice(display), exactMarketPrice(value)];
}

function obituaryPath(mint) {
  return '/grave/' + encodeURIComponent(mint);
}

function fillObituaryLogo(token) {
  const seal = el('archive-seal');
  const fallback = seal.firstElementChild;
  const previous = seal.lastElementChild;
  const logo = previous.cloneNode();
  previous.replaceWith(logo);
  const source = token.logoUrl ?? tokenLogos[token.mint];
  fallback.textContent = token.icon ?? '✦';
  fallback.hidden = false;
  logo.hidden = true;
  logo.removeAttribute('src');
  if (!source) return;
  logo.addEventListener('load', () => {
    fallback.hidden = true;
    logo.hidden = false;
  }, { once: true });
  logo.referrerPolicy = 'no-referrer';
  logo.src = source;
}

const narrativePrice = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumSignificantDigits: 3
});

function renderObituaryFinancials(token, peakCap, volume7d) {
  const peakPrice = token.limitedHistory ? null : token.peak;
  const rows = [
    ['Price', token.dailyHigh ? 'Highest daily observation' : token.indexed ? 'Indexed pool high' : 'Verified ATH', exactMarketPrice(peakPrice), exactMarketPrice(token.price)],
    ['Market Cap', 'Historical daily peak', valuation(peakCap), valuation(token.marketCap)],
    ['FDV', token.dailyHigh ? 'Est. at the daily chart high' : 'Est. at the price high', fdvAtPrice(peakPrice, token.totalSupply), valuation(token.fdv)]
  ];
  el('archive-comparison').replaceChildren(...rows.map(([label, detail, peak, current]) => {
    const row = document.createElement('tr');
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = label;
    const caption = document.createElement('small');
    caption.textContent = detail;
    heading.append(caption);
    row.append(heading);
    for (const value of [peak, current]) {
      const cell = document.createElement('td');
      cell.textContent = stoneValue(value);
      row.append(cell);
    }
    return row;
  }));
  const comparison = obituaryMarketCap(token, peakCap);
  const abovePeak = comparison?.difference < 0;
  el('archive-cap-amount-label').textContent = abovePeak ? 'Market Cap Above Peak' : 'Market Cap Lost';
  el('archive-cap-percent-label').textContent = abovePeak ? 'Above Peak' : 'Decline from Peak';
  el('archive-cap-change').textContent = comparison ? valuation(Math.abs(comparison.difference)) : 'Unavailable';
  el('archive-cap-percent').textContent = comparison ? Math.abs(comparison.percent).toFixed(2) + '%' : 'Unavailable';
  el('archive-cap-detail').textContent = comparison ? 'Historical daily peak vs. current market cap'
    : token.indexed ? 'A comparable historical market cap is unavailable for this pool snapshot.'
      : 'Historical and current market cap are required.';
  renderObituaryVolume(el('archive-volume-24h'), token.volume, '24h');
  renderObituaryVolume(el('archive-volume-7d'), volume7d, '7d');
  const narrative = obituaryNarrative(token, {
    peakCap, volume7d, price: value => narrativePrice.format(value), usd: valuation,
    volume: value => value >= 1000 ? valuation(value) : tradingVolume(value)
  });
  el('archive-memory').replaceChildren(...narrative.split('\n').map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  }));
}

const exactVolume = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 20
});

function renderObituaryVolume(field, value, period) {
  if (!Number.isFinite(value) || value < 0) {
    field.textContent = '—';
    return;
  }
  let details = field.querySelector('details');
  if (!details) {
    details = document.createElement('details');
    details.append(document.createElement('summary'), document.createElement('span'));
    field.replaceChildren(details);
  }
  const [summary, full] = details.children;
  const exact = exactVolume.format(value);
  summary.textContent = value >= 1000 ? valuation(value) : tradingVolume(value);
  summary.title = exact;
  summary.setAttribute('aria-label', period + ' trading volume: ' + exact);
  full.textContent = exact;
}

function marketObituaryCharts(data, token) {
  const { indexed } = token;
  const peakTime = Date.parse(token.peakDate);
  const referencePeak = !token.athIssue && !token.limitedHistory && token.peak > 0 && Number.isFinite(peakTime)
    ? [Math.floor(peakTime / dayMs) * dayMs, token.peak] : null;
  const daily = indexed ? 'CoinGecko listed-token data, separate from the pool snapshot.' : 'CoinGecko’s daily market series.';
  return [
    ...(!indexed ? [
      { id: 'price', label: 'Price', axis: 'Price (USD)', points: data.price ?? [], format: exactMarketPrice, note: daily,
        referencePeak, peakLabel: 'Verified ATH' },
      { id: 'volume', label: 'Volume', axis: 'Trading volume (USD)', points: data.volume ?? [], format: tradingVolume,
        note: daily + ' Reported volume samples may include centralized exchanges.' }
    ] : []),
    { id: 'cap', label: 'Market Cap', axis: 'Market cap (USD)',
      points: data.cap, format: valuation, note: daily },
    { id: 'fdv', label: 'Historical FDV (est.)', axis: 'Estimated FDV (USD)',
      points: data.fdv, format: valuation, note: daily + ' Uses reported supply and price on matching UTC dates.' }
  ];
}

function poolObituaryCharts(report) {
  const note = 'Indexed Solana pool data. Coverage can differ from the dated snapshot; incomplete history may omit older readings.';
  return [
    { id: 'pool-price', label: 'Price', axis: 'Closing price (USD)', format: exactMarketPrice,
      points: report.series.map(row => [row.date * 1000, row.close]), note,
      referencePeak: report.peak ? [report.peak.date * 1000, report.peak.high] : null, peakLabel: 'Indexed intraday high' },
    { id: 'pool-volume', label: 'Volume', axis: 'Trading volume (USD)', format: tradingVolume,
      points: report.series.filter(row => Number.isFinite(row.volumeUsd)).map(row => [row.date * 1000, row.volumeUsd]),
      note: note + ' The latest candle can be partial.' }
  ];
}

let obituaryRevision = 0;

async function copyObituaryValue(value, status, confirmation, current) {
  try {
    await navigator.clipboard.writeText(value);
    if (current()) status.textContent = confirmation;
  } catch {
    if (current()) status.textContent = 'Copy manually: ' + value;
  }
}

function setSignsNote(id, text) {
  const note = el(id);
  note.textContent = text;
  note.hidden = !text;
}

function showSignsAuthority(id, authority) {
  const field = el(id);
  field.textContent = 'Unknown';
  field.classList.toggle('signs-authority-active', authority?.active === true);
  if (!authority) return;
  field.textContent = authority.active ? 'Active' : 'Revoked';
  if (!authority.active) return;
  const link = document.createElement('a');
  link.href = 'https://explorer.solana.com/address/' + encodeURIComponent(authority.address);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = authority.address.slice(0, 5) + '…' + authority.address.slice(-4);
  link.title = authority.address;
  field.append(' · ', link);
}

const signsTimestamp = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
});

async function loadSignsOfLife(mint, current) {
  for (const id of ['liquidity', 'holders', 'pool', 'buys', 'sells', 'last-trade']) {
    el('signs-' + id).textContent = '—';
  }
  showSignsAuthority('signs-mint', null);
  showSignsAuthority('signs-freeze', null);
  setSignsNote('signs-holder-date', '');
  setSignsNote('signs-pool-coverage', '');
  const status = el('signs-status');
  status.textContent = 'Retrieving Solana activity…';
  try {
    const response = await fetch('/api/onchain-activity?' + new URLSearchParams({ mint }));
    if (!response.ok) throw new Error();
    const activity = await response.json();
    if (!current()) return;

    const showCount = number => number === null ? '—' : number.toLocaleString('en-US');
    const timestamp = value => {
      const time = Date.parse(value);
      return Number.isFinite(time) ? signsTimestamp.format(time) : '—';
    };
    el('signs-liquidity').textContent = stoneValue(valuation(activity.liquidity));
    el('signs-holders').textContent = showCount(activity.holders);
    if (activity.holders !== null && activity.holdersUpdated) {
      setSignsNote('signs-holder-date', 'Reported ' + timestamp(activity.holdersUpdated));
    }
    el('signs-last-trade').textContent = timestamp(activity.lastTrade);
    showSignsAuthority('signs-mint', activity.mintAuthority);
    showSignsAuthority('signs-freeze', activity.freezeAuthority);

    const pool = activity.pool;
    if (pool) {
      const link = document.createElement('a');
      link.href = 'https://www.geckoterminal.com/solana/pools/' + encodeURIComponent(pool.address);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = pool.name;
      el('signs-pool').replaceChildren(link);
      if (pool.dex) el('signs-pool').append(' · ' + pool.dex);
      setSignsNote('signs-pool-coverage', valuation(pool.liquidity) + ' in reserves · Largest of ' +
        pool.coverage + (pool.coverage === 1 ? ' pool' : ' pools') + ' returned with liquidity data');
      el('signs-buys').textContent = showCount(pool.buys);
      el('signs-sells').textContent = showCount(pool.sells);
    }
    const available = activity.liquidity !== null || activity.holders !== null || pool ||
      activity.lastTrade || activity.mintAuthority || activity.freezeAuthority;
    status.textContent = available ? 'Retrieved ' + timestamp(activity.retrievedAt) + '.'
      : 'No on-chain readings were available for this mint.';
    return true;
  } catch {
    if (current()) status.textContent = 'On-chain readings are temporarily unavailable.';
  }
}

function showObituary(token) {
  token = withDailyChartHigh(token);
  const path = obituaryPath(token.mint);
  const revision = ++obituaryRevision;
  const page = el('archive-case');
  const current = () => revision === obituaryRevision && !page.hidden && location.pathname.replace(/\/$/, '') === path;
  document.title = token.name + ' Obituary — Crypto Graveyard';
  page.dataset.mint = token.mint;
  page.dataset.tone = token.tone;
  el('archive-page-status').hidden = true;
  el('archive-method').open = false;
  for (const details of page.querySelectorAll('.obituary-volume details')) details.open = false;
  const signs = el('signs-of-life');
  signs.open = false;
  let signsRequested = false;
  signs.ontoggle = async () => {
    if (!signs.open || signsRequested || !current()) return;
    signsRequested = true;
    if (!await loadSignsOfLife(token.mint, current)) signsRequested = false;
  };
  fillObituaryLogo(token);
  el('archive-title').textContent = token.name;
  el('archive-ticker').textContent = '$' + token.symbol;
  const peakTime = Date.parse(token.peakDate);
  el('archive-rip').textContent = (token.dailyHigh ? 'Daily chart high' : token.indexed ? 'Indexed high' : 'RIP') + ' · ' +
    (!token.limitedHistory && Number.isFinite(peakTime) ? peakDateFormat.format(peakTime) : '—');
  el('archive-fall').textContent = stoneValue(belowPeak(token));
  el('archive-fall-caption').textContent = token.dailyHigh ? 'Below daily chart high' : token.athIssue ? 'ATH under review' : token.limitedHistory ? 'Insufficient price history'
    : token.indexed ? 'Below indexed high' : 'Below all-time high';
  el('archive-peak-heading').textContent = token.dailyHigh ? 'Peak · Daily chart' : token.indexed ? 'Peak · Pool high' : 'Peak';
  el('archive-current-heading').textContent = token.indexed ? 'Current · Snapshot' : 'Current';
  const archived = !token.lookupReport;
  el('archive-flowers').replaceChildren(...(archived ? [flowerTribute(token)] : []));
  el('archive-show-tombstone').hidden = !archived;
  el('archive-show-tombstone').onclick = () => openObituaryTombstone(token);
  const mintLabel = el('archive-mint');
  mintLabel.textContent = token.mint.slice(0, 6) + '…' + token.mint.slice(-4);
  mintLabel.title = token.mint;
  el('archive-contract-status').textContent = '';
  el('archive-copy-contract').onclick = () =>
    copyObituaryValue(token.mint, el('archive-contract-status'), 'Contract address copied.', current);

  const method = token.athIssue ?? (token.limitedHistory
    ? 'CoinGecko returned one daily candle for this mint. Its historical price decline is unavailable.'
    : token.lookupReport
    ? 'This lookup compares the highest indexed pool price with the latest indexed daily close. The other current metrics are token-level snapshot readings.'
    : token.indexed
    ? 'This dated on-chain snapshot uses the highest price in the Solana pool history CoinGecko returned.'
    : token.note);
  el('archive-note').textContent = [method,
    'Market cap uses circulating supply. Market cap decline compares like-for-like USD market-cap readings.'
  ].filter(Boolean).join(' ');
  el('archive-activity').textContent = token.updated
    ? activityLabel(token.volume) + ' · Market data updated ' + updateDate(token) + '.'
    : activityLabel(token.volume) + ' in the snapshot collected ' + observedOn + '.';

  const url = new URL(path, location.origin).href;
  const intent = new URL('https://twitter.com/intent/tweet');
  intent.search = new URLSearchParams({ text: 'The obituary of ' + token.name + ' ($' + token.symbol + ') · Crypto Graveyard', url });
  el('archive-share-x').href = intent.href;
  const share = el('archive-share');
  share.replaceChildren();
  if (archived) {
    const { stone } = buildTombstone(token, { staticPreview: true });
    stone.hidden = true;
    share.append(stone);
    share.replaceChildren(tombstoneDownloadButton(stone, token));
  }
  el('archive-share-status').textContent = '';
  el('archive-copy').onclick = () =>
    copyObituaryValue(url, el('archive-share-status'), 'Obituary link copied.', current);
  el('archive-source').href = token.source;
  el('archive-source').textContent = token.indexed ? 'GeckoTerminal source' : 'CoinGecko source';
  el('archive-solana').href = 'https://explorer.solana.com/address/' + encodeURIComponent(token.mint);
  el('archive-live').onclick = () => {
    navigatePage('/lookup');
    el('mint').value = token.mint;
    lookup(token.mint);
  };

  obituaryChart.reset();
  el('archive-history-status').textContent = 'Checking available historical chart data…';
  let peakCap = token.indexed ? null : historicalPeaks.get(token.id);
  let weekVolume = weeklyVolumes.get(token.id);
  const updateFinancials = () => renderObituaryFinancials(token, peakCap, weekVolume);
  updateFinancials();
  page.hidden = false;
  el('archive-title').focus({ preventScroll: true });

  if (archived) loadArchiveDetails([token.id]).then(() => {
    if (!current()) return;
    if (!token.indexed) peakCap = historicalPeaks.get(token.id) ?? peakCap;
    weekVolume = weeklyVolumes.get(token.id);
    updateFinancials();
  });

  const coinId = token.coinId ?? (token.indexed ? null : token.id);
  const market = coinId ? valuationData(coinId) : Promise.resolve(null);
  const pool = token.lookupReport ? Promise.resolve(token.lookupReport)
    : token.indexed ? tokenReportData(token.mint) : Promise.resolve(null);
  let marketCharts = [];
  let poolCharts = [];
  const showCharts = () => obituaryChart.show([...poolCharts, ...marketCharts]);
  market.then(data => {
    if (!current() || !data) return;
    marketCharts = marketObituaryCharts(data, token);
    if (!token.indexed && !peakCap && data.cap.length) {
      peakCap = data.cap.reduce((high, [, value]) => Math.max(high, value), 0);
      updateFinancials();
    }
    showCharts();
  }).catch(() => {});
  pool.then(data => {
    if (!current() || !data) return;
    poolCharts = poolObituaryCharts(data);
    showCharts();
  }).catch(() => {});
  Promise.allSettled([market, pool]).then(([listed, indexed]) => {
    if (!current()) return;
    const report = indexed.status === 'fulfilled' ? indexed.value : null;
    const data = listed.status === 'fulfilled' ? listed.value : null;
    const notes = [];
    if (![...marketCharts, ...poolCharts].some(entry => entry.points.length)) {
      notes.push('No historical chart series are available with the current data coverage.');
    }
    if (token.indexed && !report?.series.length) notes.push('Indexed pool history is unavailable.');
    if (report?.historyState === 'partial') notes.push('The indexed history is partial.');
    if (report?.asOf) notes.push('Indexed history retrieved ' + updateDate({ updated: report.asOf }) + '.');
    if (coinId && (!data || data.capStatus !== 200)) notes.push('Listed daily market history is unavailable with the current API access.');
    if (coinId && (!data || data.supplyStatus !== 200)) notes.push('Historical FDV needs access to CoinGecko’s daily total supply.');
    el('archive-history-status').textContent = notes.join(' ');
  });
}

let flowerVisitor;
let roseCountsLoaded = false;
let roseCountRequest;
let roseCountsFailed = false;
const roseCounts = new Map();
const roseBadges = new Map();
const obituaryRoseBadges = new Map();
const compactCount = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function updateRoseBadge(mint) {
  for (const badge of [roseBadges.get(mint), obituaryRoseBadges.get(mint)]) {
    if (badge) renderRoseBadge(mint, badge);
  }
}

function renderRoseBadge(mint, badge) {
  const count = roseCounts.get(mint);
  badge.hidden = count === undefined && !roseCountsLoaded;
  if (badge.hidden) return;
  const total = count ?? 0;
  const label = total.toLocaleString('en-US') + (total === 1 ? ' rose left' : ' roses left');
  badge.textContent = compactCount.format(total);
  badge.parentElement.classList.toggle('stone-flower-compact', badge.textContent.length > 3);
  badge.parentElement.title = 'Leave a rose · ' + label;
  badge.parentElement.setAttribute('aria-label', 'Leave a rose for ' + badge.parentElement.dataset.tokenName + ' · ' + label);
}

function loadRoseCounts() {
  if (roseCountRequest) return roseCountRequest;
  roseCountRequest = (async () => {
    try {
      const response = await fetch('/api/flower-counts');
      if (!response.ok) throw new Error();
      const counts = await response.json();
      for (const [mint, count] of Object.entries(counts)) {
        roseCounts.set(mint, Math.max(count, roseCounts.get(mint) ?? 0));
      }
      roseCountsLoaded = true;
      roseCountsFailed = false;
      if (allPlots && archiveSort === 'mourned') renderStones();
      else for (const mint of new Set([...roseBadges.keys(), ...obituaryRoseBadges.keys()])) updateRoseBadge(mint);
    } catch {
      roseCountsFailed = true;
    } finally {
      roseCountRequest = undefined;
      renderMostMourned();
    }
  })();
  return roseCountRequest;
}

function renderMostMourned() {
  if (currentPage !== '/most-mourned') return;
  const entries = mostMourned([...archive, ...community.values()], roseCounts);
  const list = el('mourned-rankings');
  const status = el('mourned-status');
  el('mourned-headings').hidden = !entries.length;
  status.textContent = entries.length ? '' : roseCountsFailed ? 'Couldn’t load the tributes. Try refreshing this page.'
    : roseCountsLoaded ? 'No roses have been left yet. The graveyard is still waiting for its first tribute.'
      : 'Gathering tributes…';
  const focused = list.contains(document.activeElement) ? document.activeElement : null;
  const restoreMint = focused?.closest('li')?.dataset.mint;

  list.replaceChildren(...entries.map(({ token, roses, rank: position }) => {
    const row = document.createElement('li');
    row.className = 'mourned-row mourned-columns';
    row.dataset.rank = position;
    row.dataset.mint = token.mint;
    const rank = document.createElement('span');
    rank.className = 'mourned-rank';
    rank.textContent = '#' + position;

    const link = document.createElement('a');
    link.className = 'mourned-token';
    link.href = obituaryPath(token.mint);
    link.addEventListener('click', event => {
      if (!plainClick(event)) return;
      event.preventDefault();
      navigatePage(link.pathname + link.hash);
    });
    const seal = document.createElement('span');
    seal.className = 'mourned-seal';
    seal.setAttribute('aria-hidden', 'true');
    const initials = document.createElement('span');
    initials.textContent = token.symbol.slice(0, 2);
    seal.append(initials);
    const logoUrl = token.logoUrl ?? tokenLogos[token.mint];
    if (logoUrl) {
      const logo = new Image(32, 32);
      logo.alt = '';
      logo.loading = 'lazy';
      logo.referrerPolicy = 'no-referrer';
      logo.addEventListener('load', () => {
        initials.hidden = true;
        logo.classList.add('is-loaded');
      }, { once: true });
      logo.addEventListener('error', () => {
        logo.addEventListener('error', () => logo.remove(), { once: true });
        logo.src = '/api/tombstone-logo?mint=' + encodeURIComponent(token.mint);
      }, { once: true });
      seal.append(logo);
      logo.src = logoUrl;
    }
    const identity = document.createElement('span');
    identity.className = 'mourned-identity';
    const ticker = document.createElement('strong');
    ticker.textContent = '$' + token.symbol;
    const name = document.createElement('span');
    name.textContent = token.name;
    identity.append(ticker, name);
    link.append(seal, identity);

    const quoted = { peakDate: peakDates[token.id], ...token, ...marketQuotes.get(token.id) };
    const decline = document.createElement('span');
    decline.className = 'mourned-metric mourned-decline';
    const declineValue = document.createElement('strong');
    declineValue.textContent = stoneValue(belowPeak(quoted));
    declineValue.setAttribute('aria-label', declineValue.textContent + (quoted.indexed ? ' below indexed high' : ' below ATH'));
    decline.append(declineValue);
    if (quoted.indexed) {
      const scope = document.createElement('small');
      scope.textContent = 'Indexed high';
      decline.append(scope);
    }

    const count = document.createElement('span');
    count.className = 'mourned-metric mourned-roses';
    const countValue = document.createElement('strong');
    const roseIcon = document.createElement('span');
    roseIcon.className = 'mourned-rose-icon';
    roseIcon.setAttribute('aria-hidden', 'true');
    roseIcon.textContent = '🌹';
    countValue.append(roseIcon, document.createTextNode(roses.toLocaleString('en-US')));
    countValue.setAttribute('aria-label', roses.toLocaleString('en-US') + (roses === 1 ? ' rose received' : ' roses received'));
    count.append(countValue);

    const actions = document.createElement('div');
    actions.className = 'mourned-actions';
    for (const [label, action] of [
      ['Leave a Rose', () => showRoseConfirmation(quoted)],
      ['Show Tombstone', () => openObituaryTombstone(quoted)]
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet';
      button.textContent = label;
      button.setAttribute('aria-label', label + ' for ' + token.name);
      button.addEventListener('click', action);
      actions.append(button);
    }
    row.append(rank, link, decline, count, actions);
    return row;
  }));
  if (restoreMint) {
    const replacement = [...list.children].find(row => row.dataset.mint === restoreMint);
    const label = focused.getAttribute('aria-label');
    const control = label ? [...(replacement?.querySelectorAll('button') ?? [])].find(button =>
      button.getAttribute('aria-label') === label) : replacement?.querySelector('a');
    control?.focus({ preventScroll: true });
  }
}

function flowerVisitorId() {
  if (flowerVisitor) return flowerVisitor;
  const key = 'crypto-graveyard-flower-visitor';
  try {
    flowerVisitor = localStorage.getItem(key) || crypto.randomUUID();
    localStorage.setItem(key, flowerVisitor);
  } catch {
    flowerVisitor ||= crypto.randomUUID();
  }
  return flowerVisitor;
}

async function requestRose(mint, method) {
  const url = '/api/flowers?' + new URLSearchParams({ mint });
  const response = await fetch(url, { method, headers: { 'x-flower-visitor': flowerVisitorId() } });
  if (response.status === 429) throw new Error('Too many roses in a short time. Try again in a minute.');
  if (!response.ok) throw new Error();
  const result = await response.json();
  roseCounts.set(mint, Math.max(result.count, roseCounts.get(mint) ?? 0));
  updateRoseBadge(mint);
  return result;
}

function showRoseConfirmation(token) {
  const dialog = el('rose-confirmation');
  const confirm = el('rose-confirm');
  const cancel = el('rose-cancel');
  const feedback = el('rose-feedback');

  el('rose-question').textContent = 'Leave a rose for ' + token.name + ' ($' + token.symbol + ')?';
  feedback.textContent = '';
  confirm.hidden = false;
  confirm.disabled = false;
  cancel.textContent = 'Cancel';
  confirm.onclick = async () => {
    confirm.disabled = true;
    cancel.disabled = true;
    feedback.textContent = 'Leaving a rose…';
    try {
      const result = await requestRose(token.mint, 'POST');
      const { count } = result;
      const obituary = el('archive-case');
      const tribute = el('archive-flowers').firstElementChild;
      if (currentPage === '/grave' && !obituary.hidden && obituary.dataset.mint === token.mint && tribute) {
        renderFlowerTribute(tribute, result);
      }
      feedback.textContent = 'Your rose is on this grave. ' + count.toLocaleString('en-US') +
        (count === 1 ? ' rose left.' : ' roses left.');
      confirm.hidden = true;
      cancel.textContent = 'Done';
    } catch (error) {
      feedback.textContent = error.message || 'Couldn’t leave a rose. Try again.';
      confirm.disabled = false;
    } finally {
      cancel.disabled = false;
      (confirm.hidden ? cancel : confirm).focus();
    }
  };
  dialog.showModal();
}

el('rose-cancel').addEventListener('click', () => el('rose-confirmation').close());
el('rose-confirmation').addEventListener('cancel', event => {
  if (el('rose-cancel').disabled) event.preventDefault();
});
el('rose-confirmation').addEventListener('close', () => {
  if (allPlots && archiveSort === 'mourned') renderStones();
  renderMostMourned();
});

function renderFlowerTribute(tribute, { count, left }) {
  tribute.querySelector('.flower-count').textContent = count.toLocaleString('en-US') +
    (count === 1 ? ' rose received' : ' roses received');
  const button = tribute.querySelector('button');
  button.textContent = left ? 'Rose left ✓' : 'Leave a Rose';
  tribute.classList.toggle('flower-left', left);
  button.disabled = left;
}

function flowerTribute(token) {
  const tribute = document.createElement('div');
  tribute.className = 'flower-tribute';
  const bloom = document.createElement('span');
  bloom.className = 'flower-bloom';
  bloom.setAttribute('aria-hidden', 'true');
  bloom.textContent = '🌹';

  const status = document.createElement('span');
  status.className = 'flower-count';
  status.setAttribute('role', 'status');
  status.textContent = 'Checking rose count…';

  const button = document.createElement('button');
  button.className = 'quiet flower-button';
  button.type = 'button';
  button.textContent = 'Leave a Rose';
  tribute.append(bloom, status, button);

  async function check(method) {
    button.disabled = true;
    try {
      renderFlowerTribute(tribute, await requestRose(token.mint, method));
    } catch {
      status.textContent = method === 'POST' ? 'Couldn’t leave a rose. Try again.' : 'Rose count unavailable';
      button.disabled = false;
    }
  }

  button.addEventListener('click', () => check('POST'));
  check('GET');
  return tribute;
}

async function savePng(canvas, filename) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Image could not be created.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function exportImage(url) {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    const timeout = setTimeout(() => resolve(null), 2500);
    image.onload = () => { clearTimeout(timeout); resolve(image); };
    image.onerror = () => { clearTimeout(timeout); resolve(null); };
    image.src = url;
  });
}

function tombstonePalette(stone) {
  const style = getComputedStyle(stone);
  return {
    accent: style.getPropertyValue('--stone').trim(),
    rim: style.getPropertyValue('--rim').trim(),
    tint: style.getPropertyValue('--stone-tint').trim(),
    frameFilter: style.getPropertyValue('--grave-filter').trim()
  };
}

const stoneFonts = [
  '400 16px "Barlow Semi Condensed"',
  '500 16px "Barlow Semi Condensed"',
  '600 16px "Barlow Semi Condensed"',
  '700 16px "Barlow Semi Condensed"',
  '600 16px Cinzel'
];

function loadStoneFonts() {
  return Promise.allSettled(stoneFonts.map(font => document.fonts.load(font)));
}

async function downloadTombstone(stone, token, { accent, rim, tint, frameFilter }) {
  const textOf = selector => stone.querySelector(selector).textContent;
  const headings = [...stone.querySelectorAll('.stone-heading')].map(heading => heading.textContent);
  const rows = [...stone.querySelectorAll('.stone-comparison')].map(row =>
    [...row.querySelectorAll('.stone-reading')].map(reading => [
      reading.firstElementChild.textContent, reading.lastElementChild.textContent
    ]));
  const [frame, logo] = await Promise.all([
    exportImage('/carved-tombstone.png'),
    exportImage((token.logoUrl ?? tokenLogos[token.mint])
      ? '/api/tombstone-logo?mint=' + encodeURIComponent(token.mint) : null),
    loadArchiveDetails([token.id]),
    loadStoneFonts()
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image creation is unavailable.');

  function text(value, x, y, font, color = '#f8f0ff', width = 680) {
    ctx.textAlign = 'center';
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, width);
  }

  ctx.fillStyle = '#100d19';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  text('CRYPTO GRAVEYARD', 540, 84, '800 32px system-ui', accent);
  if (frame) {
    ctx.save();
    ctx.filter = frameFilter || 'none';
    ctx.drawImage(frame, 118, 105, 844, 1127);
    ctx.restore();
  } else {
    ctx.beginPath();
    ctx.roundRect(140, 114, 800, 1100, [{ x: 400, y: 400 }, { x: 400, y: 400 }, 12, 12]);
    ctx.fillStyle = tint;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(540, 212, 42, 0, 2 * Math.PI);
  ctx.fillStyle = '#0c1011';
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.stroke();
  if (logo) {
    const scale = 70 / Math.max(logo.width, logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    ctx.save();
    ctx.clip();
    ctx.drawImage(logo, 540 - w / 2, 212 - h / 2, w, h);
    ctx.restore();
  } else {
    text(token.icon, 540, 227, '700 44px system-ui', accent);
  }
  text('$' + token.symbol, 540, 292, '600 32px "Barlow Semi Condensed"', accent, 616);
  text(token.name, 540, 360, '600 56px Cinzel', '#f8f0ff', 665);
  text(textOf('.fall'), 540, 427, '700 65px "Barlow Semi Condensed"', accent);
  text(textOf('.fall-label'), 540, 470, '400 31px "Barlow Semi Condensed"');
  text([...stone.querySelector('.rip-date').children].map(item => item.textContent).join(' · '),
    540, 519, '600 30px "Barlow Semi Condensed"', accent);

  ctx.fillStyle = '#ffffff45';
  ctx.fillRect(238, 572, 604, 2);
  ctx.fillRect(539, 600, 2, 369);
  headings.forEach((heading, index) => {
    const x = 370 + index * 340;
    ctx.beginPath();
    ctx.roundRect(x - 128, 599, 256, 56, 22);
    ctx.fillStyle = '#181c1b';
    ctx.fill();
    ctx.strokeStyle = accent + '66';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(heading.toUpperCase(), x, 638, '600 32px "Barlow Semi Condensed"', accent, 230);
  });
  rows.forEach((row, index) => {
    const y = 698 + index * 114;
    row.forEach(([label, value], column) => {
      const x = 370 + column * 340;
      text(label, x, y, '500 30px "Barlow Semi Condensed"', '#cbc7d0', 318);
      text(value, x, y + 49, '600 46px "Barlow Semi Condensed"', '#f8f0ff', 318);
    });
  });
  ctx.fillStyle = '#ffffff45';
  ctx.fillRect(238, 997, 604, 2);
  text('7d Volume · ' + compactWeeklyVolume(weeklyVolumes.get(token.id)),
    540, 1066, '600 33px "Barlow Semi Condensed"', accent);
  text('Data by CoinGecko', 540, 1162, '600 30px "Barlow Semi Condensed"', accent);
  const snapshot = typeof token.updated === 'string' ? token.updated.slice(0, 10) : null;
  const source = token.dailyHigh ? 'Daily chart high' : token.indexed ? 'Indexed pool history' : 'Solana token archive';
  text(snapshot ? source + '  ·  ' + snapshot + ' UTC' : source, 540, 1297, '600 26px system-ui', '#bcb1cd');
  const ticker = token.symbol.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  await savePng(canvas, 'crypto-graveyard-' + (ticker || token.mint.slice(0, 8)) + '.png');
}

function showPreviewDialog(dialog) {
  if (dialog.open) return;
  const scroll = window.scrollY;
  const url = location.href;
  const lock = matchMedia('(max-width: 640px)').matches;
  dialog.showModal();
  if (!lock) return;
  document.body.style.setProperty('--preview-scroll-top', -scroll + 'px');
  document.body.classList.add('tombstone-preview-open');
  dialog.addEventListener('close', () => {
    document.body.classList.remove('tombstone-preview-open');
    document.body.style.removeProperty('--preview-scroll-top');
    if (location.href === url) window.scrollTo(0, scroll);
  }, { once: true });
}

function showTombstonePreview(stone, token) {
  const preview = el('tombstone-preview');
  const grave = stone.cloneNode(true);
  grave.classList.remove('resurrection-card');
  grave.removeAttribute('title');
  grave.querySelector('.resurrection-reason').remove();
  grave.querySelector('.case-link').textContent = 'Read Obituary';
  const logo = grave.querySelector('.seal-logo');
  if (logo) {
    logo.loading = 'eager';
    logo.decode().then(() => {
      logo.previousElementSibling.hidden = true;
      logo.classList.add('is-loaded');
    }).catch(() => {
      logo.previousElementSibling.hidden = false;
      logo.remove();
    });
  }
  grave.addEventListener('click', event => {
    if (!plainClick(event)) return;
    event.preventDefault();
    preview.addEventListener('close', () => navigatePage(obituaryPath(token.mint)), { once: true });
    preview.close();
  });
  const previewCard = el('tombstone-preview-card');
  const previous = previewCard.querySelector('.stone-summary');
  if (previous) stoneValueObserver.unobserve(previous);
  previewCard.replaceChildren(grave);
  el('resurrection-tombstone-save').replaceChildren(tombstoneDownloadButton(grave, token));
  showPreviewDialog(preview);
  stoneValueObserver.observe(grave.querySelector('.stone-summary'));
}

function tombstoneDownloadButton(stone, token, compact = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = compact ? 'quiet stone-download' : 'quiet';
  const label = compact ? '⤓' : 'Save Tombstone';
  const casePalette = compact ? null : tombstonePalette(stone);
  const accessibleLabel = compact ? 'Download ' + token.name + ' tombstone as PNG' : 'Save Tombstone for ' + token.name;

  function update(text, description) {
    button.textContent = text;
    button.title = description;
    button.setAttribute('aria-label', description);
  }

  update(label, accessibleLabel);
  button.addEventListener('click', async () => {
    button.disabled = true;
    update(compact ? '…' : 'Preparing PNG…', 'Preparing ' + token.name + ' tombstone');
    try {
      await downloadTombstone(stone, token, casePalette ?? tombstonePalette(stone));
      update(label, accessibleLabel);
    } catch {
      update(compact ? '↻' : 'Retry download', 'Retry download for ' + token.name);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

const stoneValue = value => value === 'Unavailable' ? '—' : value;

function fitStoneValues(values) {
  for (const value of values) value.style.removeProperty('font-size');
  const range = document.createRange();
  let remaining = [...values];
  for (let pass = 0; pass < 2 && remaining.length; pass++) {
    const fitted = [];
    for (const value of remaining) {
      if (!value.clientWidth || value.scrollWidth < value.clientWidth) continue;
      range.selectNodeContents(value);
      const available = value.clientWidth - 2;
      const textWidth = range.getBoundingClientRect().width;
      if (textWidth <= available) continue;
      const fontSize = parseFloat(getComputedStyle(value).fontSize);
      fitted.push([value, fontSize * available / textWidth * .98]);
    }
    for (const [value, fontSize] of fitted) value.style.fontSize = fontSize.toFixed(2) + 'px';
    remaining = fitted.map(([value]) => value);
  }
}

function fitStoneName(name) {
  if (!name?.clientWidth) return;
  name.style.removeProperty('font-size');
  if (name.scrollHeight <= name.clientHeight) return;
  let low = 8;
  let high = parseFloat(getComputedStyle(name).fontSize);
  while (high - low > .25) {
    const size = (low + high) / 2;
    name.style.fontSize = size + 'px';
    if (name.scrollHeight > name.clientHeight) high = size;
    else low = size;
  }
  name.style.fontSize = low + 'px';
}

function fitStoneSummary(summary) {
  fitStoneValues(summary.parentElement.querySelectorAll('.ticker, .stone-comparison strong'));
  fitStoneName(summary.parentElement.querySelector('.token-name'));
}

const summaryWidths = new WeakMap();
const stoneValueObserver = new ResizeObserver(entries => {
  for (const { target, contentRect: { width } } of entries) {
    if (summaryWidths.get(target) === width) continue;
    summaryWidths.set(target, width);
    if (width > 0) fitStoneSummary(target);
  }
});
loadStoneFonts().then(() => {
  for (const summary of document.querySelectorAll('.tombstone:not(.resurrection-card) .stone-summary')) {
    if (summary.clientWidth > 0) fitStoneSummary(summary);
  }
});

function stoneReading(label, value, variant = '') {
  const reading = document.createElement('span');
  reading.className = variant ? `stone-reading ${variant}` : 'stone-reading';
  const caption = document.createElement('span');
  caption.textContent = label;
  const amount = document.createElement('strong');
  amount.textContent = stoneValue(value);
  if (value === 'Unavailable') amount.setAttribute('aria-label', value);
  reading.append(caption, amount);
  return reading;
}

function stoneComparison(fields) {
  const comparison = document.createElement('span');
  comparison.className = 'stone-comparison';
  for (const [label, value, exact] of fields) {
    const reading = stoneReading(label, value);
    if (exact && exact !== 'Unavailable') {
      const amount = reading.lastElementChild;
      amount.title = exact;
      amount.setAttribute('aria-label', exact);
    }
    comparison.append(reading);
  }
  return comparison;
}

let currentPage = '/';
let allPlots = false;
let watchingResurrections = false;
let quoteRequest;
let watchRequest;
let watchLoadedAt = 0;
let quotesLoadedAt = 0;
let aftermathRequest;
let aftermathLoadedAt = 0;
const refreshInterval = 60_000;
let watchQuotes = [];

const signedChange = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const watchPercent = value => Number.isFinite(value) ? signedChange.format(value) + '%' : 'Unavailable';

el('resurrection-min-gain').textContent = '+' + resurrectionRules.gain7d + '%';
el('resurrection-min-volume').textContent = valuation(resurrectionRules.minVolume);
el('resurrection-min-decline').textContent = resurrectionRules.minDrawdown + '%';
el('resurrection-decline-description').textContent = 'At least ' + resurrectionRules.minDrawdown + '% below all-time high';
let randomRanks = new Map();
let marketQuotes = new Map();
const historicalPeaks = new Map();
const visiblePeaks = new Set();
const renderedPeaks = new Map();
const weeklyVolumes = new Map();
const renderedVolumes = new Map();
const detailRequests = new Map();
let loadingPeaks = false;
let archiveSort = 'random';
const cachedArchiveSorts = new Set(['peak-cap', 'cap-decline', 'volume-high', 'volume-low']);
const ascendingArchiveSorts = new Set(['market-cap-low', 'volume-low', 'peak-old']);
const peakObserver = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!target.isConnected) continue;
    if (isIntersecting) visiblePeaks.add(target.dataset.id);
    else visiblePeaks.delete(target.dataset.id);
  }
  loadVisiblePeaks();
}, { rootMargin: '160px 0px' });

function buildTombstone(token, { watchReading = null, staticPreview = false } = {}) {
  token = withDailyChartHigh(token);
  const stone = document.createElement(staticPreview ? 'div' : 'a');
  if (!staticPreview) stone.href = obituaryPath(token.mint);
  stone.className = watchReading ? 'tombstone resurrection-card' : 'tombstone';
  stone.dataset.tone = token.tone;
  stone.dataset.id = token.id;
  stone.dataset.mint = token.mint;
  const fields = [
    ['seal', token.icon], ['ticker', '$' + token.symbol], ['token-name', token.name],
    ['fall', token.limitedHistory ? '—' : stoneValue(belowPeak(token))],
    ['fall-label', token.dailyHigh ? 'Below daily chart high' : token.athIssue ? 'ATH under review' : token.limitedHistory ? 'Insufficient price history' : token.indexed ? 'Below indexed high' : 'Below all-time high']
  ];
  for (const [className, value] of fields) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = value;
    if (className === 'seal') {
      span.setAttribute('aria-hidden', 'true');
      const logoUrl = token.logoUrl ?? tokenLogos[token.mint];
      if (logoUrl) {
        const fallback = document.createElement('span');
        fallback.textContent = value;
        const logo = document.createElement('img');
        logo.alt = '';
        logo.width = 28;
        logo.height = 28;
        logo.loading = 'lazy';
        logo.decoding = 'async';
        logo.referrerPolicy = 'no-referrer';
        logo.className = 'seal-logo';
        logo.addEventListener('load', () => {
          fallback.hidden = true;
          logo.classList.add('is-loaded');
        }, { once: true });
        logo.addEventListener('error', () => logo.remove(), { once: true });
        span.replaceChildren(fallback, logo);
        logo.src = logoUrl;
      }
    }
    if (className === 'token-name' || className === 'ticker') span.title = value;
    if (className === 'token-name' && value.length > 28) span.classList.add('stone-name-long');
    if (className === 'token-name' && value.length > 44) span.classList.add('stone-name-extra-long');
    stone.append(span);
  }
  const peakTime = Date.parse(token.peakDate);
  const ripDate = !token.limitedHistory && Number.isFinite(peakTime)
    ? peakDateFormat.format(peakTime) : 'Unavailable';
  const summary = document.createElement('span');
  summary.className = 'stone-summary';
  const headings = document.createElement('span');
  headings.className = 'stone-headings';
  for (const label of ['Peak', 'Current']) {
    const heading = document.createElement('strong');
    heading.className = 'stone-heading';
    heading.textContent = label;
    headings.append(heading);
  }
  const caps = stoneComparison([
    ['Market Cap', valuation(historicalPeaks.get(token.id))],
    ['Market Cap', valuation(token.marketCap)]
  ]);
  summary.append(headings, stoneComparison([
    pricedStoneReading(token.peak),
    pricedStoneReading(token.price)
  ]), caps, stoneComparison([
    ['FDV (est.)', fdvAtPrice(token.limitedHistory ? null : token.peak, token.totalSupply)],
    ['FDV', valuation(token.fdv)]
  ]));
  stone.append(
    stoneReading(token.indexed || token.dailyHigh ? 'High' : 'RIP', ripDate, 'rip-date'),
    summary
  );
  const weekly = stoneReading('7d Volume', tradingVolume(weeklyVolumes.get(token.id)), 'pulse');
  updateWeeklyVolume(weekly.lastElementChild, weeklyVolumes.get(token.id));
  weekly.title = token.indexed ? '7d volume for one indexed Solana pool' : 'Last seven completed UTC days';
  stone.append(weekly);
  const source = document.createElement('span');
  source.className = 'stone-source';
  if (token.indexed) {
    source.textContent = token.community ? 'Community · On-chain snapshot' : 'On-chain snapshot';
  } else {
    source.setAttribute('aria-hidden', 'true');
  }
  stone.append(source);
  if (watchReading) {
    const reason = document.createElement('span');
    reason.className = 'resurrection-reason';
    const average = token.previousVolumeAverage;
    const ratio = token.volumeMultiplier;
    const volumeChange = ratio !== null
      ? ratio.toFixed(2).replace(/0$/, '') + '×' + (ratio >= 2 ? ' spike' : '')
      : average === 0 && token.volume > 0 ? 'New activity' : 'Unavailable';
    const multiplier = stoneReading('Volume multiplier', volumeChange, 'resurrection-volume-comparison');
    if (Number.isFinite(token.volume) && Number.isFinite(average)) {
      multiplier.title = '24h volume ' + tradingVolume(token.volume) +
        ' · Prior 7d daily average ' + tradingVolume(average);
    }
    reason.append(
      stoneReading('7-day price gain', watchPercent(token.change7d), 'resurrection-gain'),
      stoneReading('30-day change', watchPercent(token.change30d)),
      stoneReading('Market cap', valuation(token.marketCap)),
      stoneReading('Below ATH', watchReading.drawdown.toFixed(2) + '%'),
      stoneReading('7-day volume', valuation(token.volume7d)),
      multiplier
    );
    if (token.change30d < 0) reason.children[1].classList.add('resurrection-down');
    if (ratio !== null && ratio < 1) multiplier.classList.add('resurrection-quiet');
    reason.children[2].title = 'Current market cap ' + stoneValue(valuation(token.marketCap));
    reason.children[4].title = '7-day volume ' + tradingVolume(token.volume7d);
    stone.append(reason);
  }
  const stoneFooter = document.createElement('span');
  stoneFooter.className = 'stone-footer';
  if (staticPreview) {
    stone.classList.add('obituary-preview-stone');
  } else {
    const caseLink = document.createElement('span');
    caseLink.className = 'case-link';
    caseLink.textContent = 'Read Obituary';
    stoneFooter.append(caseLink);
    if (watchReading) stone.title = 'Read obituary for ' + token.name;
    stone.addEventListener('click', event => {
      if (!plainClick(event)) return;
      event.preventDefault();
      navigatePage(obituaryPath(token.mint));
    });
  }
  stone.append(stoneFooter);
  return { stone, summary, cap: caps.firstElementChild.querySelector('strong'), weekly: weekly.lastElementChild };
}

function buildStoneRose(token, badges) {
  const flower = document.createElement('button');
  flower.type = 'button';
  flower.className = 'stone-flower';
  const bloom = document.createElement('span');
  bloom.className = 'stone-flower-bloom';
  bloom.setAttribute('aria-hidden', 'true');
  bloom.textContent = '🌹';
  flower.dataset.tokenName = token.name;
  flower.title = 'Leave a rose';
  const badge = document.createElement('span');
  badge.className = 'stone-rose-count';
  badge.setAttribute('aria-hidden', 'true');
  badge.hidden = true;
  flower.append(bloom, badge);
  badges.set(token.mint, badge);
  updateRoseBadge(token.mint);
  if (badge.hidden) flower.setAttribute('aria-label', 'Leave a rose for ' + token.name);
  flower.addEventListener('click', () => showRoseConfirmation(token));
  return flower;
}

function openObituaryTombstone(token) {
  const preview = el('obituary-tombstone-preview');
  const container = el('obituary-tombstone-card');
  const previous = container.querySelector('.stone-summary');
  if (previous) stoneValueObserver.unobserve(previous);
  const { stone, summary, cap, weekly } = buildTombstone(token, { staticPreview: true });
  const plot = document.createElement('article');
  plot.className = 'stone-plot';
  obituaryRoseBadges.clear();
  plot.append(stone, buildStoneRose(token, obituaryRoseBadges));
  container.replaceChildren(plot);
  el('obituary-tombstone-save').replaceChildren(tombstoneDownloadButton(stone, token));
  showPreviewDialog(preview);
  stoneValueObserver.observe(summary);
  loadArchiveDetails([token.id]).then(() => {
    if (!stone.isConnected || !preview.open) return;
    cap.textContent = stoneValue(valuation(historicalPeaks.get(token.id)));
    updateWeeklyVolume(weekly, weeklyVolumes.get(token.id));
    fitStoneSummary(summary);
  });
}

const eraThemes = {
  2021: ['Solana Summer', 'sun', '#ffe0a7'],
  2022: ['The Great Collapse', 'flame', '#ffc0a5'],
  2023: ['The Dark Ages', 'moon', '#d7caff'],
  2024: ['Memecoin Mania', 'rocket', '#caff9e'],
  2025: ['The Celebrity Era', 'crown', '#ffc0d2'],
  2026: ['Fresh Graves', 'skull', '#9be2c0']
};
const eraIcons = {
  sun: '<circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />',
  flame: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />',
  moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />',
  rocket: '<path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" /><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09" /><path d="M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z" /><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05" />',
  crown: '<path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" /><path d="M5 21h14" />',
  skull: document.querySelector('.nav-graveyard svg').innerHTML
};
let selectedEra = 'all';

for (const stat of document.querySelectorAll('[data-era-icon]')) {
  const icon = document.querySelector('.aftermath-stat.aftermath-' + stat.dataset.eraIcon + ' svg').cloneNode(true);
  icon.setAttribute('width', '21');
  icon.setAttribute('height', '21');
  stat.querySelector('dd').prepend(icon);
}

const yearOf = token => verifiedAthYear(token, marketQuotes.get(token.id), peakDates[token.id]);

function updateEraStats(tokens) {
  el('era-summary').hidden = selectedEra === 'all';
  if (selectedEra === 'all') return;
  const quotes = tokens.map(token => marketQuotes.get(token.id)).filter(Boolean);
  const { total, count, biggest } = marketCapDeclineStats(quotes, id => historicalPeaks.get(id));
  const fall = averageFall(tokens, marketQuotes);
  el('era-buried').textContent = tokens.length;
  el('era-decline').textContent = stoneValue(valuation(total));
  el('era-fall').textContent = fall.average === null ? '—' : '−' + Math.abs(fall.average).toFixed(2) + '%';
  const biggestToken = tokens.find(token => token.id === biggest?.id);
  const ticker = el('era-biggest');
  el('era-biggest-token').hidden = !biggestToken;
  if (biggestToken) {
    ticker.href = obituaryPath(biggestToken.mint);
    ticker.textContent = '$' + biggestToken.symbol;
    ticker.setAttribute('aria-label', 'Read obituary for ' + biggestToken.name);
  } else {
    ticker.removeAttribute('href');
    ticker.textContent = '';
  }
  el('era-biggest-amount').textContent = biggestToken ? valuation(biggest.decline) : '—';
  el('era-coverage').textContent = 'Market cap figures compare historical peak with current market cap for ' +
    count + ' of ' + tokens.length + ' tokens with cached, comparable data. Average fall uses ' +
    fall.count + ' tokens with comparable ATH prices.';
}

function filterEra(archiveTokens) {
  const byYear = new Map(Object.keys(eraThemes).map(year => [year, []]));
  for (let year = 2027; year <= new Date().getUTCFullYear(); year++) byYear.set(String(year), []);
  for (const token of archiveTokens) {
    const year = yearOf(token);
    if (year === null) continue;
    const key = String(year);
    if (!byYear.has(key)) byYear.set(key, []);
    byYear.get(key).push(token);
  }
  if (selectedEra !== 'all' && !byYear.has(selectedEra)) byYear.set(selectedEra, []);
  const options = el('era-options');
  const years = ['all', ...[...byYear.keys()].sort((a, b) => Number(a) - Number(b))];
  if ([...options.children].map(button => button.dataset.era).join() !== years.join()) {
    options.replaceChildren(...years.map(year => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet era-button';
      button.dataset.era = year;
      const [name, icon, color] = eraThemes[year] ?? [year === 'all' ? 'All Eras' : 'Archive', 'skull', year === 'all' ? '#d7caff' : 'var(--muted)'];
      button.style.setProperty('--era-accent', color);
      if (year !== 'all') {
        button.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + eraIcons[icon] + '</svg>';
      }
      const label = document.createElement('span');
      label.textContent = year === 'all' ? name : year + ' — ' + name;
      const count = document.createElement('small');
      count.className = 'era-count';
      button.append(label, count);
      return button;
    }));
  }
  for (const button of options.children) {
    const year = button.dataset.era;
    button.setAttribute('aria-pressed', String(year === selectedEra));
    button.lastElementChild.textContent = year === 'all' ? archiveTokens.length : byYear.get(year).length;
  }
  const tokens = selectedEra === 'all' ? archiveTokens : byYear.get(selectedEra);
  updateEraStats(tokens);
  updateEraOverflow();
  return tokens;
}

const eraScroll = el('era-options');
function updateEraOverflow() {
  eraScroll.parentElement.classList.toggle('era-more', eraScroll.scrollLeft + eraScroll.clientWidth < eraScroll.scrollWidth - 3);
}
eraScroll.addEventListener('scroll', updateEraOverflow, { passive: true });
new ResizeObserver(updateEraOverflow).observe(eraScroll);

el('era-options').addEventListener('click', event => {
  const button = event.target.closest('button[data-era]');
  if (!button || button.dataset.era === selectedEra) return;
  selectedEra = button.dataset.era;
  renderStones();
  rememberPagePosition();
});

const burialMist = document.querySelector('.burial-mist');
const mistVisibility = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) target.classList.toggle('mist-visible', isIntersecting);
}, { rootMargin: '180px 0px' });

function layoutBurialMist() {
  const grid = el('stones');
  const first = grid.firstElementChild;
  if (!allPlots || !first) {
    mistVisibility.disconnect();
    burialMist.replaceChildren();
    return;
  }

  const gridBox = grid.getBoundingClientRect();
  const cardHeight = first.getBoundingClientRect().height;
  if (!cardHeight) return;
  const style = getComputedStyle(grid);
  const columns = Number(style.getPropertyValue('--grave-columns'));
  const rows = Math.ceil(grid.childElementCount / columns);
  burialMist.style.setProperty('--mist-grid-top', gridBox.top - burialMist.getBoundingClientRect().top + 'px');
  burialMist.style.setProperty('--mist-card-height', cardHeight + 'px');
  burialMist.style.setProperty('--mist-step', cardHeight + parseFloat(style.rowGap) + 'px');
  if (burialMist.childElementCount === rows) return;

  mistVisibility.disconnect();
  burialMist.replaceChildren(...Array.from({ length: rows }, (_, index) => {
    const row = document.createElement('div');
    row.className = 'burial-mist-row';
    row.style.setProperty('--mist-row', index);
    if (index === 0) {
      const upperMist = document.createElement('span');
      upperMist.className = 'burial-mist-upper';
      row.append(upperMist);
    }
    mistVisibility.observe(row);
    return row;
  }));
}

const burialMistResize = new ResizeObserver(layoutBurialMist);
burialMistResize.observe(el('stones'));

const revivalAtmosphere = document.createElement('div');
revivalAtmosphere.className = 'revival-atmosphere';
revivalAtmosphere.setAttribute('aria-hidden', 'true');
const revivalFireflies = [
  [8, 6], [29, 11], [61, 4], [88, 13], [16, 19], [73, 24],
  [5, 31], [40, 29], [94, 34], [22, 42], [65, 45], [84, 51],
  [11, 58], [34, 63], [57, 55], [90, 67], [19, 76], [70, 73],
  [4, 87], [44, 84], [81, 91], [58, 96]
];
revivalFireflies.forEach(([x, y], index) => {
  const mote = document.createElement('span');
  mote.className = 'revival-mote';
  mote.style.setProperty('--mote-x', x + '%');
  mote.style.setProperty('--mote-y', y + '%');
  mote.style.setProperty('--mote-size', (2 + index % 3) + 'px');
  mote.style.setProperty('--mote-time', (21 + index * 7 % 24) + 's');
  mote.style.setProperty('--mote-delay', (-index * 4.7) + 's');
  mote.style.setProperty('--mote-drift', (index % 2 ? -1 : 1) * (8 + index * 3 % 19) + 'px');
  revivalAtmosphere.append(mote);
});

const multiplierToggle = el('resurrection-multiplier-toggle');
const multiplierInfo = multiplierToggle.parentElement;
function closeMultiplierInfo() {
  multiplierToggle.setAttribute('aria-expanded', 'false');
  multiplierInfo.classList.add('tooltip-dismissed');
}
multiplierToggle.addEventListener('click', () => {
  if (multiplierToggle.getAttribute('aria-expanded') === 'true') closeMultiplierInfo();
  else {
    multiplierInfo.classList.remove('tooltip-dismissed');
    multiplierToggle.setAttribute('aria-expanded', 'true');
  }
});
multiplierInfo.addEventListener('pointerleave', () => multiplierInfo.classList.remove('tooltip-dismissed'));
multiplierToggle.addEventListener('blur', () => multiplierInfo.classList.remove('tooltip-dismissed'));
document.addEventListener('pointerdown', event => {
  if (!multiplierInfo.contains(event.target)) multiplierToggle.setAttribute('aria-expanded', 'false');
});
multiplierInfo.addEventListener('pointerenter', () => multiplierInfo.classList.remove('tooltip-dismissed'));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !el('resurrection-controls').hidden) closeMultiplierInfo();
});

function renderStones() {
  if (currentPage === '/lookup' || currentPage === '/grave' || currentPage === '/most-mourned') return;
  const order = allPlots ? archiveSort : null;
  el('shuffle-plots').hidden = order !== 'random';
  const term = allPlots ? el('archive-filter-input').value.trim().replace(/^[$]/, '').toLowerCase() : '';
  const fullArchive = [...archive, ...community.values()];
  const watchReadings = new Map();
  const now = Date.now();
  for (const quote of watchQuotes) {
    const reading = resurrectionReading(quote, now);
    if (reading) watchReadings.set(quote.id, {
      ...reading, quote: { ...quote, volumeMultiplier: resurrectionVolumeMultiplier(quote) }
    });
  }
  const onWatch = fullArchive.filter(token => watchReadings.get(token.id)?.qualifies);
  const fall = averageFall(fullArchive, marketQuotes);
  el('aftermath-fall').textContent = fall.average === null ? '—' : '−' + Math.abs(fall.average).toFixed(2) + '%';
  el('aftermath-fall-coverage').textContent = 'Includes ' + fall.count + ' of ' + fullArchive.length + ' archived tokens.';
  el('aftermath-buried').textContent = fullArchive.length;
  el('aftermath-watch').textContent = watchReadings.size ? onWatch.length : '—';
  const pool = watchingResurrections ? onWatch
    : allPlots ? filterEra(fullArchive) : gravesOfTheDay(archive);
  const tokens = pool
    .filter(token => !term || token.symbol.toLowerCase().includes(term) || token.name.toLowerCase().includes(term) || token.mint.toLowerCase() === term)
    .map(token => ({ peakDate: peakDates[token.id], ...token, ...(watchingResurrections ? watchReadings.get(token.id)?.quote : marketQuotes.get(token.id)) }));
  if (watchingResurrections) {
    const metric = el('resurrection-sort').value;
    const rank = token => Number.isFinite(token[metric]) ? token[metric] : -Infinity;
    tokens.sort((a, b) => rank(b) - rank(a) || b.change7d - a.change7d || a.name.localeCompare(b.name));
    el('resurrection-count').textContent = tokens.length + (tokens.length === 1 ? ' token on watch' : ' tokens on watch');
    const totals = el('resurrection-totals');
    totals.hidden = tokens.length === 0;
    if (tokens.length) {
      const gains = tokens.reduce((total, token) => total + token.change7d, 0);
      const volume = tokens.reduce((total, token) => total + token.volume7d, 0);
      totals.textContent = [
        tokens.length + (tokens.length === 1 ? ' token on watch' : ' tokens on watch'),
        watchPercent(gains / tokens.length) + ' avg 7d gain',
        valuation(volume) + ' 7d volume'
      ].join(' · ');
    }
    const status = el('resurrection-status');
    const missingVolumes = [...watchReadings.values()].filter(reading =>
      reading.priceQualifies && reading.quote.volume7d === null).length;
    status.hidden = tokens.length > 0 && (watchRequest || !missingVolumes);
    status.textContent = watchRequest ? 'Checking CoinGecko for comeback signals…'
      : !watchReadings.size ? 'Recent CoinGecko data is unavailable. Try opening this page again shortly.'
      : missingVolumes ? 'Seven-day volume is unavailable for ' + missingVolumes +
        (missingVolumes === 1 ? ' token that met the price checks.' : ' tokens that met the price checks.')
      : 'No tokens meet all three checks right now.';
  }
  peakObserver.disconnect();
  visiblePeaks.clear();
  renderedPeaks.clear();
  renderedVolumes.clear();
  if (allPlots) {
    el('plot-count').textContent = term
      ? tokens.length + (tokens.length === 1 ? ' matching token' : ' matching tokens')
      : pool.length + (pool.length === 1 ? ' Token Buried' : ' Tokens Buried');
  }
  const empty = el('archive-empty');
  empty.hidden = watchingResurrections || tokens.length !== 0;
  empty.textContent = allPlots && selectedEra !== 'all' && !pool.length
    ? 'These burial grounds are quiet. No graves have a verified ATH in ' + selectedEra + '.'
    : 'No tombstones match that search.';
  if (order === 'random') {
    if (!randomRanks.size) rankRandomly(fullArchive);
    tokens.sort((a, b) => (randomRanks.get(a.id) ?? Infinity) - (randomRanks.get(b.id) ?? Infinity));
  } else if (order === 'mourned') {
    tokens.sort((a, b) => (roseCounts.get(b.mint) ?? 0) - (roseCounts.get(a.mint) ?? 0) || a.name.localeCompare(b.name));
  } else if (order === 'name') {
    tokens.sort((a, b) => a.name.localeCompare(b.name));
  } else if (order) {
    const direction = ascendingArchiveSorts.has(order) ? 1 : -1;
    const values = new Map(tokens.map(token => [
      token.id, archiveSortValue(order, token, historicalPeaks.get(token.id), weeklyVolumes.get(token.id))
    ]));
    tokens.sort((a, b) => compareArchiveReadings(values.get(a.id), values.get(b.id), direction) ||
      a.name.localeCompare(b.name));
  }
  const stones = el('stones');
  const focused = stones.contains(document.activeElement) ? document.activeElement : null;
  const observe = [];
  for (const summary of stones.querySelectorAll('.stone-summary')) stoneValueObserver.unobserve(summary);
  roseBadges.clear();
  stones.replaceChildren(...tokens.map(token => {
    const { stone, summary, cap, weekly } = buildTombstone(token, { watchReading: watchingResurrections ? watchReadings.get(token.id) : null });
    renderedPeaks.set(token.id, cap);
    renderedVolumes.set(token.id, weekly);
    if (!watchingResurrections) stoneValueObserver.observe(summary);
    if (!weeklyVolumes.has(token.id)) observe.push(stone);
    const plot = document.createElement('article');
    plot.className = 'stone-plot';
    plot.append(stone);
    if (watchingResurrections) {
      plot.id = 'comeback-' + token.mint;
      const viewGrave = document.createElement('button');
      viewGrave.type = 'button';
      viewGrave.className = 'resurrection-view-stone';
      viewGrave.textContent = 'View tombstone';
      viewGrave.setAttribute('aria-label', 'View tombstone for ' + token.name);
      viewGrave.addEventListener('click', () => showTombstonePreview(stone, token));
      plot.append(viewGrave);
    } else {
      plot.append(buildStoneRose(token, roseBadges), tombstoneDownloadButton(stone, token, true));
    }
    return plot;
  }));
  if (watchingResurrections && tokens.length) stones.append(revivalAtmosphere);
  layoutBurialMist();
  for (const card of observe) peakObserver.observe(card);
  if (focused) {
    const id = focused.closest('.stone-plot').firstElementChild.dataset.id;
    const plot = [...stones.querySelectorAll(':scope > .stone-plot')].find(item => item.firstElementChild.dataset.id === id);
    const replacement = focused.matches('.stone-flower') ? plot?.querySelector('.stone-flower')
      : focused.matches('.stone-download, .resurrection-view-stone') ? plot?.lastElementChild : plot?.firstElementChild;
    replacement?.focus({ preventScroll: true });
  }
}
const pageTitles = {
  '/': 'Solana token archive',
  '/graveyard': 'The Graveyard',
  '/resurrection': 'Resurrection Watch',
  '/lookup': 'Find a Grave',
  '/grave': 'The Obituary',
  '/most-mourned': 'Most Mourned'
};

function displayPage(page) {
  currentPage = page;
  const home = page === '/';
  const lookupPage = page === '/lookup';
  const obituaryPage = page === '/grave';
  const mournedPage = page === '/most-mourned';
  allPlots = page === '/graveyard';
  watchingResurrections = page === '/resurrection';
  document.querySelector('.hero').hidden = !home;
  document.querySelector('.aftermath').hidden = !home;
  el('plots').hidden = lookupPage || obituaryPage || mournedPage;
  el('most-mourned-page').hidden = !mournedPage;
  el('obituary-page').hidden = !obituaryPage;
  el('lookup-page').hidden = !lookupPage;
  el('daily-header').hidden = !home;
  el('explore-graves').hidden = !home;
  el('archive-heading').hidden = !allPlots;
  el('archive-actions').hidden = !allPlots;
  el('archive-toolbar').hidden = !allPlots;
  if (!allPlots) closeArchiveSort();
  el('time-machine').hidden = !allPlots;
  el('archive-methodology').hidden = home;
  el('resurrection-intro').hidden = !watchingResurrections;
  el('resurrection-controls').hidden = !watchingResurrections;
  if (!watchingResurrections) multiplierToggle.setAttribute('aria-expanded', 'false');
  el('resurrection-status').hidden = !watchingResurrections;
  el('stones').classList.toggle('resurrection-grid', watchingResurrections);
  el('plots').setAttribute('aria-labelledby', home ? 'daily-heading'
    : watchingResurrections ? 'resurrection-heading' : 'plots-title');
  for (const link of document.querySelectorAll('[data-page-link]')) {
    if (link.closest('header') && link.pathname === page) link.setAttribute('aria-current', 'page');
    else if (obituaryPage && link.closest('header') && link.pathname === '/graveyard') link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  document.title = pageTitles[page] + (lookupPage ? ' | Crypto Graveyard' : ' — Crypto Graveyard');
  if (home || allPlots) refreshArchive();
  if (home || watchingResurrections) {
    const watch = refreshResurrectionWatch();
    if (home) {
      if (watch) watch.then(refreshAftermathDecline);
      else refreshAftermathDecline();
    }
  }
  if (mournedPage) {
    renderMostMourned();
    loadRoseCounts();
  } else renderStones();
}

function rememberPagePosition() {
  const state = { ...history.state, scroll: window.scrollY };
  if (currentPage === '/graveyard') {
    state.graveyard = {
      filter: el('archive-filter-input').value,
      sort: archiveSort,
      ranks: [...randomRanks.keys()],
      era: selectedEra
    };
  }
  history.replaceState(state, '');
}

function restoreGraveyard(state) {
  if (!state) return;
  el('archive-filter-input').value = state.filter ?? '';
  selectedEra = /^\d{4}$/.test(state.era) ? state.era : 'all';
  const oldSort = { flowers: 'mourned', featured: 'name', quiet: 'random' };
  setArchiveSort(Object.hasOwn(oldSort, state.sort) ? oldSort[state.sort] : state.sort);
  if (Array.isArray(state.ranks)) randomRanks = new Map(state.ranks.map((id, index) => [id, index]));
}

history.scrollRestoration = 'manual';

function navigatePage(path) {
  if (location.pathname === path && !location.hash) return;
  rememberPagePosition();
  history.pushState({ from: currentPage, scroll: 0 }, '', path);
  window.scrollTo(0, 0);
  applyLocation();
}

let locationVersion = 0;
async function applyLocation() {
  const version = ++locationVersion;
  const path = location.pathname.replace(/\/$/, '') || '/';
  const state = history.state;
  const mint = /^\/(?:grave|obituary)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(path)?.[1];
  for (const id of ['obituary-tombstone-preview', 'tombstone-preview']) {
    if (el(id).open) el(id).close();
  }
  if (!mint) {
    if (path === '/graveyard') restoreGraveyard(state?.graveyard);
    displayPage(Object.hasOwn(pageTitles, path) ? path : '/');
    requestAnimationFrame(() => {
      if (version !== locationVersion) return;
      window.scrollTo(0, state?.scroll ?? 0);
      if (path === '/resurrection' && /^#comeback-[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(location.hash)) {
        Promise.resolve(watchRequest).then(() => {
          if (version === locationVersion) el(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
        });
      }
    });
    return;
  }

  if (path !== obituaryPath(mint) || location.pathname !== path) {
    history.replaceState(state, '', obituaryPath(mint) + location.search);
  }
  el('archive-case').hidden = true;
  const status = el('archive-page-status');
  status.hidden = false;
  status.textContent = 'Opening the obituary…';
  displayPage('/grave');
  let token = archive.find(entry => entry.mint === mint) ?? community.get(mint);
  if (!token) {
    await communityReady;
    if (version !== locationVersion) return;
    token = community.get(mint);
  }
  if (!token) {
    try {
      const data = await tokenReportData(mint);
      if (version !== locationVersion) return;
      token = {
        ...data, id: 'lookup-' + mint, indexed: true, lookupReport: data, tone: 'purple',
        peak: data.peak?.high ?? null,
        peakDate: data.peak ? new Date(data.peak.date * 1000).toISOString() : null,
        price: data.mark?.close ?? data.price,
        limitedHistory: data.series.length < 2,
        updated: data.asOf, source: 'https://www.geckoterminal.com/solana/tokens/' + mint
      };
    } catch (error) {
      if (version === locationVersion) status.textContent = error instanceof TypeError
        ? 'Could not load this token’s obituary. Try again shortly.' : error.message;
      return;
    }
  }
  if (!token.indexed && !marketQuotes.has(token.id)) await refreshArchive();
  if (version !== locationVersion) return;
  const quote = state?.from === '/resurrection' ? watchQuotes.find(row => row.id === token.id) : null;
  showObituary({ peakDate: peakDates[token.id], ...token, ...(quote ?? marketQuotes.get(token.id)) });
  if (state?.scroll) requestAnimationFrame(() => {
    if (version === locationVersion) window.scrollTo(0, state.scroll);
  });
}

function plainClick(event) {
  return !event.defaultPrevented && event.button === 0 &&
    !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

document.addEventListener('click', event => {
  const link = event.target.closest('[data-page-link]');
  if (!link || !plainClick(event)) return;
  event.preventDefault();
  navigatePage(link.pathname);
});
window.addEventListener('popstate', applyLocation);
function rankRandomly(tokens) {
  randomRanks = new Map(shuffled(tokens).map((token, index) => [token.id, index]));
}

function shufflePlots() {
  if (!allPlots) return;
  rankRandomly([...archive, ...community.values()]);
  renderStones();
}

const archiveSortTrigger = el('archive-sort-trigger');
const archiveSortMenu = el('archive-sort-options');
const archiveSortOptions = [...archiveSortMenu.querySelectorAll('[role="option"]')];

function setArchiveSort(value) {
  const selected = archiveSortOptions.find(option => option.dataset.sort === value);
  if (!selected) return;
  archiveSort = value;
  el('archive-sort-value').textContent = selected.textContent;
  for (const option of archiveSortOptions) option.setAttribute('aria-selected', String(option === selected));
}

function openArchiveSort(focusOption) {
  archiveSortMenu.hidden = false;
  archiveSortTrigger.setAttribute('aria-expanded', 'true');
  focusOption.focus();
}

function closeArchiveSort(returnFocus = false) {
  archiveSortMenu.hidden = true;
  archiveSortTrigger.setAttribute('aria-expanded', 'false');
  if (returnFocus) archiveSortTrigger.focus();
}

archiveSortTrigger.addEventListener('click', () => {
  if (!archiveSortMenu.hidden) closeArchiveSort();
  else openArchiveSort(archiveSortMenu.querySelector('[aria-selected="true"]'));
});
archiveSortTrigger.addEventListener('keydown', event => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  openArchiveSort(archiveSortMenu.querySelector('[aria-selected="true"]'));
});
archiveSortMenu.addEventListener('click', event => {
  const option = event.target.closest('[role="option"]');
  if (!option) return;
  setArchiveSort(option.dataset.sort);
  closeArchiveSort(true);
  if (archiveSort === 'random') shufflePlots();
  else renderStones();
});
archiveSortMenu.addEventListener('keydown', event => {
  const index = archiveSortOptions.indexOf(event.target);
  const last = archiveSortOptions.length - 1;
  switch (event.key) {
    case 'ArrowDown': archiveSortOptions[Math.min(last, index + 1)].focus(); break;
    case 'ArrowUp': archiveSortOptions[Math.max(0, index - 1)].focus(); break;
    case 'Home': archiveSortOptions[0].focus(); break;
    case 'End': archiveSortOptions[last].focus(); break;
    case 'Enter':
    case ' ': event.target.click(); break;
    case 'Escape': closeArchiveSort(true); break;
    case 'Tab': closeArchiveSort(true); return;
    default: return;
  }
  event.preventDefault();
});
document.addEventListener('pointerdown', event => {
  if (!archiveSortMenu.hidden && !event.target.closest('.archive-sort')) closeArchiveSort();
});

el('resurrection-sort').addEventListener('change', () => renderStones());
el('shuffle-plots').addEventListener('click', shufflePlots);
el('archive-filter-input').addEventListener('input', () => renderStones());
el('close-tombstone-preview').addEventListener('click', () => el('tombstone-preview').close());
for (const id of ['archive-back', 'mourned-back']) el(id).addEventListener('click', event => {
  if (plainClick(event) && history.state?.from === '/graveyard') {
    event.preventDefault();
    history.back();
  }
});
el('obituary-tombstone-close').addEventListener('click', () => el('obituary-tombstone-preview').close());
el('obituary-tombstone-preview').addEventListener('close', () => {
  obituaryRoseBadges.clear();
  const container = el('obituary-tombstone-card');
  const summary = container.querySelector('.stone-summary');
  if (summary) stoneValueObserver.unobserve(summary);
  container.replaceChildren();
  el('obituary-tombstone-save').replaceChildren();
});

function scheduleDailyRotation() {
  const untilMidnight = dayMs - Date.now() % dayMs;
  setTimeout(() => {
    if (!allPlots && !watchingResurrections) renderStones();
    scheduleDailyRotation();
  }, untilMidnight);
}
scheduleDailyRotation();


function compactWeeklyVolume(value) {
  return value == null ? '—' : value >= 1000 ? valuation(value) : tradingVolume(value);
}

function updateWeeklyVolume(amount, value) {
  if (!amount) return;
  amount.textContent = compactWeeklyVolume(value);
  const exact = tradingVolume(value);
  amount.title = exact;
  amount.setAttribute('aria-label', exact);
}

async function loadArchiveDetails(ids) {
  const missing = ids.filter(id => !weeklyVolumes.has(id) && !detailRequests.has(id));
  if (missing.length) {
    const query = new URLSearchParams({ ids: missing.join(',') });
    const request = fetch('/api/archive-volume-details?' + query).then(async response => {
      if (!response.ok) throw new Error();
      const rows = new Map((await response.json()).map(row => [row.id, row]));
      for (const id of missing) {
        const row = rows.get(id);
        weeklyVolumes.set(id, row?.volume7d ?? null);
        historicalPeaks.set(id, row?.historicalMarketCap ?? null);
        const cell = renderedPeaks.get(id);
        if (cell) {
          cell.textContent = stoneValue(valuation(row?.historicalMarketCap));
          if (row?.historicalMarketCap == null) cell.setAttribute('aria-label', 'Unavailable');
          else cell.removeAttribute('aria-label');
          fitStoneValues([cell]);
        }
        updateWeeklyVolume(renderedVolumes.get(id), row?.volume7d);
      }
    }).then(() => {
      if (allPlots && selectedEra !== 'all') {
        updateEraStats([...archive, ...community.values()].filter(token => String(yearOf(token)) === selectedEra));
      }
    }).catch(() => {
      for (const id of missing) weeklyVolumes.set(id, null);
    }).finally(() => {
      for (const id of missing) detailRequests.delete(id);
    });
    for (const id of missing) detailRequests.set(id, request);
  }
  await Promise.all(new Set(ids.map(id => detailRequests.get(id)).filter(Boolean)));
}

async function loadVisiblePeaks() {
  if (loadingPeaks) return;
  const pending = [...visiblePeaks].filter(id => !weeklyVolumes.has(id)).slice(0, 6);
  if (!pending.length) return;
  loadingPeaks = true;
  try {
    await loadArchiveDetails(pending);
  } finally {
    loadingPeaks = false;
    if (allPlots && cachedArchiveSorts.has(archiveSort)) renderStones();
    else loadVisiblePeaks();
  }
}

function refreshArchive() {
  if (quoteRequest || Date.now() - quotesLoadedAt < refreshInterval) return quoteRequest;
  quoteRequest = fetch('/api/archive?include_cached_peaks=1').then(async response => {
    if (!response.ok) return;
    const { quotes, peaks } = await response.json();
    if (!Array.isArray(quotes) || !quotes.length) return;
    marketQuotes = new Map(quotes.map(row => [row.id, row]));
    for (const [id, peak] of Object.entries(peaks ?? {})) historicalPeaks.set(id, peak);
    quotesLoadedAt = Date.now();
  }).catch(() => {
    // The source-linked snapshots already on screen remain available.
  }).finally(() => {
    quoteRequest = undefined;
    renderStones();
  });
  return quoteRequest;
}
function refreshResurrectionWatch() {
  if (watchRequest || Date.now() - watchLoadedAt < refreshInterval) return watchRequest;
  watchRequest = fetch('/api/resurrection-watch').then(async response => {
    if (!response.ok) throw new Error();
    const rows = await response.json();
    watchQuotes = Array.isArray(rows) ? rows : [];
    watchLoadedAt = Date.now();
  }).catch(() => {
    watchQuotes = [];
  }).finally(() => {
    watchRequest = undefined;
    renderStones();
  });
  return watchRequest;
}
function refreshAftermathDecline() {
  if (aftermathRequest || Date.now() - aftermathLoadedAt < refreshInterval) return aftermathRequest;
  const coverage = el('aftermath-coverage');
  aftermathRequest = fetch('/api/aftermath').then(async response => {
    if (!response.ok) throw new Error();
    const { total, count } = await response.json();
    el('aftermath-decline').textContent = total === null ? '—' : valuation(total);
    coverage.textContent = count
      ? 'Includes ' + count + (count === 1 ? ' token.' : ' tokens.')
      : 'No comparable market-cap pairs are available.';
    aftermathLoadedAt = Date.now();
  }).catch(() => {
    coverage.textContent = 'Market cap coverage is currently unavailable.';
  }).finally(() => {
    aftermathRequest = undefined;
  });
  return aftermathRequest;
}

function updateTombstoneButton() {
  const button = el('add-tombstone');
  button.hidden = !active?.mint;
  const exists = active?.mint && (community.has(active.mint) || archive.some(token => token.mint === active.mint));
  const failures = !exists && active?.mint ? active.failedTombstoneChecks ?? [] : [];
  button.disabled = Boolean(exists) || failures.length > 0;
  button.textContent = exists ? 'Already in graveyard' : 'Request a Burial';
  el('tombstone-eligibility').hidden = failures.length === 0;
  el('tombstone-failures').replaceChildren(...failures.map(reason => {
    const li = document.createElement('li');
    li.textContent = reason;
    return li;
  }));
}

async function refreshCommunity() {
  try {
    const response = await fetch('/api/tombstones');
    if (!response.ok) return;
    const entries = await response.json();
    if (!Array.isArray(entries) || !entries.length) return;
    for (const entry of entries) community.set(entry.mint, entry);
    updateTombstoneButton();
    renderStones();
    renderMostMourned();
  } catch {
    // The bundled archive remains browsable if the community store is unavailable.
  }
}

el('start-tombstone').addEventListener('click', () => {
  navigatePage('/lookup');
  el('mint').focus({ preventScroll: true });
  if (!busy) lookupStatus('matches',
    'Find a Solana token to check if it qualifies. It needs 90 days of indexed history, an 80% price decline, and three days with at least $100,000 in daily volume.');
});

el('add-tombstone').addEventListener('click', async () => {
  const data = active;
  const button = el('add-tombstone');
  if (!data?.mint || button.disabled) return;
  button.disabled = true;
  el('tombstone-status').textContent = 'Adding the verified token to the graveyard…';
  try {
    const response = await fetch('/api/tombstones', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mint: data.mint })
    });
    const entry = await response.json();
    if (!response.ok) {
      if (response.status === 409) await refreshCommunity();
      if (active === data && Array.isArray(entry.failedChecks)) data.failedTombstoneChecks = entry.failedChecks;
      throw new Error(entry.error);
    }
    community.set(entry.mint, entry);
    updateTombstoneButton();
    if (active === data) {
      el('tombstone-status').textContent = entry.symbol + ' was added to the graveyard.';
      el('archive-filter-input').value = entry.mint;
      navigatePage('/graveyard');
      const card = [...el('stones').children].find(node => node.dataset.id === entry.id);
      card?.focus();
    } else renderStones();
  } catch (error) {
    updateTombstoneButton();
    if (active === data) el('tombstone-status').textContent =
      error instanceof TypeError ? 'Could not reach Crypto Graveyard.' : error.message;
  }
});

function renderValuation(parent, label, rows, empty) {
  const section = document.createElement('section');
  section.className = 'valuation-panel';
  const title = document.createElement('h4');
  const summary = document.createElement('p');
  title.textContent = label;
  section.append(title, summary);
  if (!rows.length) {
    summary.textContent = empty;
  } else {
    const latest = rows.at(-1);
    const peak = rows.reduce((best, point) => point[1] > best[1] ? point : best);
    const formatDate = point => date(point[0] / 1000);
    summary.textContent = 'High ' + valuation(peak[1]) + ' · ' + formatDate(peak) +
      ' | Latest daily ' + valuation(latest[1]) + ' · ' + formatDate(latest) +
      ' | Data from ' + formatDate(rows[0]) + ' UTC';
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 136;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label + '. ' + summary.textContent);
    const ctx = canvas.getContext('2d');
    if (ctx) drawChart(ctx, {
      peak: { high: peak[1] }, series: rows.map(([timestamp, value]) => ({ date: timestamp, close: value }))
    }, 5, 4, 790, 126);
    section.append(canvas);
  }
  parent.append(section);
}

const reportRequests = new Map();

function tokenReportData(mint) {
  const cached = reportRequests.get(mint);
  if (cached && Date.now() - cached.started < 60_000) return cached.promise;
  if (reportRequests.size >= 64) reportRequests.delete(reportRequests.keys().next().value);
  const entry = {
    started: Date.now(),
    promise: fetch('/api/token?' + new URLSearchParams({ mint })).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      return data;
    }).catch(error => {
      if (reportRequests.get(mint) === entry) reportRequests.delete(mint);
      throw error;
    })
  };
  reportRequests.set(mint, entry);
  return entry.promise;
}

const valuationRequests = new Map();

function valuationData(coinId) {
  const cached = valuationRequests.get(coinId);
  if (cached && Date.now() - cached.started < 300_000) return cached.promise;
  if (valuationRequests.size >= 64) valuationRequests.delete(valuationRequests.keys().next().value);
  const entry = {
    started: Date.now(),
    promise: fetch('/api/valuation?' + new URLSearchParams({ id: coinId })).then(async reply => {
      const result = await reply.json();
      if (!reply.ok) throw new Error(result.error);
      return result;
    }).catch(error => {
      if (valuationRequests.get(coinId) === entry) valuationRequests.delete(coinId);
      throw error;
    })
  };
  valuationRequests.set(coinId, entry);
  return entry.promise;
}

async function loadValuation(parent, coinId) {
  const heading = document.createElement('h3');
  heading.textContent = 'Historical valuations';
  const body = document.createElement('div');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  parent.replaceChildren(heading, status, body);
  if (!coinId) {
    status.textContent = 'Historical valuations need a CoinGecko listing for this Solana mint.';
    return;
  }
  status.textContent = 'Loading daily valuations from CoinGecko…';
  try {
    const result = await valuationData(coinId);
    status.textContent = 'Market cap uses reported daily values. Historical FDV uses price × total supply on matching UTC dates.';
    const restricted = code => code === 401 || code === 403;
    renderValuation(body, 'Market cap', result.cap, restricted(result.capStatus)
      ? 'This API key does not have access to historical market cap.' : 'No usable market cap history was returned.');
    renderValuation(body, 'Estimated FDV', result.fdv, restricted(result.supplyStatus)
      ? 'Historical FDV needs access to CoinGecko’s historical total supply series.'
      : 'No matching historical price and total supply points were returned.');
  } catch {
    status.textContent = 'Historical valuation data is unavailable for this lookup.';
  }
}

function lookupStatus(kind, message) {
  const status = el('status');
  status.dataset.kind = kind;
  status.textContent = message;
}

function archivedLookupToken(mint) {
  return community.get(mint) ?? archive.find(token => token.mint === mint);
}

function renderLookupResults(matches) {
  el('search-results').replaceChildren(...matches.map(match => {
    const archived = archivedLookupToken(match.mint);
    const watchQuote = archived && watchQuotes.find(quote => quote.id === archived.id);
    const quote = archived && (marketQuotes.get(archived.id) ?? watchQuote);
    const token = archived ? withDailyChartHigh({ peakDate: peakDates[archived.id], ...match, ...archived, ...quote }) : match;
    const watch = resurrectionReading(watchQuote)?.qualifies;
    const card = document.createElement('article');
    card.className = 'lookup-result';
    const identity = document.createElement('div');
    identity.className = 'lookup-result-identity';
    const logo = document.createElement('span');
    logo.className = 'lookup-result-logo';
    logo.setAttribute('aria-hidden', 'true');
    const fallback = document.createElement('span');
    fallback.textContent = token.symbol.slice(0, 1);
    logo.append(fallback);
    const source = token.logoUrl ?? tokenLogos[token.mint] ?? match.logoUrl;
    if (source) {
      const image = document.createElement('img');
      image.alt = '';
      image.width = image.height = 36;
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('load', () => {
        fallback.hidden = true;
        image.classList.add('is-loaded');
      }, { once: true });
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = source;
      logo.append(image);
    }
    const title = document.createElement('h3');
    title.textContent = '$' + token.symbol;
    const name = document.createElement('p');
    name.textContent = token.name;
    const status = document.createElement('span');
    status.className = 'lookup-result-status';
    status.textContent = archived ? 'In the Graveyard' : 'Not yet buried';
    identity.append(logo, title, name, status);
    const mint = document.createElement('code');
    mint.className = 'lookup-result-mint';
    mint.textContent = token.mint;
    mint.title = 'Solana mint address';

    const report = match.report;
    const alternate = token.indexed || token.dailyHigh || report;
    const drawdown = report ? (report.series.length > 1 && Number.isFinite(report.drop)
      ? report.drop.toFixed(2) + '%' : 'Unavailable') : belowPeak(token);
    const [, displayPrice, exactPrice] = pricedStoneReading(token.price ?? null);
    const rows = [
      ['Current price', displayPrice, exactPrice],
      ['Market cap', valuation(token.marketCap > 0 ? token.marketCap : null)],
      [token.dailyHigh ? 'Below daily chart high' : alternate ? 'Below indexed high' : 'Below ATH', drawdown],
      [match.poolSnapshot && !archived ? '24h pool volume' : token.indexed || report ? '24h on-chain volume' : '24h trading volume', tradingVolume(token.volume)]
    ];
    const metrics = document.createElement('dl');
    metrics.className = 'lookup-result-metrics';
    for (const [label, value, exact] of rows) {
      const item = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = label;
      dd.textContent = value;
      if (exact && exact !== value) dd.title = exact;
      item.append(dt, dd);
      metrics.append(item);
    }

    const actions = document.createElement('div');
    actions.className = 'actions lookup-result-actions';
    const link = (label, href) => {
      const anchor = document.createElement('a');
      anchor.className = 'quiet';
      anchor.dataset.pageLink = '';
      anchor.textContent = label;
      anchor.href = href;
      actions.append(anchor);
      return anchor;
    };
    const button = (label, run) => {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'quiet';
      node.textContent = label;
      node.addEventListener('click', run);
      actions.append(node);
      return node;
    };
    if (archived) {
      link('Read Obituary', obituaryPath(token.mint)).classList.add('lookup-primary-action');
      if (watch) link('View Comeback', '/resurrection#comeback-' + token.mint).classList.add('lookup-comeback-action');
    } else {
      button('View Token', () => lookup(token.mint)).classList.add('lookup-primary-action');
      button('Request a Burial', async () => {
        if (busy) return;
        await lookup(token.mint);
        if (active?.mint === token.mint && !el('case').hidden) {
          const target = el('tombstone-eligibility').hidden ? el('add-tombstone') : el('tombstone-eligibility');
          target.scrollIntoView({ block: 'center' });
        }
      });
    }
    const saveButton = button(saved.some(item => item.mint === token.mint) ? 'Saved' : 'Save Grave', () => saveGrave(token));
    saveButton.dataset.saveMint = token.mint;
    if (archived) button('Show Tombstone', () => openObituaryTombstone(token)).classList.add('lookup-show-tombstone');
    card.append(identity, mint, metrics, actions);
    return card;
  }));
}

async function searchTokens(query) {
  if (busy) return;
  const version = ++lookupResultsVersion;
  busy = true;
  el('submit').disabled = true;
  el('case').hidden = true;
  el('search-results').replaceChildren();
  lookupStatus('loading', 'Searching the Solana graveyard…');
  try {
    await communityReady;
    const exactMint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(query);
    let matches;
    if (exactMint) {
      const archived = archivedLookupToken(query);
      if (archived) matches = [archived];
      else {
        const report = await tokenReportData(query);
        matches = [{ ...report, peak: null, report }];
      }
    } else {
      const reply = await fetch('/api/search?' + new URLSearchParams({ query }));
      matches = await reply.json();
      if (!reply.ok) throw new Error(matches.error);
    }
    renderLookupResults(matches);
    lookupStatus(matches.length ? 'matches' : 'empty', matches.length
      ? matches.length + (matches.length === 1 ? ' Solana token found.' : ' Solana tokens found. Compare mint addresses to confirm the token.')
      : 'No graves found. Try a different ticker, name, or Solana mint.');
    if (matches.some(match => archivedLookupToken(match.mint))) {
      Promise.resolve(refreshResurrectionWatch()).then(() => {
        if (version === lookupResultsVersion && currentPage === '/lookup' &&
            !el('search-results').contains(document.activeElement)) renderLookupResults(matches);
      });
    }
  } catch (error) {
    lookupStatus('error', error instanceof TypeError ? 'Could not reach Crypto Graveyard. Try searching again.' : error.message);
  } finally {
    busy = false;
    el('submit').disabled = false;
  }
}

const obituaryChart = createObituaryChart(el('archive-case'));
const communityReady = refreshCommunity();
applyLocation();
loadRoseCounts();
