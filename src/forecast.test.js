import { describe, expect, it } from 'vitest';
import { forecastPath, isContinuous } from './forecast';

function history(end, count = 126) {
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.parse(end) - (count - i - 1) * 86_400_000).toISOString().slice(0, 10),
    close: 100 * Math.exp(0.001 * i + (i % 2) * 0.01),
  }));
}

function futureDates(end, horizon, continuous = false) {
  return forecastPath(history(end), horizon, continuous).filter((row) => !row.observed).map((row) => row.date);
}

describe('forecast calendar', () => {
  it('matches scheduled NYSE closures, keeping early closes and the last session of 2027', () => {
    // Full-day closures from https://www.nyse.com/trade/hours-calendars
    const holidays = {
      2026: ['01-01', '01-19', '02-16', '04-03', '05-25', '06-19', '07-03', '09-07', '11-26', '12-25'],
      2027: ['01-01', '01-18', '02-15', '03-26', '05-31', '06-18', '07-05', '09-06', '11-25', '12-24'],
      2028: ['01-17', '02-21', '04-14', '05-29', '06-19', '07-04', '09-04', '11-23', '12-25'],
    };
    for (const [year, closures] of Object.entries(holidays)) {
      const dates = futureDates(`${year - 1}-12-31`, '1y');
      const expected = [];
      for (let d = Date.UTC(+year, 0, 1); d < Date.UTC(+year + 1, 0, 1); d += 86_400_000) {
        const date = new Date(d).toISOString().slice(0, 10);
        if (![0, 6].includes(new Date(d).getUTCDay()) && !closures.includes(date.slice(5))) expected.push(date);
      }
      expect(dates).toEqual(expected);
    }
  });

  it('distinguishes daily history from weekdays and includes crypto weekends and holidays', () => {
    const daily = history('2026-12-24');
    expect(isContinuous(daily)).toBe(true);
    expect(isContinuous(daily.filter(({ date }) => ![0, 6].includes(new Date(date).getUTCDay())))).toBe(false);
    expect(futureDates('2026-12-24', '1w')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']);
    expect(futureDates('2026-12-24', '1w', true)).toHaveLength(7);
    expect(futureDates('2027-12-31', '1y', true)).toHaveLength(366);
  });

  it('uses calendar horizons and finishes on the last session on or before the target', () => {
    expect(futureDates('2026-01-30', '1m').at(-1)).toBe('2026-02-27');
    expect(futureDates('2026-01-30', '3m').at(-1)).toBe('2026-04-30');
    expect(futureDates('2026-01-30', '5m').at(-1)).toBe('2026-06-30');
    expect(futureDates('2026-12-24', '1y').at(-1)).toBe('2027-12-23');
    expect(futureDates('2028-02-29', '1y', true).at(-1)).toBe('2029-02-28');
  });
});

describe('pointwise log-price predictions', () => {
  it('uses at most 126 closes, joins both lines, and withholds insufficient or invalid history', () => {
    const data = history('2026-03-31', 360);
    const path = forecastPath(data, '1m', true);
    expect(path).toEqual(forecastPath(data.slice(-126), '1m', true));
    const { date, close } = data.at(-1);
    expect(path[44]).toEqual({ date, observed: close, forecast: close, lower: close, upper: close });
    expect(forecastPath(data.slice(-19))).toEqual([]);
    expect(forecastPath([...data, { date: '2026-04-01', close: 0 }])).toEqual([]);
  });

  // Independent critical values from R qt(.95, n - 1), including odd and even degrees of freedom.
  it.each([[20, 1.734063606617538], [21, 1.729132811521369], [126, 1.657234970150842]])(
    'includes the uncertainty in drift and variance from %i closes',
    (count, critical) => {
      const data = history('2026-03-31', count);
      const n = count - 1;
      const drift = 0.001 + 0.01 * (n % 2) / n;
      const sigma = 0.01 * Math.sqrt((n - (n % 2) / n) / (n - 1));
      const h = 365;
      const midpoint = data.at(-1).close * Math.exp(h * drift);
      const multiplier = Math.exp(critical * sigma * Math.sqrt(h * (1 + h / n)));
      const row = forecastPath(data, '1y', true).at(-1);
      expect(row.forecast).toBeCloseTo(midpoint, 9);
      expect(row.lower).toBeCloseTo(midpoint / multiplier, 9);
      expect(row.upper).toBeCloseTo(midpoint * multiplier, 9);
    },
  );
});
