const dayMs = 86_400_000;
const metricOrder = { price: 0, 'pool-price': 0, cap: 1, volume: 2, 'pool-volume': 2, fdv: 3 };
const chartDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
});
const axisUsd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2
});
const percent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

const positive = value => Number.isFinite(value) && value > 0;
const reported = value => Number.isFinite(value) && value >= 0;

export function obituaryMarketCap(token, peakCap) {
  if (token.indexed || !positive(peakCap) || !positive(token.marketCap)) return null;
  return { difference: peakCap - token.marketCap, percent: (peakCap - token.marketCap) / peakCap * 100 };
}

export function obituaryNarrative(token, { peakCap, volume7d, price, usd, volume }) {
  const sentences = [];
  const validPeak = !token.limitedHistory && positive(token.peak);
  const peakTime = Date.parse(token.peakDate);
  if (validPeak) {
    const date = Number.isFinite(peakTime) ? ' on ' + chartDate.format(peakTime) : '';
    sentences.push(token.name + ' reached ' + price(token.peak) + date +
      (token.dailyHigh ? ', the highest daily price in CoinGecko’s chart.'
        : token.indexed ? ' in the available Solana pool history.' : ', its all-time high on record with CoinGecko.'));
  }
  if (reported(token.price)) {
    let sentence = (validPeak ? 'Its' : token.name + '’s') + ' ' +
      (token.indexed ? 'snapshot price was ' : 'latest recorded price was ') + price(token.price);
    if (validPeak && token.price < token.peak) {
      const fall = (token.peak - token.price) / token.peak * 100;
      const decline = fall > 99.99 && fall < 100 ? 'more than 99.99' : percent.format(fall);
      sentence += ', ' + decline + '% below that high';
    }
    sentences.push(sentence + '.');
  }
  const priceParagraph = sentences.splice(0).join(' ');
  if (obituaryMarketCap(token, peakCap)) {
    sentences.push('Reported market cap went from a historical daily peak of ' + usd(peakCap) +
      ' to ' + usd(token.marketCap) + ' in the latest record.');
  } else if (positive(token.marketCap)) {
    sentences.push('The ' + (token.indexed ? 'on-chain snapshot' : 'latest market record') +
      ' reported a market cap of ' + usd(token.marketCap) + '.');
  }
  if (reported(volume7d)) {
    sentences.push('CoinGecko reported ' + volume(volume7d) + ' in trading volume over seven completed UTC days' +
      (token.indexed ? ' for the indexed pool.' : '.'));
  } else if (reported(token.volume)) {
    sentences.push('The ' + (token.indexed ? 'on-chain snapshot' : 'latest market record') +
      ' reported ' + volume(token.volume) + ' in 24-hour trading volume.');
  }
  return [priceParagraph, sentences.join(' ')].filter(Boolean).join('\n') ||
    'CoinGecko has insufficient comparable readings to summarize this token’s history.';
}

export function chartPointsInRange(points, range) {
  if (!points.length || range === 'all') return points;
  const cutoff = points.at(-1)[0] - Number(range) * dayMs;
  return points.filter(([time]) => time >= cutoff);
}

function axisValue(value) {
  return value > 0 && value < 0.01 ? '$' + value.toExponential(1) : axisUsd.format(value);
}

export function createObituaryChart(page) {
  const find = id => page.querySelector('#archive-' + id);
  const section = find('history');
  const canvas = find('chart');
  const wrap = find('chart-wrap');
  const metric = find('chart-series');
  const range = find('chart-range');
  const rangeButtons = [...range.querySelectorAll('button')];
  const log = find('chart-log');
  const note = find('chart-note');
  const help = find('chart-help');
  const tooltip = find('chart-tooltip');
  const announcement = find('chart-point');
  const ctx = canvas.getContext('2d');
  let series = [];
  let visible = [];
  let plot;
  let selected = -1;
  let selectedMetric = '';
  let metricChosen = false;
  let selectedRange = 'all';

  function showPoint(index, fromKeyboard = false) {
    selected = index;
    if (index < 0) {
      tooltip.hidden = true;
      return;
    }
    const [time, value] = visible[index];
    const text = chartDate.format(time) + ' · ' + plot.entry.format(value);
    tooltip.textContent = text;
    tooltip.hidden = false;
    if (fromKeyboard) announcement.value = text;
  }

  function draw() {
    if (!plot || !ctx) return;
    const { width, height, left, right, top, bottom, x, y, min, max, inverse, peak } = plot;
    ctx.clearRect(0, 0, width, height);
    ctx.font = '11px system-ui';
    ctx.lineWidth = 1;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cfc1de';
    ctx.fillText(plot.entry.axis, left, 12);

    ctx.textAlign = 'right';
    for (let step = 0; step <= 4; step++) {
      const line = top + (bottom - top) * step / 4;
      ctx.strokeStyle = '#473a50';
      ctx.beginPath();
      ctx.moveTo(left, line);
      ctx.lineTo(right, line);
      ctx.stroke();
      ctx.fillText(axisValue(inverse(max - (max - min) * step / 4)), left - 6, line);
    }
    ctx.textAlign = 'left';
    ctx.fillText(chartDate.format(visible[0][0]), left, bottom + 14);
    if (visible.length > 1) {
      ctx.textAlign = 'right';
      ctx.fillText(chartDate.format(visible.at(-1)[0]), right, bottom + 14);
    }
    ctx.textAlign = 'center';
    ctx.fillText('Date (UTC)', (left + right) / 2, bottom + 31);

    ctx.strokeStyle = '#c6e89a';
    ctx.fillStyle = '#c6e89a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    let previous;
    for (const [time, value] of visible) {
      if (previous === undefined || time - previous > 2 * dayMs) ctx.moveTo(x(time), y(value));
      else ctx.lineTo(x(time), y(value));
      previous = time;
    }
    ctx.stroke();

    function dot(point, color, radius) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x(point[0]), y(point[1]), radius, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [index, point] of visible.entries()) {
      const before = visible[index - 1];
      const after = visible[index + 1];
      if ((!before || point[0] - before[0] > 2 * dayMs) &&
          (!after || after[0] - point[0] > 2 * dayMs)) dot(point, '#c6e89a', 2.5);
    }
    if (peak && peak[0] >= visible[0][0]) {
      dot(peak, '#e2c6fb', 4);
      if (plot.referenceLabel) {
        ctx.fillStyle = '#e2c6fb';
        ctx.textAlign = 'left';
        const labelX = Math.max(left, Math.min(x(peak[0]) + 8, right - ctx.measureText(plot.referenceLabel).width));
        ctx.fillText(plot.referenceLabel, labelX, Math.max(12, y(peak[1]) - 10));
      }
    }
    if (selected >= 0) {
      const point = visible[selected];
      const pointX = x(point[0]);
      ctx.strokeStyle = '#a393b3';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pointX, top);
      ctx.lineTo(pointX, bottom);
      ctx.stroke();
      dot(point, '#f8f0ff', 4);
    }
  }

  function render() {
    const entry = series.find(item => item.id === selectedMetric);
    if (!entry) return;
    const coverage = entry.points.at(-1)[0] - entry.points[0][0];
    for (const button of rangeButtons) {
      button.hidden = button.dataset.range !== 'all' && coverage < (Number(button.dataset.range) - 1) * dayMs;
      if (button.hidden && button.dataset.range === selectedRange) selectedRange = 'all';
    }
    for (const button of rangeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.range === selectedRange));
    }
    for (const button of metric.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.metric === selectedMetric));
    }
    visible = chartPointsInRange(entry.points, selectedRange);
    const canLog = visible.length > 1 && visible.every(([, value]) => value > 0);
    log.disabled = !canLog;
    const logarithmic = log.checked && canLog;
    const transform = logarithmic ? Math.log10 : value => value;
    const inverse = logarithmic ? value => 10 ** value : value => value;
    const first = visible[0][0];
    const last = visible.at(-1)[0];
    const reference = entry.referencePeak;
    const referenceVisible = reference && reference[0] >= first && reference[0] <= last;
    const peak = referenceVisible ? reference : entry.points.reduce((high, point) => point[1] > high[1] ? point : high);
    const peakVisible = peak[0] >= first;
    const peakLabel = referenceVisible ? entry.peakLabel : 'Highest chart sample';
    const referenceNote = reference && !referenceVisible ? ' ' + entry.peakLabel + ' is outside this range.' : '';
    note.textContent = entry.note + ' ' + peakLabel + (peakVisible ? ': ' : ' outside this range: ') +
      entry.format(peak[1]) + ' on ' + chartDate.format(peak[0]) + '.' + referenceNote +
      (!canLog ? ' Log scale requires at least two readings and no zero values.' : '');
    showPoint(-1);
    if (!ctx || !wrap.clientWidth) return;

    const width = wrap.clientWidth;
    const height = Math.round(canvas.getBoundingClientRect().height);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const values = visible.map(([, value]) => transform(value));
    if (referenceVisible) values.push(transform(reference[1]));
    const low = Math.min(...values);
    const high = Math.max(...values);
    const spread = high - low || (logarithmic ? 1 : Math.abs(high) || 1);
    const min = logarithmic ? low - spread * .06 : Math.max(0, low - spread * .08);
    const max = high + spread * .08;
    const left = 70;
    const right = width - 15;
    const top = 27;
    const bottom = height - 41;
    const x = time => last === first ? (left + right) / 2 : left + (time - first) / (last - first) * (right - left);
    const y = value => bottom - (transform(value) - min) / (max - min) * (bottom - top);
    plot = { entry, width, height, left, right, top, bottom, x, y, min, max, inverse, peak,
      referenceLabel: referenceVisible ? entry.peakLabel : null };
    canvas.setAttribute('aria-label', entry.label + ' chart, ' + chartDate.format(first) + ' to ' + chartDate.format(last));
    draw();
  }

  metric.addEventListener('click', event => {
    const button = event.target.closest('button[data-metric]');
    if (!button) return;
    selectedMetric = button.dataset.metric;
    metricChosen = true;
    render();
  });
  range.addEventListener('click', event => {
    const button = event.target.closest('button[data-range]');
    if (!button) return;
    selectedRange = button.dataset.range;
    render();
  });
  log.addEventListener('change', render);
  function inspectPoint(event) {
    if (!plot || !visible.length) return;
    const position = event.clientX - canvas.getBoundingClientRect().left;
    let nearest = 0;
    for (let index = 1; index < visible.length; index++) {
      if (Math.abs(plot.x(visible[index][0]) - position) >=
          Math.abs(plot.x(visible[nearest][0]) - position)) break;
      nearest = index;
    }
    showPoint(nearest);
    draw();
  }
  canvas.addEventListener('pointermove', inspectPoint);
  canvas.addEventListener('pointerdown', inspectPoint);
  function clearPoint() {
    showPoint(-1);
    draw();
  }
  canvas.addEventListener('pointerleave', clearPoint);
  canvas.addEventListener('blur', clearPoint);
  canvas.addEventListener('keydown', event => {
    if (!plot || !visible.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1 :
      selected + (event.key === 'ArrowRight' ? 1 : -1);
    showPoint(Math.max(0, Math.min(visible.length - 1, next)), true);
    draw();
  });
  const observer = new ResizeObserver(() => {
    if (!wrap.hidden && !page.hidden && wrap.clientWidth) render();
  });
  observer.observe(wrap);

  return {
    show(entries) {
      series = entries.filter(entry => entry.points.length)
        .sort((a, b) => metricOrder[a.id] - metricOrder[b.id]);
      section.hidden = wrap.hidden = help.hidden = !series.length;
      metric.replaceChildren(...series.map(entry => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'quiet';
        button.dataset.metric = entry.id;
        button.textContent = entry.label;
        return button;
      }));
      if (!metricChosen || !series.some(entry => entry.id === selectedMetric)) selectedMetric = series[0]?.id ?? '';
      if (series.length) render();
    },
    reset() {
      series = [];
      visible = [];
      plot = undefined;
      section.hidden = wrap.hidden = true;
      selectedMetric = '';
      metricChosen = false;
      selectedRange = 'all';
      log.checked = false;
      showPoint(-1);
      announcement.value = '';
      metric.replaceChildren();
    }
  };
}
