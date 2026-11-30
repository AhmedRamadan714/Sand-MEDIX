import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearWindServiceCache,
  fetchWindForecastForLocation,
  normalizeOpenMeteoResponse,
  validateWindCoords,
} from './windService.ts';

test('validateWindCoords enforces Egypt bounds and rejects non-numeric input', () => {
  const ok = validateWindCoords('25.35', '30.48');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.lat, 25.35);
    assert.equal(ok.lon, 30.48);
  }

  const badCoords = validateWindCoords('abc', 30);
  assert.equal(badCoords.ok, false);

  const outsideEgypt = validateWindCoords(51.5, -0.1);
  assert.equal(outsideEgypt.ok, false);
});

test('normalizeOpenMeteoResponse maps current, forward hourly, and 5-day forecasts with explicit FROM vs TOWARD directions', () => {
  const sample = {
    latitude: 25.375,
    longitude: 30.5,
    elevation: 82,
    timezone: 'Africa/Cairo',
    current: {
      time: '2026-11-26T15:00',
      wind_speed_10m: 6.4,
      wind_direction_10m: 340,
      wind_gusts_10m: 9.8,
    },
    hourly: {
      time: ['2026-11-26T14:00', '2026-11-26T15:00', '2026-11-26T16:00', '2026-11-27T09:00'],
      wind_speed_10m: [5.1, 6.4, 7.2, 5.8],
      wind_direction_10m: [335, 340, 345, 350],
      wind_gusts_10m: [8.0, 9.8, 10.5, 8.2],
    },
    daily: {
      time: ['2026-11-26', '2026-11-27'],
      wind_speed_10m_max: [7.2, 5.8],
      wind_gusts_10m_max: [10.5, 8.2],
      wind_direction_10m_dominant: [340, 350],
    },
  };

  const res = normalizeOpenMeteoResponse(sample, 25.35, 30.48);
  assert.equal(res.available, true);
  assert.equal(res.provider, 'open-meteo');
  assert.equal(res.current?.speedMs, 6.4);
  assert.equal(res.current?.fromDeg, 340);
  assert.equal(res.current?.towardDeg, 160);
  // 14:00 is filtered out because current time is 15:00
  assert.equal(res.hourly.length, 3);
  assert.equal(res.hourly[0].labelAr, 'اليوم 15:00');
  assert.equal(res.hourly[2].labelAr, 'غداً 09:00');
  assert.equal(res.daily.length, 2);
  assert.equal(res.daily[0].dominantFromDeg, 340);
  assert.equal(res.daily[0].dominantTowardDeg, 160);
});

test('fetchWindForecastForLocation handles missing OPENWEATHER_API_KEY and network failures safely without throwing or faking data', async () => {
  clearWindServiceCache();

  const missingKeyRes = await fetchWindForecastForLocation(25.35, 30.48, {
    WIND_PROVIDER: 'openweather',
  });
  assert.equal(missingKeyRes.available, false);
  assert.equal(missingKeyRes.provider, 'unavailable');
  assert.ok(missingKeyRes.errorAr?.includes('OPENWEATHER_API_KEY'));
  assert.equal(missingKeyRes.current, null);

  clearWindServiceCache();
  const failingFetch = (async () => {
    throw new Error('ECONNREFUSED');
  }) as unknown as typeof fetch;

  const networkFailRes = await fetchWindForecastForLocation(25.35, 30.48, {}, failingFetch);
  assert.equal(networkFailRes.available, false);
  assert.equal(networkFailRes.provider, 'unavailable');
  assert.equal(networkFailRes.current, null);
  assert.ok(networkFailRes.errorAr?.includes('ECONNREFUSED'));
});
