import { describe, expect, it } from 'vitest';
import { evaluatePortfolio, optimizePortfolio } from './optimizer.js';

const diagonal = entries => entries.map((value, i) => entries.map((_, j) => i === j ? value : 0));

function checkWeights({ weights }) {
  expect(weights.reduce((sum, w) => sum + w, 0)).toBeCloseTo(1, 9);
  expect(Math.min(...weights)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...weights)).toBeLessThanOrEqual(0.7);
}

describe('constrained portfolio optimization', () => {
  it('finds the analytic minimum variance and tangency portfolios independently of chart resolution', () => {
    const mu = [0.095, 0.13];
    const covariance = diagonal([0.04, 0.06]);
    const { frontier, minVol, maxSharpe } = optimizePortfolio(mu, covariance, 0.03);
    expect(minVol.weights[0]).toBeCloseTo(0.6, 9);
    // The unconstrained tangency weights are proportional to excess return / variance.
    expect(maxSharpe.weights[0]).toBeCloseTo((0.065 / 0.04) / (0.065 / 0.04 + 0.10 / 0.06), 9);
    expect(frontier.at(-1).weights[1]).toBeCloseTo(0.7, 9);
    expect(frontier.length).toBeGreaterThan(10);
    for (const [index, p] of frontier.entries()) {
      checkWeights(p);
      if (index === 0) continue;
      expect(p.annualReturn).toBeGreaterThan(frontier[index - 1].annualReturn);
      expect(p.volatility).toBeGreaterThan(frontier[index - 1].volatility);
    }
  });

  it('beats or matches every whole-percentage allocation for both presets and the frontier', () => {
    const mu = [0.13, 0.09, 0.03];
    const covariance = [[0.04, 0.036, -0.002], [0.036, 0.05, 0.001], [-0.002, 0.001, 0.0016]];
    const rf = 0.04;
    const { frontier, minVol, maxSharpe } = optimizePortfolio(mu, covariance, rf);
    expect(minVol.weights[2]).toBeCloseTo(0.7, 9);
    expect(minVol.weights[1]).toBeCloseTo(0, 9);
    let largestGap = 0;
    for (let i = 0; i <= 70; i++) {
      for (let j = Math.max(0, 30 - i); j <= Math.min(70, 100 - i); j++) {
        const a = i / 100, b = j / 100, c = (100 - i - j) / 100;
        const mean = 0.13 * a + 0.09 * b + 0.03 * c;
        const risk = Math.sqrt(0.04 * a*a + 0.05 * b*b + 0.0016 * c*c + 0.072 * a*b - 0.004 * a*c + 0.002 * b*c);
        largestGap = Math.max(largestGap, minVol.volatility - risk, (mean - rf) / risk - maxSharpe.sharpe);
        for (const p of frontier) {
          if (p.annualReturn <= mean + 1e-12) largestGap = Math.max(largestGap, p.volatility - risk);
        }
      }
    }
    expect(largestGap).toBeLessThan(1e-9);
  });

  it('optimizes excess-return Sharpe separately from total-return risk', () => {
    const mu = [0.08, 0.08];
    const covariance = diagonal([0.03, 0.06]);
    const excess = diagonal([0.06, 0.03]);
    const { minVol, maxSharpe } = optimizePortfolio(mu, covariance, 0.02, excess);
    expect(minVol.weights[0]).toBeCloseTo(2 / 3, 9);
    expect(maxSharpe.weights[0]).toBeCloseTo(1 / 3, 9);
    expect(maxSharpe.sharpe).toBeCloseTo(0.06 / Math.sqrt(0.02), 9);
    expect(maxSharpe.volatility).toBeCloseTo(Math.sqrt(0.03), 9);
  });

  it('can maximize an all-negative Sharpe outside the efficient branch', () => {
    const { maxSharpe, minVol } = optimizePortfolio([0, 0], diagonal([0.01, 0.16]), 0.04);
    expect(maxSharpe.sharpe).toBeLessThan(0);
    expect(maxSharpe.sharpe).toBeGreaterThan(minVol.sharpe);
    expect(maxSharpe.weights[1]).toBeCloseTo(0.7, 9);
  });

  it('retains the frontier if Treasury data are unavailable', () => {
    const result = optimizePortfolio([0.08, 0.05], diagonal([0.04, 0.02]), null, null);
    expect(result.maxSharpe).toBeNull();
    expect(result.minVol.sharpe).toBeNull();
    expect(result.frontier.length).toBeGreaterThan(10);
  });

  it('handles duplicate assets, perfect hedges and entirely flat series', () => {
    const same = optimizePortfolio([0.1, 0.1], [[0.04, 0.04], [0.04, 0.04]], 0.03);
    expect(same.frontier).toHaveLength(1);
    expect(same.minVol.volatility).toBeCloseTo(0.2, 9);
    expect(same.maxSharpe.sharpe).toBeCloseTo(0.35, 9);
    const hedge = optimizePortfolio([0.1, 0.1], [[0.04, -0.04], [-0.04, 0.04]], 0.03);
    expect(hedge.minVol.volatility).toBe(0);
    expect(hedge.maxSharpe).toBeNull();
    const flat = optimizePortfolio([0, 0], diagonal([0, 0]), 0.03);
    expect(flat.minVol.sharpe).toBeNull();
    expect(flat.maxSharpe).toBeNull();
    expect(evaluatePortfolio([0.1, 0.2], diagonal([0.1, 0.2]), null, [0.5, 0.5]).sharpe).toBeNull();
  });

  it('respects all constraints for ten assets', () => {
    const mu = Array.from({ length: 10 }, (_, i) => (i + 1) / 100);
    const { frontier, minVol, maxSharpe } = optimizePortfolio(mu, diagonal(mu), 0.04);
    for (const p of [...frontier, minVol, maxSharpe]) checkWeights(p);
    expect(frontier.at(-1).annualReturn).toBeCloseTo(0.097, 9);
  });
});
