const RANGE_DAYS = {
  '1M': 32,
  '3M': 95,
  '1Y': 370,
  '3Y': 1100,
  '5Y': 1830,
};

export const dynamic = 'force-dynamic';

async function riskFreeResponse() {
  const fallbackRate = 0.04;
  try {
    const response = await fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10', {
      headers: { Accept: 'text/csv' },
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`FRED returned ${response.status}.`);

    const lines = (await response.text()).trim().split(/\r?\n/).slice(1).reverse();
    const latest = lines.map((line) => line.split(',')).find(([, value]) => Number.isFinite(Number(value)));
    if (!latest) throw new Error('FRED did not return a current observation.');

    const [date, percent] = latest;
    return Response.json({
      rate: Number(percent) / 100,
      percent: Number(percent),
      date,
      source: 'FRED DGS10',
      isFallback: false,
    }, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    });
  } catch (error) {
    return Response.json({
      rate: fallbackRate,
      percent: fallbackRate * 100,
      date: null,
      source: '4% fallback',
      isFallback: true,
    }, {
      headers: { 'Cache-Control': 'public, s-maxage=300' },
    });
  }
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  if (searchParams.get('kind') === 'riskfree') return riskFreeResponse();
  const symbol = (searchParams.get('symbol') || '').trim().toUpperCase();
  const range = searchParams.get('range') || '1Y';

  if (!/^[A-Z0-9.^=-]{1,12}$/.test(symbol)) {
    return Response.json({ error: 'Invalid ticker symbol.' }, { status: 400 });
  }

  const days = RANGE_DAYS[range];
  if (!days) return Response.json({ error: 'Invalid date range.' }, { status: 400 });

  const period2 = Math.floor(Date.now() / 1000);
  const period1 = period2 - days * 86400;
  const endpoint = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d&events=history&includeAdjustedClose=true`;

  try {
    const response = await fetch(endpoint, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 Signal-Allocation-Lab/1.0',
      },
      cache: 'no-store',
    });
    if (!response.ok) return Response.json({ error: `Upstream market feed returned ${response.status}.` }, { status: 502 });

    const payload = await response.json();
    const result = payload?.chart?.result?.[0];
    const closes = result?.indicators?.adjclose?.[0]?.adjclose || result?.indicators?.quote?.[0]?.close;
    if (!result?.timestamp?.length || !closes?.length) {
      return Response.json({ error: 'No adjusted price history was returned.' }, { status: 404 });
    }

    const rows = result.timestamp.flatMap((timestamp, index) => {
      const close = Number(closes[index]);
      if (!Number.isFinite(close) || close <= 0) return [];
      return [{ date: new Date(timestamp * 1000).toISOString().slice(0, 10), close }];
    });
    if (rows.length < 10) return Response.json({ error: 'Not enough market history was returned.' }, { status: 404 });

    return Response.json({ symbol, range, rows }, {
      headers: { 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=3600' },
    });
  } catch (error) {
    return Response.json({ error: 'The market feed is temporarily unavailable.' }, { status: 502 });
  }
}
