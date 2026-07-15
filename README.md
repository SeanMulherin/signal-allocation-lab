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

Generate the Cloudflare/OpenNext package used by Sites with:

```bash
npm run build:sites
```

For an uploaded Sites archive, place the contents of `.open-next/` at the archive root and include `.openai/hosting.json`. Use `wrangler.sites.jsonc` as the root `wrangler.jsonc`.

The `/api/market` route requests adjusted daily history from Yahoo Finance. If the feed is unavailable, the client switches to clearly labeled deterministic demo data so the analytical controls remain usable.
