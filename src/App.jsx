'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BriefcaseBusiness,
  Check,
  CircleAlert,
  ExternalLink,
  Gauge,
  LineChart as LineChartIcon,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceDot,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  calculateAssetMetrics,
  comparisonRows,
  demoSeries,
  efficientFrontier,
  fetchMarketSeries,
  forecastPath,
  formatCurrency,
  formatPercent,
  optimizePreset,
  portfolioMoments,
} from './analytics';

const COLORS = ['#166b52', '#cc5b3c', '#2867a0', '#c7952d', '#74538d'];
const RANGES = ['1M', '3M', '1Y', '3Y', '5Y'];
const PRESETS = [
  { id: 'max-sharpe', label: 'Max Sharpe' },
  { id: 'min-vol', label: 'Min volatility' },
  { id: 'equal', label: 'Equal weight' },
];

function shortDate(value) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: '2-digit' }).format(new Date(`${value}T12:00:00`));
}

function axisDate(value, range) {
  const options = range === '3Y' || range === '5Y' ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat('en-US', options).format(new Date(`${value}T12:00:00`));
}

function PriceTooltip({ active, payload, label, normalized }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <span>{shortDate(label)}</span>
      {payload.filter((item) => Number.isFinite(item.value)).map((item) => (
        <strong key={item.dataKey} style={{ color: item.color }}>
          {item.dataKey} <b>{normalized ? `${Number(item.value).toFixed(1)}` : formatCurrency(item.value)}</b>
        </strong>
      ))}
    </div>
  );
}

function MetricCard({ label, value, detail, tone = 'neutral', icon: Icon }) {
  return (
    <article className={`metric-card metric-${tone}`}>
      <div className="metric-label"><Icon size={16} aria-hidden="true" />{label}</div>
      <strong>{value}</strong>
      <span>{detail}</span>
    </article>
  );
}

function App() {
  const [tickers, setTickers] = useState(['VOO', 'QQQ', 'BND']);
  const [activeTicker, setActiveTicker] = useState('VOO');
  const [range, setRange] = useState('1Y');
  const [normalized, setNormalized] = useState(true);
  const [tickerInput, setTickerInput] = useState('');
  const [inputError, setInputError] = useState('');
  const [seriesByTicker, setSeriesByTicker] = useState({});
  const [sourceByTicker, setSourceByTicker] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [weights, setWeights] = useState({ VOO: 34, QQQ: 33, BND: 33 });
  const [forecastHorizon, setForecastHorizon] = useState(21);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setLoading(true);

    Promise.all(tickers.map(async (ticker) => {
      try {
        const rows = await fetchMarketSeries(ticker, range, controller.signal);
        return [ticker, rows, 'live'];
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        return [ticker, demoSeries(ticker, range), 'demo'];
      }
    })).then((results) => {
      if (!current) return;
      setSeriesByTicker(Object.fromEntries(results.map(([ticker, rows]) => [ticker, rows])));
      setSourceByTicker(Object.fromEntries(results.map(([ticker, , source]) => [ticker, source])));
      setLoading(false);
    }).catch((error) => {
      if (error.name !== 'AbortError' && current) setLoading(false);
    });

    return () => {
      current = false;
      controller.abort();
    };
  }, [tickers, range, refreshKey]);

  useEffect(() => {
    setWeights((current) => {
      const equal = 100 / tickers.length;
      return Object.fromEntries(tickers.map((ticker) => [ticker, current[ticker] ?? equal]));
    });
    if (!tickers.includes(activeTicker)) setActiveTicker(tickers[0]);
  }, [tickers, activeTicker]);

  const chartRows = useMemo(
    () => comparisonRows(seriesByTicker, tickers, normalized),
    [seriesByTicker, tickers, normalized],
  );
  const activeSeries = seriesByTicker[activeTicker] || [];
  const assetMetrics = useMemo(() => calculateAssetMetrics(activeSeries), [activeSeries]);
  const normalizedWeights = useMemo(() => {
    const raw = tickers.map((ticker) => Math.max(Number(weights[ticker]) || 0, 0));
    const total = raw.reduce((sum, value) => sum + value, 0) || 1;
    return raw.map((value) => value / total);
  }, [tickers, weights]);
  const frontier = useMemo(
    () => efficientFrontier(seriesByTicker, tickers),
    [seriesByTicker, tickers],
  );
  const portfolio = useMemo(
    () => portfolioMoments(seriesByTicker, tickers, normalizedWeights),
    [seriesByTicker, tickers, normalizedWeights],
  );
  const forecastRows = useMemo(() => (
    forecastPath(activeSeries, forecastHorizon).map((row) => ({ ...row, interval: row.lower ? [row.lower, row.upper] : undefined }))
  ), [activeSeries, forecastHorizon]);
  const latestForecast = forecastRows.filter((row) => row.forecast).at(-1);
  const allLive = tickers.length > 0 && tickers.every((ticker) => sourceByTicker[ticker] === 'live');
  const bestFrontier = useMemo(() => (
    frontier.length ? [...frontier].sort((left, right) => right.sharpe - left.sharpe)[0] : null
  ), [frontier]);

  function addTicker(event) {
    event.preventDefault();
    const ticker = tickerInput.trim().toUpperCase();
    if (!/^[A-Z0-9.^=-]{1,12}$/.test(ticker)) {
      setInputError('Enter a valid ticker such as AAPL, VOO, or BTC-USD.');
      return;
    }
    if (tickers.includes(ticker)) {
      setInputError(`${ticker} is already in the comparison.`);
      return;
    }
    if (tickers.length >= 5) {
      setInputError('Compare up to five assets at a time.');
      return;
    }
    setTickers((current) => [...current, ticker]);
    setActiveTicker(ticker);
    setTickerInput('');
    setInputError('');
  }

  function removeTicker(ticker) {
    if (tickers.length <= 2) {
      setInputError('Keep at least two assets for portfolio analysis.');
      return;
    }
    setTickers((current) => current.filter((item) => item !== ticker));
    setInputError('');
  }

  function applyPreset(preset) {
    const optimized = optimizePreset(frontier, preset, tickers.length);
    setWeights(Object.fromEntries(tickers.map((ticker, index) => [ticker, Number((optimized[index] * 100).toFixed(1))])));
  }

  const priceDirection = (assetMetrics?.totalReturn || 0) >= 0;
  const portfolioTone = portfolio.sharpe >= 1 ? 'positive' : portfolio.sharpe < 0 ? 'negative' : 'neutral';

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="https://seanmulherin.github.io/" aria-label="Sean Mulherin portfolio">
          <span className="brand-mark"><LineChartIcon size={20} /></span>
          <span><b>Signal & Allocation</b><small>Quantitative market lab</small></span>
        </a>
        <div className="topbar-actions">
          <span className={`feed-status ${allLive ? 'is-live' : 'is-demo'}`}>
            <i />{loading ? 'Connecting' : allLive ? 'Live adjusted data' : 'Demo data active'}
          </span>
          <button className="icon-button" type="button" onClick={() => setRefreshKey((value) => value + 1)} title="Refresh market data" aria-label="Refresh market data">
            <RefreshCw size={18} />
          </button>
          <a className="portfolio-link" href="https://seanmulherin.github.io/">Portfolio <ExternalLink size={15} /></a>
        </div>
      </header>

      <main>
        <section className="workspace-head">
          <div>
            <p className="eyebrow">MARKET WORKSPACE</p>
            <h1>Compare signal. Build allocation.</h1>
            <p>Explore adjusted price history, risk, deterministic portfolio candidates, and a transparent statistical projection in one responsive workspace.</p>
          </div>
          <form className="ticker-search" onSubmit={addTicker}>
            <Search size={18} aria-hidden="true" />
            <input value={tickerInput} onChange={(event) => setTickerInput(event.target.value)} placeholder="Add ticker" aria-label="Add ticker symbol" />
            <button type="submit"><Plus size={16} />Add</button>
          </form>
        </section>

        {inputError && <div className="inline-alert" role="alert"><CircleAlert size={17} />{inputError}</div>}

        <section className="ticker-strip" aria-label="Compared assets">
          {tickers.map((ticker, index) => (
            <div className={`ticker-chip ${activeTicker === ticker ? 'is-active' : ''}`} key={ticker} style={{ '--ticker-color': COLORS[index] }}>
              <button type="button" onClick={() => setActiveTicker(ticker)}>
                <i />{ticker}
                <span>{formatCurrency(seriesByTicker[ticker]?.at(-1)?.close)}</span>
              </button>
              <button type="button" className="remove-ticker" onClick={() => removeTicker(ticker)} aria-label={`Remove ${ticker}`} title={`Remove ${ticker}`}><Trash2 size={14} /></button>
            </div>
          ))}
        </section>

        <section className="metric-grid" aria-label={`${activeTicker} summary metrics`}>
          <MetricCard label="Last adjusted price" value={formatCurrency(assetMetrics?.last)} detail={`${activeTicker} · ${range} window`} icon={BarChart3} />
          <MetricCard label="Window return" value={formatPercent(assetMetrics?.totalReturn)} detail={`${priceDirection ? 'Gained' : 'Lost'} since window start`} tone={priceDirection ? 'positive' : 'negative'} icon={priceDirection ? ArrowUpRight : ArrowDownRight} />
          <MetricCard label="Annualized volatility" value={formatPercent(assetMetrics?.annualVolatility)} detail="Daily log returns · 252 days" tone="warning" icon={Activity} />
          <MetricCard label="Maximum drawdown" value={formatPercent(assetMetrics?.maxDrawdown)} detail="Largest peak-to-trough decline" tone="negative" icon={Gauge} />
        </section>

        <section className="tool-band">
          <div className="section-heading">
            <div><span>01 · MARKET COMPARISON</span><h2>Adjusted price performance</h2></div>
            <div className="chart-controls">
              <div className="segmented" aria-label="Chart value mode">
                <button type="button" className={!normalized ? 'is-selected' : ''} onClick={() => setNormalized(false)}>Price</button>
                <button type="button" className={normalized ? 'is-selected' : ''} onClick={() => setNormalized(true)}>Indexed</button>
              </div>
              <div className="segmented" aria-label="Date range">
                {RANGES.map((item) => <button type="button" key={item} className={range === item ? 'is-selected' : ''} onClick={() => setRange(item)}>{item}</button>)}
              </div>
            </div>
          </div>

          <div className="chart-frame price-chart" aria-label="Interactive price comparison chart">
            {loading ? <div className="loading-state"><LoaderCircle className="spin" />Loading market history</div> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartRows} margin={{ top: 18, right: 14, bottom: 4, left: 4 }}>
                  <CartesianGrid stroke="#e5e0d6" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(value) => axisDate(value, range)} minTickGap={48} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} />
                  <YAxis domain={['auto', 'auto']} width={58} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} tickFormatter={(value) => normalized ? Number(value).toFixed(0) : `$${Number(value).toFixed(0)}`} />
                  <Tooltip content={<PriceTooltip normalized={normalized} />} />
                  <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  {tickers.map((ticker, index) => <Line key={ticker} type="monotone" dataKey={ticker} stroke={COLORS[index]} strokeWidth={activeTicker === ticker ? 2.8 : 1.8} dot={false} connectNulls activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="chart-caption">
            <span><ShieldCheck size={16} />Adjusted closes when the live feed is available</span>
            <span>Indexed mode rebases every series to 100 at its first observation</span>
          </div>
        </section>

        <section className="portfolio-section">
          <div className="section-heading">
            <div><span>02 · PORTFOLIO LAB</span><h2>Allocation and efficient frontier</h2></div>
            <div className="preset-controls">
              {PRESETS.map((preset) => <button type="button" key={preset.id} onClick={() => applyPreset(preset.id)}>{preset.id === 'max-sharpe' && <Sparkles size={15} />}{preset.label}</button>)}
            </div>
          </div>

          <div className="portfolio-layout">
            <div className="allocation-panel">
              <div className="allocation-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={tickers.map((ticker, index) => ({ ticker, value: normalizedWeights[index] }))} dataKey="value" nameKey="ticker" innerRadius="62%" outerRadius="86%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                      {tickers.map((ticker, index) => <Cell key={ticker} fill={COLORS[index]} />)}
                    </Pie>
                    <Tooltip formatter={(value) => formatPercent(value)} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="allocation-center"><strong>{portfolio.sharpe.toFixed(2)}</strong><span>Sharpe</span></div>
              </div>
              <div className="weight-controls">
                {tickers.map((ticker, index) => (
                  <label key={ticker}>
                    <span><i style={{ background: COLORS[index] }} />{ticker}<b>{formatPercent(normalizedWeights[index], 0)}</b></span>
                    <input type="range" min="0" max="70" step="1" value={weights[ticker] ?? 0} onChange={(event) => setWeights((current) => ({ ...current, [ticker]: event.target.value }))} />
                  </label>
                ))}
                <p>Slider inputs are normalized to 100%. Presets use aligned daily log returns, diagonal covariance shrinkage, and deterministic long-only candidates capped at 70% per asset.</p>
              </div>
            </div>

            <div className="frontier-panel">
              <div className="frontier-metrics">
                <div><span>Expected return</span><strong>{formatPercent(portfolio.annualReturn)}</strong></div>
                <div><span>Volatility</span><strong>{formatPercent(portfolio.volatility)}</strong></div>
                <div><span>Risk-free rate</span><strong>4.0%</strong></div>
              </div>
              <div className="chart-frame frontier-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 16, right: 20, bottom: 8, left: 2 }}>
                    <CartesianGrid stroke="#e5e0d6" />
                    <XAxis type="number" dataKey="volatility" name="Volatility" tickFormatter={(value) => formatPercent(value, 0)} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} />
                    <YAxis type="number" dataKey="annualReturn" name="Expected return" tickFormatter={(value) => formatPercent(value, 0)} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} width={52} />
                    <Tooltip cursor={{ strokeDasharray: '4 4' }} formatter={(value, name) => [formatPercent(value), name]} />
                    <Scatter data={frontier} fill="#9dada4" opacity={0.65} isAnimationActive={false} />
                    {bestFrontier && <ReferenceDot x={bestFrontier.volatility} y={bestFrontier.annualReturn} r={6} fill="#cc5b3c" stroke="#fff" strokeWidth={2} />}
                    <ReferenceDot x={portfolio.volatility} y={portfolio.annualReturn} r={7} fill="#166b52" stroke="#fff" strokeWidth={2} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <div className="frontier-legend"><span><i className="current" />Current allocation</span><span><i className="optimal" />Best sampled Sharpe</span></div>
            </div>
          </div>
        </section>

        <section className="forecast-section">
          <div className="section-heading">
            <div><span>03 · PROJECTION</span><h2>{activeTicker} statistical path</h2></div>
            <div className="segmented" aria-label="Forecast horizon">
              <button type="button" className={forecastHorizon === 21 ? 'is-selected' : ''} onClick={() => setForecastHorizon(21)}>1 month</button>
              <button type="button" className={forecastHorizon === 63 ? 'is-selected' : ''} onClick={() => setForecastHorizon(63)}>3 months</button>
            </div>
          </div>
          <div className="forecast-layout">
            <div className="chart-frame forecast-chart">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={forecastRows} margin={{ top: 18, right: 16, bottom: 4, left: 2 }}>
                  <CartesianGrid stroke="#e5e0d6" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(value) => axisDate(value, '3M')} minTickGap={42} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} />
                  <YAxis domain={['auto', 'auto']} width={62} tickFormatter={(value) => `$${Number(value).toFixed(0)}`} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} />
                  <Tooltip labelFormatter={shortDate} formatter={(value, name) => [formatCurrency(Array.isArray(value) ? value[1] : value), name]} />
                  <Area dataKey="interval" name="90% interval" fill="#d8ded7" stroke="none" connectNulls isAnimationActive={false} />
                  <Line dataKey="observed" name="Observed" stroke="#262722" strokeWidth={2.2} dot={false} connectNulls isAnimationActive={false} />
                  <Line dataKey="forecast" name="Projected" stroke="#cc5b3c" strokeWidth={2.3} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <aside className="forecast-brief">
              <div className="brief-icon"><TrendingUp size={22} /></div>
              <span>Median projected close</span>
              <strong>{formatCurrency(latestForecast?.forecast)}</strong>
              <p>{latestForecast ? `${shortDate(latestForecast.date)} · 90% interval ${formatCurrency(latestForecast.lower)} to ${formatCurrency(latestForecast.upper)}` : 'Waiting for sufficient price history.'}</p>
              <div className="method-note"><Check size={16} /><span>Log-return drift and observed volatility over the latest 126 trading sessions.</span></div>
              <div className="method-note"><CircleAlert size={16} /><span>Educational scenario, not a price target or financial advice.</span></div>
            </aside>
          </div>
        </section>

        <section className="methodology-band">
          <BriefcaseBusiness size={22} />
          <div><strong>What this improves</strong><p>Analysis stays on one screen, charts respond immediately, portfolio choices are inspectable, and fallback data is disclosed. The original Flask model remains the deeper server-side research tool; this companion is the faster exploratory workspace.</p></div>
        </section>
      </main>

      <footer>
        <span>Signal & Allocation Lab · Sean Mulherin</span>
        <span>Market data may be delayed. For education only.</span>
      </footer>
    </div>
  );
}

export default App;
