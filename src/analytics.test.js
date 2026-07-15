import { describe, expect, it } from 'vitest';
import {
  alignedReturnMatrix,
  calculateAssetMetrics,
  comparisonRows,
  demoSeries,
  efficientFrontier,
  forecastPath,
  optimizePreset,
} from './analytics';

describe('finance analytics', () => {
  it('creates deterministic demo data', () => {
    expect(demoSeries('VOO', '1Y')).toEqual(demoSeries('VOO', '1Y'));
  });

  it('calculates finite asset metrics', () => {
    const metrics = calculateAssetMetrics(demoSeries('QQQ', '1Y'));
    expect(metrics.last).toBeGreaterThan(0);
    expect(Number.isFinite(metrics.annualVolatility)).toBe(true);
    expect(metrics.maxDrawdown).toBeLessThanOrEqual(0);
  });

  it('normalizes comparison data to 100', () => {
    const data = { VOO: [{ date: '2025-01-01', close: 50 }, { date: '2025-01-02', close: 55 }] };
    expect(comparisonRows(data, ['VOO'], true)[0].VOO).toBe(100);
  });

  it('generates repeatable frontier weights that sum to one', () => {
    const data = { VOO: demoSeries('VOO'), QQQ: demoSeries('QQQ'), BND: demoSeries('BND') };
    const first = efficientFrontier(data, ['VOO', 'QQQ', 'BND'], 40);
    const second = efficientFrontier(data, ['VOO', 'QQQ', 'BND'], 40);
    expect(first).toEqual(second);
    expect(first[0].weights.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1);
    expect(optimizePreset(first, 'max-sharpe', 3)).toHaveLength(3);
  });

  it('aligns portfolio returns by trading date', () => {
    const data = {
      VOO: [{ date: '2025-01-01', close: 100 }, { date: '2025-01-02', close: 101 }, { date: '2025-01-03', close: 102 }],
      BND: [{ date: '2025-01-01', close: 50 }, { date: '2025-01-03', close: 51 }],
    };
    const matrix = alignedReturnMatrix(data, ['VOO', 'BND']);
    expect(matrix).toHaveLength(2);
    expect(matrix[0]).toHaveLength(1);
    expect(matrix[1]).toHaveLength(1);
  });

  it('extends the observed series with a forecast horizon', () => {
    const path = forecastPath(demoSeries('AAPL'), 21);
    expect(path.filter((row) => row.forecast)).toHaveLength(21);
  });
});
