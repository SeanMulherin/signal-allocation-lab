import { isContinuous } from './forecast.js';

const MARKET_API_URL = typeof __MARKET_API_URL__ !== 'undefined' ? __MARKET_API_URL__ : '/api/market';
export const MARKET = '^SP500TR';
export const BILLS = '^IRX';
const DAY = 86400000;
const TRADING_DAYS = 252;

export async function fetchMarketSeries(symbol, signal) {
  const response = await fetch(`${MARKET_API_URL}?symbol=${encodeURIComponent(symbol)}&range=5Y`, { signal });
  if (!response.ok) throw new Error('Market history unavailable.');
  const { rows, symbol: returned } = await response.json();
  if (returned !== symbol || !Array.isArray(rows)) throw new Error('Invalid market response.');
  const byDate = new Map();
  for (const { date, close } of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        !Number.isFinite(close) || (symbol !== BILLS && close <= 0)) continue;
    byDate.set(date, close);
  }
  if (byDate.size < 10) throw new Error('Insufficient price history.');
  return [...byDate.keys()].sort().map(date => ({ date, close: byDate.get(date) }));
}

// Select a calendar window locally so all views share one price snapshot.
export function priceWindow(series, range) {
  if (!series?.length) return [];
  const months = { '1M': 1, '3M': 3, '1Y': 12, '3Y': 36, '5Y': 60 }[range];
  const start = new Date(series.at(-1).date);
  const day = start.getUTCDate();
  start.setUTCMonth(start.getUTCMonth() - months, 1);
  const endOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  start.setUTCDate(Math.min(day, endOfMonth.getUTCDate()));
  const iso = start.toISOString().slice(0, 10);
  const first = series.findLastIndex(row => row.date <= iso);
  return series.slice(Math.max(0, first));
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function covariance(left, right) {
  const a = mean(left);
  const b = mean(right);
  return left.reduce((sum, value, i) => sum + (value - a) * (right[i] - b), 0) / (left.length - 1);
}

export function calculateAssetMetrics(series) {
  if (!series || series.length < 3) return null;
  const first = series[0].close;
  const last = series.at(-1).close;
  const returns = series.slice(1).map(({ close }, i) => Math.log(close / series[i].close));
  const days = isContinuous(series) ? 365 : TRADING_DAYS;
  let peak = first;
  let maxDrawdown = 0;
  for (const { close } of series) {
    peak = Math.max(peak, close);
    maxDrawdown = Math.min(maxDrawdown, close / peak - 1);
  }
  return {
    first, last, days, maxDrawdown, totalReturn: last / first - 1,
    annualVolatility: Math.sqrt(covariance(returns, returns) * days),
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

// Intersect closes before differencing. A Monday observation must span the
// same dates for both assets even when only one traded over the weekend.
export function alignedReturns(series) {
  if (!series.length || series.some(rows => !rows?.length)) return { dates: [], returns: [] };
  const prices = series.map(rows => new Map(rows.map(row => [row.date, row.close])));
  const dates = [...prices[0].keys()].filter(date => prices.every(map => map.has(date))).sort();
  const returns = prices.map(map => dates.slice(1).map((date, i) => map.get(date) / map.get(dates[i]) - 1));
  return { dates, returns };
}

// ^IRX is a bank discount quote in percent. Use a 91-day bill and accrue
// the yield available at each interval's start over actual calendar days.
// https://www.treasurydirect.gov/marketable-securities/understanding-pricing/
export function billReturns(dates, bills) {
  let cursor = -1;
  const returns = [];
  for (let i = 0; i < dates.length - 1; i++) {
    while (bills?.[cursor + 1]?.date <= dates[i]) cursor++;
    const quote = bills?.[cursor];
    const start = Date.parse(dates[i]);
    if (!quote || start - Date.parse(quote.date) > 7 * DAY) return null;
    const days = (Date.parse(dates[i + 1]) - start) / DAY;
    const price = 1 - quote.close / 100 * 91 / 360;
    if (!(price > 0)) return null;
    returns.push(price ** (-days / 91) - 1);
  }
  return returns;
}

export function portfolioInputs(series, bills) {
  const { dates, returns } = alignedReturns(series);
  if (dates.length < 11) return { error: 'I need at least 10 returns over the same dates for every asset.' };
  const days = series.every(rows => isContinuous(rows)) ? 365 : TRADING_DAYS;
  const cash = billReturns(dates, bills);
  const matrix = vectors => vectors.map(a => vectors.map(b => covariance(a, b) * days));
  const excess = cash && returns.map(asset => asset.map((r, i) => r - cash[i]));
  return {
    expected: returns.map(asset => mean(asset) * days),
    covariance: matrix(returns),
    rf: cash ? mean(cash) * days : null,
    excessCovariance: excess && matrix(excess),
    days, dates,
  };
}

export function securityMarketLine(series, tickers, weights) {
  const unavailable = note => ({ available: false, points: [], line: [], note });
  const { dates, returns } = alignedReturns([...tickers.map(t => series[t]), series[MARKET]]);
  if (dates.length < 253) return unavailable('I need at least 252 returns on dates shared by all assets and the market.');
  const cash = billReturns(dates, series[BILLS]);
  if (!cash) return unavailable('Treasury bill history is incomplete for these dates.');
  const market = returns.pop();
  const marketExcess = market.map((r, i) => r - cash[i]);
  const variance = covariance(marketExcess, marketExcess);
  if (variance <= Number.EPSILON) return unavailable('Market returns have too little variation to estimate beta.');
  const marketAnnualReturn = mean(market) * TRADING_DAYS;
  const rf = mean(cash) * TRADING_DAYS;
  const expected = beta => rf + beta * (marketAnnualReturn - rf);
  const point = (ticker, values) => {
    const beta = covariance(values.map((r, i) => r - cash[i]), marketExcess) / variance;
    const annualReturn = mean(values) * TRADING_DAYS;
    const expectedReturn = expected(beta);
    const difference = annualReturn - expectedReturn;
    return { ticker, beta, annualReturn, expectedReturn,
      valuation: Math.abs(difference) < 1e-10 ? 'On SML' : difference > 0 ? 'Above SML' : 'Below SML' };
  };
  const assets = tickers.map((ticker, i) => point(ticker, returns[i]));
  const portfolio = point('Portfolio', market.map((_, i) => weights.reduce((sum, w, j) => sum + w * returns[j][i], 0)));
  const points = [...assets, portfolio];
  const betas = points.map(p => p.beta);
  const limits = [Math.min(0, ...betas) - 0.15, Math.max(1.25, ...betas) + 0.15];
  return {
    available: true, points, dates, rf, marketAnnualReturn,
    line: limits.map(beta => ({ beta, smlReturn: expected(beta) })),
    note: 'Points above the line earned more than their CAPM-implied return over this period. Points below it earned less.',
  };
}

// A slider specifies the actual portfolio percentage. Redistribute the
// balance pro rata, sharing any overflow among the remaining assets.
export function adjustWeights(weights, index, value) {
  const result = weights.map(() => 0);
  result[index] = Math.min(0.7, Math.max(weights.length === 2 ? 0.3 : 0, value));
  let remaining = 1 - result[index];
  let free = weights.map((_, i) => i).filter(i => i !== index);
  while (free.length) {
    const sum = free.reduce((s, i) => s + weights[i], 0);
    const share = i => sum > 0 ? remaining * weights[i] / sum : remaining / free.length;
    const capped = free.find(i => share(i) > 0.7);
    if (capped === undefined) {
      for (const i of free) result[i] = share(i);
      break;
    }
    result[capped] = 0.7;
    free = free.filter(i => i !== capped);
    remaining -= 0.7;
  }
  return result;
}

export function formatPercent(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

export function formatCurrency(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value);
}
