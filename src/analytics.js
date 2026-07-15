export const TRADING_DAYS = 252;
export const RISK_FREE_RATE = 0.04;

const RANGE_DAYS = {
  '1M': 32,
  '3M': 95,
  '1Y': 370,
  '3Y': 1100,
  '5Y': 1830,
};

export function rangeDays(range) {
  return RANGE_DAYS[range] || RANGE_DAYS['1Y'];
}

function hashSymbol(symbol) {
  return [...symbol].reduce((hash, character) => ((hash << 5) - hash + character.charCodeAt(0)) | 0, 17);
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random) {
  const first = Math.max(random(), Number.EPSILON);
  const second = random();
  return Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second);
}

export function demoSeries(symbol, range = '1Y') {
  const random = seededRandom(Math.abs(hashSymbol(symbol)) + rangeDays(range));
  const calendarDays = rangeDays(range);
  const drift = 0.00012 + (Math.abs(hashSymbol(symbol)) % 30) / 100000;
  const volatility = 0.007 + (Math.abs(hashSymbol(symbol)) % 45) / 10000;
  const startPrice = 55 + (Math.abs(hashSymbol(symbol)) % 390);
  const rows = [];
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - calendarDays);
  let price = startPrice;

  while (date <= new Date()) {
    if (date.getDay() !== 0 && date.getDay() !== 6) {
      const cycle = Math.sin(rows.length / 38) * 0.0008;
      price *= Math.exp(drift + cycle + volatility * gaussian(random));
      rows.push({ date: date.toISOString().slice(0, 10), close: Number(price.toFixed(4)) });
    }
    date.setDate(date.getDate() + 1);
  }

  return rows;
}

export async function fetchMarketSeries(symbol, range, signal) {
  const response = await fetch(`/api/market?symbol=${encodeURIComponent(symbol)}&range=${encodeURIComponent(range)}`, { signal });
  if (!response.ok) throw new Error(`Market feed returned ${response.status}.`);
  const payload = await response.json();
  const rows = payload?.rows || [];
  if (rows.length < 10) throw new Error('Not enough market history was returned.');
  return rows;
}

export function dailyReturns(series) {
  const returns = [];
  for (let index = 1; index < series.length; index += 1) {
    const previous = series[index - 1]?.close;
    const current = series[index]?.close;
    if (previous > 0 && current > 0) returns.push(Math.log(current / previous));
  }
  return returns;
}

export function mean(values) {
  if (!values.length) return 0;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

export function sampleVariance(values) {
  if (values.length < 2) return 0;
  const average = mean(values);
  return values.reduce((total, value) => total + (value - average) ** 2, 0) / (values.length - 1);
}

export function calculateAssetMetrics(series) {
  if (!series?.length) return null;
  const first = series[0].close;
  const last = series.at(-1).close;
  const returns = dailyReturns(series);
  const annualReturn = mean(returns) * TRADING_DAYS;
  const annualVolatility = Math.sqrt(sampleVariance(returns) * TRADING_DAYS);
  const totalReturn = last / first - 1;
  let peak = first;
  let maxDrawdown = 0;
  series.forEach(({ close }) => {
    peak = Math.max(peak, close);
    maxDrawdown = Math.min(maxDrawdown, close / peak - 1);
  });
  return {
    first,
    last,
    totalReturn,
    annualReturn,
    annualVolatility,
    maxDrawdown,
    sharpe: annualVolatility > 0 ? (annualReturn - RISK_FREE_RATE) / annualVolatility : 0,
  };
}

export function comparisonRows(seriesByTicker, tickers, normalized = false) {
  const dates = new Set();
  tickers.forEach((ticker) => seriesByTicker[ticker]?.forEach((row) => dates.add(row.date)));
  const lookups = Object.fromEntries(
    tickers.map((ticker) => [ticker, new Map((seriesByTicker[ticker] || []).map((row) => [row.date, row.close]))]),
  );
  const firstValues = Object.fromEntries(tickers.map((ticker) => [ticker, seriesByTicker[ticker]?.[0]?.close || 1]));
  return [...dates].sort().map((date) => {
    const row = { date };
    tickers.forEach((ticker) => {
      const value = lookups[ticker].get(date);
      if (Number.isFinite(value)) row[ticker] = normalized ? (value / firstValues[ticker]) * 100 : value;
    });
    return row;
  });
}

function covariance(left, right) {
  const length = Math.min(left.length, right.length);
  if (length < 2) return 0;
  const a = left.slice(-length);
  const b = right.slice(-length);
  const meanA = mean(a);
  const meanB = mean(b);
  let total = 0;
  for (let index = 0; index < length; index += 1) total += (a[index] - meanA) * (b[index] - meanB);
  return total / (length - 1);
}

function datedReturns(series) {
  const returns = new Map();
  for (let index = 1; index < series.length; index += 1) {
    const previous = series[index - 1];
    const current = series[index];
    if (previous?.close > 0 && current?.close > 0) {
      returns.set(current.date, Math.log(current.close / previous.close));
    }
  }
  return returns;
}

export function alignedReturnMatrix(seriesByTicker, tickers) {
  const maps = tickers.map((ticker) => datedReturns(seriesByTicker[ticker] || []));
  if (!maps.length) return [];
  const dates = [...maps[0].keys()].filter((date) => maps.every((returns) => returns.has(date))).sort();
  return maps.map((returns) => dates.map((date) => returns.get(date)));
}

export function portfolioMoments(seriesByTicker, tickers, weights) {
  const returns = alignedReturnMatrix(seriesByTicker, tickers);
  const expected = returns.map((values) => mean(values) * TRADING_DAYS);
  const covarianceMatrix = returns.map((left, leftIndex) => returns.map((right, rightIndex) => {
    const sampleCovariance = covariance(left, right);
    const shrinkage = leftIndex === rightIndex ? sampleCovariance : sampleCovariance * 0.75;
    return shrinkage * TRADING_DAYS;
  }));
  const annualReturn = expected.reduce((total, value, index) => total + value * weights[index], 0);
  let variance = 0;
  weights.forEach((leftWeight, leftIndex) => {
    weights.forEach((rightWeight, rightIndex) => {
      variance += leftWeight * rightWeight * covarianceMatrix[leftIndex][rightIndex];
    });
  });
  const volatility = Math.sqrt(Math.max(variance, 0));
  return {
    annualReturn,
    volatility,
    sharpe: volatility > 0 ? (annualReturn - RISK_FREE_RATE) / volatility : 0,
  };
}

function halton(index, base) {
  let fraction = 1;
  let result = 0;
  let current = index;
  while (current > 0) {
    fraction /= base;
    result += fraction * (current % base);
    current = Math.floor(current / base);
  }
  return result;
}

const PRIMES = [2, 3, 5, 7, 11];

export function efficientFrontier(seriesByTicker, tickers, count = 180) {
  if (tickers.length < 2) return [];
  const points = [];
  for (let index = 1; index <= count; index += 1) {
    const raw = tickers.map((_, assetIndex) => halton(index, PRIMES[assetIndex]));
    const total = raw.reduce((sum, value) => sum + value, 0);
    const weights = raw.map((value) => value / total);
    if (Math.max(...weights) > 0.7) continue;
    points.push({ ...portfolioMoments(seriesByTicker, tickers, weights), weights });
  }
  return points.sort((left, right) => left.volatility - right.volatility);
}

export function optimizePreset(frontier, preset, assetCount) {
  if (!frontier.length) return Array(assetCount).fill(1 / assetCount);
  if (preset === 'min-vol') return [...frontier].sort((a, b) => a.volatility - b.volatility)[0].weights;
  if (preset === 'max-sharpe') return [...frontier].sort((a, b) => b.sharpe - a.sharpe)[0].weights;
  return Array(assetCount).fill(1 / assetCount);
}

export function forecastPath(series, horizon = 21) {
  const source = series.slice(-126);
  if (source.length < 20) return [];
  const logPrices = source.map((row) => Math.log(row.close));
  const increments = logPrices.slice(1).map((value, index) => value - logPrices[index]);
  const drift = mean(increments);
  const sigma = Math.sqrt(sampleVariance(increments));
  const last = source.at(-1);
  const rows = source.slice(-45).map((row) => ({ date: row.date, observed: row.close }));
  const date = new Date(`${last.date}T12:00:00`);

  for (let step = 1; step <= horizon; step += 1) {
    do date.setDate(date.getDate() + 1); while (date.getDay() === 0 || date.getDay() === 6);
    const center = Math.exp(Math.log(last.close) + drift * step);
    const spread = 1.645 * sigma * Math.sqrt(step);
    rows.push({
      date: date.toISOString().slice(0, 10),
      forecast: center,
      lower: Math.exp(Math.log(last.close) + drift * step - spread),
      upper: Math.exp(Math.log(last.close) + drift * step + spread),
    });
  }
  return rows;
}

export function formatPercent(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

export function formatCurrency(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value);
}
