# Signal Allocation Lab

An interactive finance workspace for adjusted-price comparison, portfolio allocation analysis, deterministic efficient-frontier exploration, and transparent statistical projections.

## Public website

The frontend is published with GitHub Pages at:

https://seanmulherin.github.io/signal-allocation-lab/

GitHub Actions builds the React application from this repository. The browser requests market history and the risk-free rate from the independently hosted API at `https://web-app-housing.onrender.com/api/finance/market`; no ChatGPT Sites runtime or proxy is used.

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

The market endpoint requests adjusted daily history from Yahoo Finance and the DGS10 rate from the Federal Reserve Bank of St. Louis. If either feed is unavailable, the client retains the existing clearly labeled deterministic demo-data or 4% risk-free-rate fallback.
