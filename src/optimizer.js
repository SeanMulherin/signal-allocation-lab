// Long only, fully invested. With a 70% limit at most one asset can be at the cap.
const CAP = 0.7;
const EPS = 1e-10;

function dot(a, b) {
  let result = 0;
  for (let i = 0; i < a.length; i++) result += a[i] * b[i];
  return result;
}

function deviation(matrix, weights) {
  const variance = matrix.reduce((sum, row, i) => sum + weights[i] * dot(row, weights), 0);
  // A perfect hedge can leave a positive round-off residue in w' C w.
  const tolerance = 16 * Number.EPSILON * matrix.reduce((sum, row, i) => sum + weights[i] * row[i], 0);
  return variance > tolerance ? Math.sqrt(variance) : 0;
}

export function evaluatePortfolio(expected, covariance, rf, weights, excessCovariance = covariance) {
  const annualReturn = dot(weights, expected);
  const volatility = deviation(covariance, weights);
  const excessVolatility = !excessCovariance ? 0 :
    excessCovariance === covariance ? volatility : deviation(excessCovariance, weights);
  const sharpe = Number.isFinite(rf) && excessVolatility > 1e-12 ? (annualReturn - rf) / excessVolatility : null;
  return { weights, annualReturn, volatility, sharpe };
}

// Eliminate the budget constraint by funding changes in the other free weights
// from one asset, p. Solve the resulting positive definite system with two
// right-hand sides for the minimum-variance weights and their return direction.
function faceLine(mu, matrix, free, fixed) {
  const [p, ...others] = free;
  const n = others.length;
  const base = mu.map(() => 0);
  const slope = mu.map(() => 0);
  if (fixed >= 0) base[fixed] = CAP;
  base[p] = fixed >= 0 ? 1 - CAP : 1;
  const rows = others.map(i => [
    ...others.map(j => matrix[i][j] - matrix[i][p] - matrix[p][j] + matrix[p][p]),
    dot(matrix[p], base) - dot(matrix[i], base),
    mu[i] - mu[p],
  ]);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const factor = rows[j][i] / rows[i][i];
      for (let k = i + 1; k < n + 2; k++) rows[j][k] -= factor * rows[i][k];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) {
      rows[i][n] -= rows[i][j] * base[others[j]];
      rows[i][n + 1] -= rows[i][j] * slope[others[j]];
    }
    base[others[i]] = rows[i][n] / rows[i][i];
    slope[others[i]] = rows[i][n + 1] / rows[i][i];
    base[p] -= base[others[i]];
    slope[p] -= slope[others[i]];
  }
  return { base, slope };
}

// Every constrained optimum is stationary on a face (including vertices).
// Enumerating all faces is practical for the lab's two to ten assets. Each
// face has a line of minimum-variance portfolios w(t) = base + t * slope.
function visitFaces(mu, covariance, visit) {
  const indices = mu.map((_, i) => i);
  // Resolve singular systems from duplicate or constant assets. All reported
  // statistics are evaluated against the original covariance matrices.
  const scale = Math.max(...indices.map(i => covariance[i][i])) || 1;
  const matrix = covariance.map((row, i) => row.map((v, j) => i === j ? v + scale * 1e-12 : v));
  for (let mask = 1; mask < 2 ** mu.length; mask++) {
    const free = indices.filter(i => mask & (1 << i));
    for (let fixed = -1; fixed < mu.length; fixed++) {
      if (fixed < 0 ? free.length === 1 : mask & (1 << fixed)) continue;
      const { base, slope } = faceLine(mu, matrix, free, fixed);
      let low = 0;
      let high = Infinity;
      for (const i of free) {
        if (slope[i] === 0) {
          if (base[i] < -EPS || base[i] > CAP + EPS) high = -1;
        } else {
          const t0 = -base[i] / slope[i];
          const t1 = (CAP - base[i]) / slope[i];
          low = Math.max(low, Math.min(t0, t1));
          high = Math.min(high, Math.max(t0, t1));
        }
      }
      if (high < low) continue;
      const at = t => base.map((w, i) => Math.min(CAP, Math.max(0, w + t * slope[i])));
      visit({ base, slope, low, high, at });
    }
  }
}

export function optimizePortfolio(expected, covariance, rf, excessCovariance = covariance) {
  const point = w => evaluatePortfolio(expected, covariance, rf, w, excessCovariance);
  const segments = [];
  let minVol = null;
  let highest = null;
  let maxSharpe = null;
  let unbounded = false;
  function considerSharpe({ base, low, high, at }) {
    if (!Number.isFinite(rf) || unbounded) return;
    // Along a face, return = r + t*q and variance = v + t²*q. The
    // tangency is at v/(r-rf) for positive excess. Otherwise the ratio
    // increases toward the upper endpoint. Vertices are included, which
    // also covers the case where every feasible excess return is negative.
    const excess = dot(expected, base) - rf;
    const variance = deviation(excessCovariance, base) ** 2;
    const t = excess > 0 ? Math.max(low, Math.min(high, variance / excess)) : high;
    const candidate = point(at(Number.isFinite(t) ? t : 0));
    // A positive excess with no risk makes the supremum unbounded.
    if (candidate.sharpe === null && candidate.annualReturn > rf + EPS) unbounded = true;
    if (candidate.sharpe !== null && (!maxSharpe || candidate.sharpe > maxSharpe.sharpe)) maxSharpe = candidate;
  }
  visitFaces(expected, covariance, face => {
    const { base, slope, low, high, at } = face;
    const start = point(at(low));
    const end = Number.isFinite(high) ? point(at(high)) : start;
    if (!minVol || start.volatility < minVol.volatility) minVol = start;
    if (!highest || end.annualReturn > highest.annualReturn + EPS ||
        (Math.abs(end.annualReturn - highest.annualReturn) <= EPS && end.volatility < highest.volatility)) highest = end;
    if (end.annualReturn > start.annualReturn + EPS) {
      segments.push({ from: start.annualReturn, to: end.annualReturn, r: dot(base, expected), q: dot(slope, expected), at });
    }
    if (excessCovariance === covariance) considerSharpe(face);
  });
  if (excessCovariance && excessCovariance !== covariance) visitFaces(expected, excessCovariance, considerSharpe);

  // Trace the efficient branch by solving for the least risk at each
  // target return. Neither optimization preset depends on chart resolution.
  const frontier = [minVol];
  const span = highest.annualReturn - minVol.annualReturn;
  if (span > EPS) {
    for (let i = 1; i < 64; i++) {
      const target = minVol.annualReturn + span * i / 64;
      let best = null;
      for (const { from, to, r, q, at } of segments) {
        if (target < from || target > to) continue;
        const candidate = point(at((target - r) / q));
        if (!best || candidate.volatility < best.volatility) best = candidate;
      }
      if (best) frontier.push(best);
    }
    frontier.push(highest);
  }
  // Coincident risks can occur with identical return series.
  const efficient = [];
  for (const p of frontier) {
    while (efficient.length && p.volatility <= efficient.at(-1).volatility + 1e-12) efficient.pop();
    efficient.push(p);
  }
  return { frontier: efficient, minVol: efficient[0], maxSharpe: unbounded ? null : maxSharpe };
}
