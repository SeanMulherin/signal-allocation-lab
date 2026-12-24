'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Check,
  CircleAlert,
  Gauge,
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
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  adjustWeights, BILLS, calculateAssetMetrics, comparisonRows, fetchMarketSeries,
  formatCurrency, formatPercent, MARKET, portfolioInputs, priceWindow, securityMarketLine,
} from './analytics';
import { FORECAST_CLOSES, forecastPath, isContinuous, MIN_FORECAST_CLOSES } from './forecast';
import { evaluatePortfolio, optimizePortfolio } from './optimizer';

const COLORS = [
  '#166b52', '#cc5b3c', '#2867a0', '#c7952d', '#74538d',
  '#2e8580', '#b84f76', '#69713b', '#805f3d', '#4d6778',
];
const RANGES = ['1M', '3M', '1Y', '3Y', '5Y'];
const PRESETS = [
  { id: 'max-sharpe', label: 'Max Sharpe' },
  { id: 'min-vol', label: 'Min volatility' },
  { id: 'equal', label: 'Equal weight' },
];
const FORECAST_HORIZONS = [
  { id: '1w', label: '1 week' },
  { id: '1m', label: '1 month' },
  { id: '3m', label: '3 months' },
  { id: '5m', label: '5 months' },
  { id: '1y', label: '1 year' },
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

function FrontierDot({ cx, cy, fill, radius = 2 }) {
  return <circle cx={cx} cy={cy} r={radius} fill={fill} />;
}

function SmlTooltip({ active, payload }) {
  const point = payload?.find((item) => item.payload?.ticker)?.payload;
  if (!active || !point) return null;
  return (
    <div className="chart-tooltip sml-tooltip">
      <span>{point.ticker}</span>
      <strong>Beta <b>{point.beta.toFixed(2)}</b></strong>
      <strong>Realized return <b>{formatPercent(point.annualReturn)}</b></strong>
      <strong>CAPM return <b>{formatPercent(point.expectedReturn)}</b></strong>
      <em>{point.valuation}</em>
    </div>
  );
}

function App() {
  const [tickers, setTickers] = useState(['VOO', 'QQQ', 'BND']);
  const [activeTicker, setActiveTicker] = useState('VOO');
  const [range, setRange] = useState('1Y');
  const [normalized, setNormalized] = useState(true);
  const [tickerInput, setTickerInput] = useState('');
  const [inputError, setInputError] = useState('');
  const [history, setHistory] = useState({});
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [weights, setWeights] = useState([0.34, 0.33, 0.33]);
  const [forecastHorizon, setForecastHorizon] = useState('1m');

  // Only fetch on startup or explicit refresh. New symbols are verified
  // separately so a typo cannot change an existing portfolio.
  const [requested, setRequested] = useState(tickers);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    let current = true;
    const symbols = [...new Set([...requested, MARKET, BILLS])];
    Promise.all(symbols.map(async ticker => {
      try {
        return [ticker, await fetchMarketSeries(ticker, controller.signal)];
      } catch {
        return [ticker, []];
      }
    })).then(results => {
      clearTimeout(timeout);
      if (!current) return;
      setHistory(Object.fromEntries(results));
      setLoading(false);
    });
    return () => {
      current = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [requested, refreshKey]);

  function refresh() {
    setInputError('');
    setLoading(true);
    setHistory({});
    setRequested(tickers);
    setRefreshKey(key => key + 1);
  }

  const missing = [...new Set([...tickers, BILLS, MARKET])].filter(t => !history[t]?.length);
  const allLive = !loading && !missing.length;
  const seriesByTicker = useMemo(() => Object.fromEntries(
    tickers.map(t => [t, priceWindow(history[t], range)]),
  ), [history, tickers, range]);
  const chartRows = useMemo(
    () => comparisonRows(seriesByTicker, tickers, normalized),
    [seriesByTicker, tickers, normalized],
  );
  const assetMetrics = calculateAssetMetrics(seriesByTicker[activeTicker]);
  const inputs = useMemo(() => portfolioInputs(tickers.map(t => seriesByTicker[t]), history[BILLS]),
    [seriesByTicker, history, tickers]);
  const { expected, covariance, rf, excessCovariance } = inputs;
  const solutions = useMemo(() => expected
    ? optimizePortfolio(expected, covariance, rf, excessCovariance ?? covariance) : {},
    [expected, covariance, rf, excessCovariance]);
  const { frontier = [], minVol, maxSharpe } = solutions;
  const portfolio = expected && evaluatePortfolio(expected, covariance, rf, weights, excessCovariance ?? covariance);
  const analysis = useMemo(() => Object.fromEntries([
    ...[...new Set([...tickers, MARKET])].map(t => [t, priceWindow(history[t], '5Y')]),
    [BILLS, history[BILLS]],
  ]), [history, tickers]);
  const sml = useMemo(() => securityMarketLine(analysis, tickers, weights), [analysis, tickers, weights]);
  const smlChartRows = [...sml.line, ...sml.points].sort((a, b) => a.beta - b.beta);
  const forecastSeries = history[activeTicker];
  const continuous = isContinuous(forecastSeries);
  const forecastRows = useMemo(() => (
    forecastPath(forecastSeries, forecastHorizon, continuous).map(row => ({
      ...row, interval: row.lower ? [row.lower, row.upper] : undefined,
    }))
  ), [forecastSeries, forecastHorizon, continuous]);
  const latestForecast = forecastRows.at(-1);

  async function addTicker(event) {
    event.preventDefault();
    if (checking || loading) return;
    const ticker = tickerInput.trim().toUpperCase();
    if (!/^[A-Z0-9.^=-]{1,12}$/.test(ticker) || ticker === BILLS) {
      setInputError('Enter a price ticker such as AAPL, VOO, or BTC-USD.');
      return;
    }
    if (tickers.includes(ticker)) {
      setInputError(`${ticker} is already in the comparison.`);
      return;
    }
    if (tickers.length >= 10) {
      setInputError('Compare up to ten assets at a time.');
      return;
    }
    setChecking(true);
    setInputError('');
    try {
      const rows = await fetchMarketSeries(ticker, AbortSignal.timeout(60000));
      setHistory(current => ({ ...current, [ticker]: rows }));
      setWeights(adjustWeights([...weights, 0], tickers.length, 1 / (tickers.length + 1)));
      setTickers([...tickers, ticker]);
      setActiveTicker(ticker);
      setTickerInput('');
    } catch {
      setInputError(`I couldn't retrieve enough market history for ${ticker}. Check the symbol or try again later.`);
    } finally {
      setChecking(false);
    }
  }

  function removeTicker(ticker) {
    if (tickers.length <= 2) {
      setInputError('Keep at least two assets for portfolio analysis.');
      return;
    }
    const next = tickers.filter(t => t !== ticker);
    const retained = weights.filter((_, i) => tickers[i] !== ticker);
    // Redistribute the removed position using an extra zero-weight slot.
    setWeights(adjustWeights([...retained, 0], retained.length, 0).slice(0, -1));
    setTickers(next);
    if (ticker === activeTicker) setActiveTicker(next[0]);
    setInputError('');
  }

  function applyPreset(preset) {
    if (preset === 'equal') setWeights(tickers.map(() => 1 / tickers.length));
    else setWeights((preset === 'min-vol' ? minVol : maxSharpe).weights);
  }

  const priceDirection = (assetMetrics?.totalReturn || 0) >= 0;

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="nav-container">
          <div className="site-logo">
            <a href="https://seanmulherin.github.io/">SM</a>
          </div>
          <nav className="main-nav" aria-label="Main navigation">
            <ul className="nav-list">
              <li><a href="https://seanmulherin.github.io/apps.html">Apps</a></li>
              <li><a href="https://seanmulherin.github.io/papers.html">Scholarship</a></li>
              <li><a href="https://seanmulherin.github.io/lectures.html">Teachings</a></li>
              <li><a href="https://seanmulherin.github.io/resume.html">CV</a></li>
            </ul>
          </nav>
        </div>
      </header>

      <main>
        <section className="intro-band" aria-label="About the lab">
          <div className="intro-copy">
            <p>Here, I provide tools operating at the confluence of statistics and finance. I use Yahoo Finance for market prices and historical 13-week Treasury bill rates as a proxy for the risk-free rate. Volatility varies materially by asset, so this workspace is best used to complement, test, or contradict your own investment thesis.</p>
            <p>Enter two to ten U.S. ticker symbols or dollar-denominated cryptocurrencies, choose a time window, and compare their performance. Say you’re interested in how VOO did last month. Selecting 1M changes the chart and portfolio estimates, but I still use up to 126 recent closing prices for the projection.</p>
            <p>For each return along the efficient frontier, I find the least volatile allocation, limiting any one asset to 70% of the portfolio. You can also maximize the <a href="https://www.investopedia.com/terms/s/sharperatio.asp" target="_blank" rel="noreferrer">Sharpe ratio</a> or adjust the weights yourself. The <a href="https://www.investopedia.com/terms/s/sml.asp" target="_blank" rel="noreferrer">Security Market Line</a> below compares what each asset and your portfolio earned with what the Capital Asset Pricing Model (CAPM) would imply given their exposure to the market.</p>
          </div>
        </section>

        <section className="workspace-head" aria-label="Asset input">
          <div className="market-status-controls">
            <span className={`feed-status ${allLive ? 'is-live' : ''}`}>
              <i />{loading ? 'Connecting' : allLive ? 'Market data loaded' : 'Incomplete data'}
            </span>
            <button className="icon-button" type="button" onClick={refresh} disabled={loading || checking} title="Refresh market data" aria-label="Refresh market data">
              <RefreshCw size={18} />
            </button>
          </div>
          <form className="ticker-search" onSubmit={addTicker}>
            <Search size={18} aria-hidden="true" />
            <input disabled={checking} value={tickerInput} onChange={(event) => setTickerInput(event.target.value)} placeholder="Add ticker" aria-label="Add ticker symbol" />
            <button type="submit" disabled={loading || checking}>{checking ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}Add</button>
          </form>
        </section>

        {inputError && <div className="inline-alert" role="alert"><CircleAlert size={17} />{inputError}</div>}

        {!loading && missing.length > 0 && <div className="inline-alert" role="alert"><CircleAlert size={17} />Market history unavailable for {missing.join(', ')}. Refresh to retry. Calculations that require these data are unavailable.</div>}

        <section className="ticker-strip" aria-label="Compared assets">
          {tickers.map((ticker, index) => (
            <div className={`ticker-chip ${activeTicker === ticker ? 'is-active' : ''}`} key={ticker} style={{ '--ticker-color': COLORS[index] }}>
              <button type="button" onClick={() => setActiveTicker(ticker)}>
                <i />{ticker}
                <span>{formatCurrency(seriesByTicker[ticker]?.at(-1)?.close)}</span>
              </button>
              <button type="button" className="remove-ticker" disabled={checking || loading} onClick={() => removeTicker(ticker)} aria-label={`Remove ${ticker}`} title={`Remove ${ticker}`}><Trash2 size={14} /></button>
            </div>
          ))}
        </section>

        <section className="metric-grid" aria-label={`${activeTicker} summary metrics`}>
          <MetricCard label="Latest price" value={formatCurrency(assetMetrics?.last)} detail={`${activeTicker} · ${seriesByTicker[activeTicker]?.length ? shortDate(seriesByTicker[activeTicker].at(-1).date) : range}`} icon={BarChart3} />
          <MetricCard label="Window return" value={formatPercent(assetMetrics?.totalReturn)} detail={assetMetrics ? `Since ${shortDate(seriesByTicker[activeTicker][0].date)}` : 'Window start unavailable'} tone={priceDirection ? 'positive' : 'negative'} icon={priceDirection ? ArrowUpRight : ArrowDownRight} />
          <MetricCard label="Annualized volatility" value={formatPercent(assetMetrics?.annualVolatility)} detail={assetMetrics ? `Daily log returns · ${assetMetrics.days} days` : "Daily log returns"} tone="warning" icon={Activity} />
          <MetricCard label="Maximum drawdown" value={formatPercent(assetMetrics?.maxDrawdown)} detail="Largest peak-to-trough decline" tone="negative" icon={Gauge} />
        </section>

        <section className="tool-band">
          <div className="section-heading">
            <div><span>01 · MARKET COMPARISON</span><h2>Price performance</h2></div>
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
            <span><ShieldCheck size={16} />Adjusted closes when available · Prices assumed to be in USD</span>
            <span>Indexed mode rebases every series to 100 at its first observation</span>
          </div>
        </section>

        <section className="portfolio-section">
          <div className="section-heading">
            <div><span>02 · PORTFOLIO LAB</span><h2>Allocation and efficient frontier</h2></div>
            <div className="preset-controls">
              {PRESETS.map((preset) => <button type="button" key={preset.id} disabled={(preset.id === 'max-sharpe' && !maxSharpe) || (preset.id === 'min-vol' && !minVol)} onClick={() => applyPreset(preset.id)}>{preset.id === 'max-sharpe' && <Sparkles size={15} />}{preset.label}</button>)}
            </div>
          </div>

          <div className="portfolio-layout">
            <div className="allocation-panel">
              <div className="allocation-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={tickers.map((ticker, index) => ({ ticker, value: weights[index] }))} dataKey="value" nameKey="ticker" innerRadius="62%" outerRadius="86%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                      {tickers.map((ticker, index) => <Cell key={ticker} fill={COLORS[index]} />)}
                    </Pie>
                    <Tooltip formatter={(value) => formatPercent(value)} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="allocation-center"><strong>{portfolio?.sharpe?.toFixed(2) ?? '—'}</strong><span>Sharpe</span></div>
              </div>
              <div className="weight-controls">
                {tickers.map((ticker, index) => (
                  <label key={ticker}>
                    <span><i style={{ background: COLORS[index] }} />{ticker}<b>{formatPercent(weights[index])}</b></span>
                    <input type="range" min={tickers.length === 2 ? 30 : 0} max="70" step="0.1" value={weights[index] * 100} onChange={event => setWeights(adjustWeights(weights, index, Number(event.target.value) / 100))} />
                  </label>
                ))}
                <p>Weights add up to 100% before rounding. I assume you rebalance at each shared close, with no trading costs. Expected return is the annualized average of simple returns over the selected window.</p>
                {inputs.dates && <p>{inputs.dates.length - 1} returns · {inputs.days} periods per year. The Sharpe ratio uses the mean and standard deviation of excess returns.</p>}
                {portfolio && !maxSharpe && <p>Sharpe unavailable. Check the Treasury history and variation in excess returns.</p>}
              </div>
            </div>

            <div className="frontier-panel">
              <div className="frontier-metrics">
                <div><span>Expected return</span><strong>{formatPercent(portfolio?.annualReturn)}</strong></div>
                <div><span>Volatility</span><strong>{formatPercent(portfolio?.volatility)}</strong></div>
                <div><span>Risk-free rate</span><strong>{formatPercent(rf)}</strong></div>
              </div>
              <div className="chart-frame frontier-chart">
                {portfolio ? <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 16, right: 20, bottom: 8, left: 2 }}>
                    <CartesianGrid stroke="#e5e0d6" />
                    <XAxis type="number" dataKey="volatility" name="Volatility" domain={["auto", "auto"]} tickFormatter={(value) => formatPercent(value, 0)} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} />
                    <YAxis type="number" dataKey="annualReturn" name="Expected return" domain={["auto", "auto"]} tickFormatter={(value) => formatPercent(value, 0)} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} width={52} />
                    <Tooltip cursor={{ strokeDasharray: '4 4' }} formatter={(value, name) => [formatPercent(value), name]} />
                    <Scatter data={frontier} name="Efficient frontier" fill="#9dada4" line shape={<FrontierDot />} isAnimationActive={false} />
                    {maxSharpe && <Scatter data={[maxSharpe]} name="Max Sharpe" fill="#cc5b3c" shape={<FrontierDot radius={7} />} isAnimationActive={false} />}
                    <Scatter data={[portfolio]} name="Current allocation" fill="#166b52" shape={<FrontierDot radius={5} />} isAnimationActive={false} />
                  </ScatterChart>
                </ResponsiveContainer> : <div className="unavailable-state"><span>{loading ? 'Loading market history' : inputs.error}</span></div>}
              </div>
              <div className="frontier-legend"><span><i className="current" />Current allocation</span>{maxSharpe && <span><i className="optimal" />Max Sharpe</span>}<span><i className="efficient" />Efficient frontier</span></div>
            </div>
          </div>
        </section>

        <section className="sml-section">
          <div className="section-heading">
            <div><span>03 · MARKET PRICING</span><h2>Security Market Line and beta</h2></div>
            <div className="analysis-source">
              <i className={sml.available ? 'is-live' : ''} />
              {sml.available ? `${shortDate(sml.dates[0])} – ${shortDate(sml.dates.at(-1))}` : loading ? 'Connecting' : 'Insufficient data'}
            </div>
          </div>
          <div className="sml-layout">
            <div className="chart-frame sml-chart" aria-label="Security Market Line with asset and portfolio beta coefficients">
              {loading ? <div className="loading-state"><LoaderCircle className="spin" />Estimating beta coefficients</div> : sml.available ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={smlChartRows} margin={{ top: 34, right: 28, bottom: 14, left: 4 }}>
                    <CartesianGrid stroke="#e5e0d6" />
                    <XAxis type="number" dataKey="beta" name="Beta" tickFormatter={value => value.toFixed(2)} domain={['dataMin', 'dataMax']} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} label={{ value: 'Beta coefficient', position: 'insideBottom', offset: -8, fill: '#766f65', fontSize: 11 }} />
                    <YAxis type="number" name="Annualized return" domain={["auto", "auto"]} tickFormatter={(value) => formatPercent(value, 0)} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} width={58} />
                    <Tooltip content={<SmlTooltip />} />
                    <Line type="linear" dataKey="smlReturn" name="Security Market Line" stroke="#2867a0" strokeWidth={2.4} dot={false} connectNulls isAnimationActive={false} />
                    <Scatter dataKey="annualReturn" name="Assets" fill="#166b52" stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                      {smlChartRows.map((row, i) => <Cell key={i} fill={row.ticker === 'Portfolio' ? '#cc5b3c' : '#166b52'} />)}
                      <LabelList dataKey="ticker" position="top" fill="#252621" fontSize={11} />
                    </Scatter>
                  </ComposedChart>
                </ResponsiveContainer>
              ) : <div className="unavailable-state"><CircleAlert size={20} /><strong>SML unavailable</strong><span>{sml.note}</span></div>}
            </div>
            <aside className="sml-brief">
              <div><span>Market proxy</span><strong>S&amp;P 500</strong><small>Total Return Index · ^SP500TR</small></div>
              <div><span>Market return</span><strong>{formatPercent(sml.marketAnnualReturn)}</strong><small>Annualized over {sml.dates ? sml.dates.length - 1 : '—'} shared returns</small></div>
              <div><span>Risk-free input</span><strong>{formatPercent(sml.rf)}</strong><small>13-week Treasury bills · ^IRX · Annualized mean</small></div>
              <div className="sml-assets">
                <span>Estimated beta</span>
                {sml.points?.map((point) => <small key={point.ticker}><b>{point.ticker}</b><strong>{point.beta.toFixed(2)}</strong></small>)}
              </div>
              {sml.available && <p>{sml.note}</p>}
              <p>I estimate beta from daily excess returns over up to five years. A point above the line alone doesn’t establish mispricing or predict future alpha.</p>
            </aside>
          </div>
        </section>

        <section className="forecast-section">
          <div className="section-heading">
            <div><span>04 · PROJECTION</span><h2>{activeTicker} forecast</h2></div>
            <div className="segmented" aria-label="Forecast horizon">
              {FORECAST_HORIZONS.map((horizon) => (
                <button type="button" key={horizon.id} className={forecastHorizon === horizon.id ? 'is-selected' : ''} onClick={() => setForecastHorizon(horizon.id)}>{horizon.label}</button>
              ))}
            </div>
          </div>
          <div className="forecast-layout">
            <div className="chart-frame forecast-chart">
              {latestForecast ? <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={forecastRows} margin={{ top: 18, right: 16, bottom: 4, left: 2 }}>
                  <CartesianGrid stroke="#e5e0d6" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(value) => axisDate(value, ['5m', '1y'].includes(forecastHorizon) ? '5Y' : '3M')} minTickGap={42} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} />
                  <YAxis domain={['auto', 'auto']} width={62} tickFormatter={(value) => `$${Number(value).toFixed(0)}`} axisLine={false} tickLine={false} tick={{ fill: '#766f65', fontSize: 11 }} />
                  <Tooltip labelFormatter={shortDate} formatter={(value, name) => [Array.isArray(value) ? value.map(formatCurrency).join(' to ') : formatCurrency(value), name]} />
                  <Area dataKey="interval" name="90% interval" fill="#d8ded7" stroke="none" connectNulls isAnimationActive={false} />
                  <Line dataKey="observed" name="Observed" stroke="#262722" strokeWidth={2.2} dot={false} connectNulls isAnimationActive={false} />
                  <Line dataKey="forecast" name="Projected" stroke="#cc5b3c" strokeWidth={2.3} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer> : <div className="unavailable-state"><span>{loading ? 'Loading market history' : 'Projection unavailable'}</span></div>}
            </div>
            <aside className="forecast-brief">
              <div className="brief-icon"><TrendingUp size={22} /></div>
              <span>Median projected close</span>
              <strong>{formatCurrency(latestForecast?.forecast)}</strong>
              <p>{latestForecast ? `${shortDate(latestForecast.date)} · 90% interval ${formatCurrency(latestForecast.lower)} to ${formatCurrency(latestForecast.upper)}` : loading ? 'Loading prices…' : `A projection requires at least ${MIN_FORECAST_CLOSES} closing prices and a finite range.`}</p>
              {latestForecast && <div className="method-note"><Check size={16} /><span>I use the latest {Math.min(FORECAST_CLOSES, forecastSeries.length)} closes and assume independent, normally distributed log returns. The 90% prediction interval for each date accounts for uncertainty in the estimated trend and volatility.</span></div>}
              <div className="method-note"><CircleAlert size={16} /><span>{continuous ? 'Calendar days' : 'Scheduled U.S. trading days'} · The projection is an educational scenario. Actual returns may fall well outside this range.</span></div>
            </aside>
          </div>
        </section>

      </main>

      <footer>
        <span>Portfolio Optimization Tool · Sean Mulherin</span>
        <span>Market data may be delayed. For education only.</span>
      </footer>
    </div>
  );
}

export default App;
