const FALLBACK_RATE = 0.04;

export const dynamic = 'force-dynamic';

export async function GET() {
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
      rate: FALLBACK_RATE,
      percent: FALLBACK_RATE * 100,
      date: null,
      source: '4% fallback',
      isFallback: true,
    }, {
      headers: { 'Cache-Control': 'public, s-maxage=300' },
    });
  }
}
