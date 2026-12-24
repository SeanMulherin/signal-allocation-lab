import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adjustWeights, alignedReturns, billReturns, BILLS, calculateAssetMetrics, comparisonRows,
  fetchMarketSeries, MARKET, portfolioInputs, priceWindow, securityMarketLine,
} from './analytics';
import { evaluatePortfolio } from './optimizer';

function history(n, close = i => 100 + Math.sin(i) + i / 20) {
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
    close: close(i),
  }));
}
const weekdays = data => data.filter(row => ![0, 6].includes(new Date(row.date).getUTCDay()));
const bills = history(500, i => i < 200 ? 3 : 5);

describe('market history', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('rejects unavailable, unrelated and incomplete data without substituting prices', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce(Response.json({ symbol: 'OTHER', rows: history(20) }))
      .mockResolvedValueOnce(Response.json({ symbol: 'BAD', rows: history(9) }))
      .mockResolvedValueOnce(Response.json({ symbol: 'BAD', rows: history(30, () => 0) }));
    vi.stubGlobal('fetch', fetch);
    for (let i = 0; i < 4; i++) await expect(fetchMarketSeries('BAD')).rejects.toThrow();
  });
  it('sorts and deduplicates data before calculating returns', async () => {
    const rows = history(20);
    vi.stubGlobal('fetch', async () => Response.json({ symbol: 'ABC', rows: [...rows, ...rows].reverse() }));
    expect(await fetchMarketSeries('ABC')).toEqual(rows);
  });
  it('handles leap years, end-of-month windows and limited history', () => {
    const data = history(91);
    expect(priceWindow(data, '1M')[0].date).toBe('2024-02-29');
    expect(priceWindow(data, '5Y')).toEqual(data);
    expect(priceWindow(weekdays(history(367)), '1Y')[0].date).toBe('2024-01-01');
  });
  it('rebases at the first price and measures drawdown from the running peak', () => {
    const rows = history(4, i => [50, 100, 70, 80][i]);
    expect(comparisonRows({ A: rows }, ['A'], true).map(r => r.A)).toEqual([100, 200, 140, 160]);
    const metrics = calculateAssetMetrics(rows);
    expect(metrics.maxDrawdown).toBeCloseTo(-0.3);
    expect(metrics.totalReturn).toBeCloseTo(0.6);
    expect(metrics.annualVolatility).toBeGreaterThan(0);
  });
});

describe('portfolio analytics', () => {
  it('calculates the same Friday-to-Monday return for crypto and an ETF', () => {
    const daily = history(8, i => 100 + i);
    const { returns } = alignedReturns([weekdays(daily), daily]);
    expect(returns[0]).toEqual(returns[1]);
    expect(returns[1].at(-1)).toBeCloseTo(107 / 104 - 1, 10);
  });
  it('uses 365 days for continuous data and 252 for shared exchange dates', () => {
    const daily = history(50);
    const stock = weekdays(daily);
    expect(calculateAssetMetrics(daily).days).toBe(365);
    expect(calculateAssetMetrics(stock).days).toBe(252);
    expect(portfolioInputs([daily, daily], bills).days).toBe(365);
    expect(portfolioInputs([stock, daily], bills).days).toBe(252);
  });
  it('breaks even with equal holdings moving +10% and -10%', () => {
    const pair = [1, -1].map(sign => history(30, i => i === 0 ? 100 : 100 + sign * 10));
    const { expected, covariance, rf, excessCovariance } = portfolioInputs(pair, history(30, () => 0));
    const result = evaluatePortfolio(expected, covariance, rf, [0.5, 0.5], excessCovariance);
    expect(result.annualReturn).toBeCloseTo(0, 12);
    expect(result.volatility).toBeCloseTo(0, 8);
    expect(result.sharpe).toBeNull();
  });
  it('accrues the previous bill quote over weekends without looking ahead', () => {
    const dates = ['2024-01-05', '2024-01-08', '2024-01-09'];
    const rates = history(10, i => i < 7 ? 4 : 6);
    const cash = billReturns(dates, rates);
    expect(cash[0]).toBeCloseTo((1 - 0.04 * 91 / 360) ** (-3 / 91) - 1, 14);
    expect(cash[1]).toBeCloseTo((1 - 0.06 * 91 / 360) ** (-1 / 91) - 1, 14);
    expect(billReturns(dates, rates.slice(7))).toBeNull();
    expect(billReturns(['2024-01-20', '2024-01-21'], rates)).toBeNull();
  });
  it('matches a direct computation of the annualized Sharpe from periodic excess returns', () => {
    const a = weekdays(history(360));
    const b = weekdays(history(360, i => 80 + Math.cos(i)));
    const m = portfolioInputs([a, b], bills);
    const cash = billReturns(m.dates, bills);
    const excess = cash.map((r, i) => 0.6 * a[i+1].close / a[i].close + 0.4 * b[i+1].close / b[i].close - 1 - r);
    const mean = excess.reduce((s, x) => s + x, 0) / excess.length;
    const variance = excess.reduce((s, x) => s + (x - mean) ** 2, 0) / (excess.length - 1);
    const result = evaluatePortfolio(m.expected, m.covariance, m.rf, [0.6, 0.4], m.excessCovariance);
    expect(result.sharpe).toBeCloseTo(mean * Math.sqrt(252 / variance), 10);
  });
  it('matches beta one and the SML for the benchmark on precisely the shared dates', () => {
    const market = weekdays(history(500));
    const data = { A: market, B: market.slice(40), [MARKET]: market, [BILLS]: bills };
    const sml = securityMarketLine(data, ['A', 'B'], [0.6, 0.4]);
    expect(sml.dates[0]).toEqual(market[40].date);
    for (const point of sml.points) {
      expect(point.beta).toBeCloseTo(1, 10);
      expect(point.valuation).toBe('On SML');
      expect(point.annualReturn).toBeCloseTo(sml.marketAnnualReturn, 10);
    }
  });
  it('withholds dependent calculations for incomplete histories', () => {
    const market = weekdays(history(500));
    const data = { A: market, B: market, [MARKET]: market };
    expect(securityMarketLine(data, ['A', 'B'], [0.5, 0.5]).available).toBe(false);
    expect(securityMarketLine({ ...data, B: market.slice(-252), [BILLS]: bills }, ['A', 'B'], [0.5, 0.5]).available).toBe(false);
    expect(portfolioInputs([market, []], bills).error).toBeTruthy();
    expect(portfolioInputs([market, market], []).rf).toBeNull();
  });
  it('remains fully invested and capped even if every slider is set to zero in turn', () => {
    for (let n = 2; n <= 10; n++) {
      let w = Array(n).fill(1 / n);
      for (const value of [0.7, 0, 0.1, 0]) {
        for (let i = 0; i < n; i++) {
          w = adjustWeights(w, i, value);
          expect(Math.min(...w)).toBeGreaterThanOrEqual(0);
          expect(Math.max(...w)).toBeLessThanOrEqual(0.7);
          expect(w.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
        }
      }
    }
  });
});
