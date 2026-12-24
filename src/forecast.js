const DAY = 86_400_000;
export const FORECAST_CLOSES = 126;
export const MIN_FORECAST_CLOSES = 20;

const weekday = (time) => new Date(time).getUTCDay();
const weekend = (time) => [0, 6].includes(weekday(time));

export function isContinuous(series = []) {
  // Require both weekend days to distinguish daily prices from Sunday opens.
  const days = new Set(series.map(({ date }) => weekday(Date.parse(date))));
  return days.has(6) && days.has(0);
}

function goodFriday(year) {
  // Gregorian Easter calculation (Meeus/Jones/Butcher), less two days.
  const century = Math.floor(year / 100);
  const golden = year % 19;
  const correction = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const moon = (19 * golden + century - Math.floor(century / 4) - correction + 15) % 30;
  const offset = (32 + 2 * (century % 4) + 2 * Math.floor((year % 100) / 4) - moon - year % 4) % 7;
  const exception = Math.floor((golden + 11 * moon + 22 * offset) / 451);
  return Date.UTC(year, 2, 22 + moon + offset - 7 * exception - 2);
}

// Standard NYSE closures. Early closes count as sessions.
// https://www.nyse.com/trade/hours-calendars
function exchangeHolidays(year) {
  const on = (month, day) => Date.UTC(year, month - 1, day);
  const observed = (time) => time + (weekday(time) === 6 ? -1 : weekday(time) === 0 ? 1 : 0) * DAY;
  const next = (time, day) => time + ((day - weekday(time) + 7) % 7) * DAY;
  return new Set([
    // Saturday New Year's Day never closes the preceding year-end session.
    weekday(on(1, 1)) === 0 ? on(1, 2) : on(1, 1),
    next(on(1, 15), 1), // MLK Day
    next(on(2, 15), 1), // Washington's Birthday
    goodFriday(year),
    next(on(5, 25), 1), // Memorial Day
    ...(year >= 2022 ? [observed(on(6, 19))] : []),
    observed(on(7, 4)),
    next(on(9, 1), 1), // Labor Day
    next(on(11, 22), 4), // Thanksgiving
    observed(on(12, 25)),
  ]);
}

function horizonEnd(start, horizon) {
  if (horizon === '1w') return start.getTime() + 7 * DAY;
  const months = { '1m': 1, '3m': 3, '5m': 5, '1y': 12 }[horizon];
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(start.getUTCDate(), lastDay));
}

// Substituting t = sqrt(df) tan(angle) in the Student t density gives a
// density proportional to cos(angle)^(df-1). Integrate by parts for integer df.
function tCritical90(df) {
  const integral = (angle) => {
    const sine = Math.sin(angle);
    const cosine = Math.cos(angle);
    const power = df - 1;
    let area = power % 2 ? sine : angle;
    for (let p = 2 + power % 2; p <= power; p += 2) {
      area = (sine * cosine ** (p - 1) + (p - 1) * area) / p;
    }
    return area;
  };
  let low = 0;
  let high = Math.PI / 2;
  const target = 0.9 * integral(high);
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2;
    if (integral(mid) < target) low = mid;
    else high = mid;
  }
  return Math.sqrt(df) * Math.tan(high);
}

export function forecastPath(series = [], horizon = '1m', continuous = false) {
  const source = series.slice(-FORECAST_CLOSES);
  if (source.length < MIN_FORECAST_CLOSES || source.some(({ close }) => !Number.isFinite(close) || close <= 0)) return [];
  const last = source.at(-1);
  const start = new Date(last.date);
  const end = horizonEnd(start, horizon);
  if (!(end > start.getTime())) return [];
  const year = start.getUTCFullYear();
  const holidays = continuous ? null : new Set([...exchangeHolidays(year), ...exchangeHolidays(year + 1)]);
  const logs = source.map(({ close }) => Math.log(close));
  const changes = logs.slice(1).map((value, index) => value - logs[index]);
  const n = changes.length;
  const drift = (logs.at(-1) - logs[0]) / n;
  const sigma = Math.sqrt(changes.reduce((sum, value) => sum + (value - drift) ** 2, 0) / (n - 1));
  const critical = tCritical90(n - 1);

  const rows = source.slice(-45).map(({ date, close }) => ({ date, observed: close }));
  Object.assign(rows.at(-1), { forecast: last.close, lower: last.close, upper: last.close });
  let h = 0;
  for (let time = start.getTime() + DAY; time <= end; time += DAY) {
    if (!continuous && (weekend(time) || holidays.has(time))) continue;
    h++;
    const center = logs.at(-1) + drift * h;
    // Independent Gaussian log returns. Future shocks contribute h and
    // estimation of the daily drift contributes h²/n to prediction variance.
    const spread = critical * sigma * Math.sqrt(h + h * h / n);
    const lower = Math.exp(center - spread);
    const upper = Math.exp(center + spread);
    if (!Number.isFinite(upper) || lower <= 0) return [];
    rows.push({ date: new Date(time).toISOString().slice(0, 10), forecast: Math.exp(center), lower, upper });
  }
  return rows;
}
