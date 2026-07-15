# Signal & Allocation Lab

An interactive finance workspace for adjusted-price comparison, portfolio allocation analysis, deterministic efficient-frontier exploration, and transparent statistical projections.

## Development

```bash
npm install
npm run dev
```

Run verification with:

```bash
npm test
npm run build
npm audit
```

Check vinext compatibility and generate the Sites runtime package with:

```bash
npm run check:vinext
npm run build
```

The `/api/market` route requests adjusted daily history from Yahoo Finance. If the feed is unavailable, the client switches to clearly labeled deterministic demo data so the analytical controls remain usable.
