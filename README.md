# Signal Allocation Lab

An interactive finance workspace for price comparison, constrained portfolio optimization, market risk and statistical projections.

## Public website

The frontend is published with GitHub Pages at:

https://seanmulherin.github.io/signal-allocation-lab/

GitHub Actions builds the React application from this repository. The browser requests price and Treasury bill histories from the independently hosted API at `https://web-app-housing.onrender.com/api/finance/market`; no ChatGPT Sites runtime or proxy is used.

## Local development

```bash
npm install
npm run dev
```

To build the static files deployed to GitHub Pages:

```bash
npm run build:github
```

## Validation

```bash
npm test
npm run build:github
```

## Calculations

- The app requests up to five years of daily Yahoo Finance history per symbol. It uses adjusted closes where available and assumes USD prices. The API may supply unadjusted closes and does not report currency. Data can be delayed. Missing prices never trigger simulated quotes.
- The comparison window and allocation model use the selected calendar range. The lab aligns closing dates before computing simple returns. It assumes rebalancing at each shared close without fees, taxes or slippage. Averages and sample covariances use a factor of 252 for shared exchange sessions or 365 for continuous trading. The portfolio model uses sample covariance without shrinkage. Short windows can produce unstable estimates.
- Allocation is long only, fully invested and capped at 70% per asset. The solver enumerates feasible faces of the constrained weight set, solves for minimum variance at target returns and independently maximizes the annualized Sharpe ratio. Volatility uses portfolio returns. Sharpe uses the mean and sample standard deviation of periodic excess returns. The two denominators can differ, and the best Sharpe may fall off the frontier when all excess returns are negative.
- The risk-free proxy uses historical 13-week Treasury bill discount quotes (^IRX). The last quote on or before the start of each period is converted to a 91-day bill price and accrued over actual calendar days. Missing quotes older than a week disable dependent results. The Security Market Line uses the S&P 500 Total Return Index (^SP500TR) and the same dates for every asset, with at least 252 shared returns over up to five years. Shared dates do not guarantee identical closing times across markets.
- The projection uses the last 20 to 126 available closes independently of the comparison window. With n independent normal log returns, sample mean m and sample standard deviation s, the h-step log-price prediction is log(P) + h m, with a pointwise 90% margin of t(0.95, n−1) × s × sqrt(h + h²/n). Exponentiation gives a median and interval conditional on this model. Real returns can violate these assumptions. The calendar uses scheduled NYSE closures or seven days a week for histories containing both Saturdays and Sundays.
