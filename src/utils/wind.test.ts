import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWindDriftSupport,
  formatCompassDirectionAr,
  windFromToTowardDeg,
} from './wind.ts';
import {
  clearClientWindCache,
  EGYPT_WIND_REGIONS,
  fetchDirectOpenMeteoForecast,
  fetchDirectOpenMeteoRegionalSummary,
  fetchSiteWindWithFallback,
  fetchWindRegionsWithFallback,
} from './windNormalizer.ts';

test('windFromToTowardDeg converts meteorological FROM bearing into downwind TOWARD bearing accurately', () => {
  assert.equal(windFromToTowardDeg(0), 180);
  assert.equal(windFromToTowardDeg(340), 160);
  assert.equal(windFromToTowardDeg(180), 0);
  assert.equal(windFromToTowardDeg(315), 135);
  assert.ok(formatCompassDirectionAr(340).includes('NNW'));
  assert.ok(formatCompassDirectionAr(160).includes('SSE'));
});

test('computeWindDriftSupport distinguishes strong aligned sand transport, sub-threshold calm, and opposing wind', () => {
  // Strong NNW wind (from 340 -> toward 160) aligned with dune migrating SSE (161 deg)
  const strong = computeWindDriftSupport(7.8, 340, 161, 10.2);
  assert.equal(strong.windFromDeg, 340);
  assert.equal(strong.windTowardDeg, 160);
  assert.equal(strong.alignmentDeltaDeg, 1);
  assert.equal(strong.aboveSaltationThreshold, true);
  assert.equal(strong.supportLevel, 'strong');
  assert.ok(strong.driftSupportScore >= 70);
  assert.ok(strong.fromTextAr.includes('قادم من 340°'));
  assert.ok(strong.towardTextAr.includes('متجه إلى 160°'));

  // Weak aligned wind below saltation threshold (~4.5 m/s)
  const weak = computeWindDriftSupport(2.4, 340, 161, 3.0);
  assert.equal(weak.aboveSaltationThreshold, false);
  assert.equal(weak.supportLevel, 'weak');
  assert.equal(weak.driftSupportScore, 0);

  // Strong wind blowing in opposite direction (from 160 -> toward 340 vs dune 161)
  const opposing = computeWindDriftSupport(8.5, 160, 161, 11.0);
  assert.equal(opposing.windTowardDeg, 340);
  assert.equal(opposing.supportLevel, 'opposing');
  assert.equal(opposing.driftSupportScore, 0);
});

const SAMPLE_OPEN_METEO_PAYLOAD = {
  latitude: 25.44,
  longitude: 30.55,
  elevation: 92,
  timezone: 'Africa/Cairo',
  current: {
    time: '2026-11-30T12:00',
    wind_speed_10m: 6.4,
    wind_direction_10m: 340,
    wind_gusts_10m: 9.1,
  },
  hourly: {
    time: ['2026-11-30T12:00', '2026-11-30T13:00', '2026-11-30T14:00'],
    wind_speed_10m: [6.4, 7.1, 7.5],
    wind_direction_10m: [340, 342, 345],
    wind_gusts_10m: [9.1, 9.8, 10.2],
  },
  daily: {
    time: ['2026-11-30', '2026-12-01'],
    wind_speed_10m_max: [7.5, 8.0],
    wind_gusts_10m_max: [10.2, 11.0],
    wind_direction_10m_dominant: [342, 338],
  },
};

test('fetchSiteWindWithFallback automatically falls back to Open-Meteo on /api/wind HTTP 404 and HTML SPA fallback', async () => {
  clearClientWindCache();
  const calledUrls: string[] = [];

  const mockFetch404: typeof fetch = async (input) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.startsWith('/api/wind')) {
      return new Response('404 NOT_FOUND', { status: 404 });
    }
    if (url.startsWith('https://api.open-meteo.com/v1/forecast')) {
      return new Response(JSON.stringify(SAMPLE_OPEN_METEO_PAYLOAD), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const forecast = await fetchSiteWindWithFallback(25.44, 30.55, {
    fetchImpl: mockFetch404,
    bypassCache: true,
  });

  assert.equal(calledUrls[0].startsWith('/api/wind?'), true);
  assert.equal(calledUrls[1].startsWith('https://api.open-meteo.com/v1/forecast?'), true);
  assert.equal(forecast.available, true);
  assert.equal(forecast.provider, 'open-meteo');
  assert.equal(forecast.current?.fromDeg, 340);
  assert.equal(forecast.current?.towardDeg, 160);
  assert.equal(forecast.hourly.length, 3);
  assert.equal(forecast.daily.length, 2);

  // Also verify SPA HTML fallback (HTTP 200 text/html) triggers direct Open-Meteo fallback
  clearClientWindCache();
  const mockFetchHtml: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('/api/wind')) {
      return new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }
    return new Response(JSON.stringify(SAMPLE_OPEN_METEO_PAYLOAD), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const htmlFallbackForecast = await fetchSiteWindWithFallback(25.44, 30.55, {
    fetchImpl: mockFetchHtml,
    bypassCache: true,
  });
  assert.equal(htmlFallbackForecast.available, true);
  assert.equal(htmlFallbackForecast.current?.towardDeg, 160);
});

test('fetchWindRegionsWithFallback populates all 7 Egypt sand regions via Open-Meteo when /api/wind/regions returns 404', async () => {
  clearClientWindCache();
  let openMeteoCalls = 0;

  const mockFetchRegions404: typeof fetch = async (input) => {
    const url = String(input);
    if (url === '/api/wind/regions') {
      return new Response('Not Found', { status: 404 });
    }
    if (url.startsWith('https://api.open-meteo.com/v1/forecast')) {
      openMeteoCalls += 1;
      return new Response(JSON.stringify(SAMPLE_OPEN_METEO_PAYLOAD), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const summary = await fetchWindRegionsWithFallback({
    fetchImpl: mockFetchRegions404,
    bypassCache: true,
  });

  assert.equal(EGYPT_WIND_REGIONS.length, 7);
  assert.equal(summary.regions.length, 7);
  assert.equal(summary.availableCount, 7);
  assert.equal(openMeteoCalls, 7);
  assert.equal(summary.regions.every((r) => r.forecast.available && r.forecast.current?.towardDeg === 160), true);
});

test('fetchDirectOpenMeteoForecast retries once on HTTP 429 and fetchDirectOpenMeteoRegionalSummary caps batch concurrency to 2', async () => {
  clearClientWindCache();
  let singleAttempt = 0;
  const retry429Fetch: typeof fetch = async () => {
    singleAttempt += 1;
    if (singleAttempt === 1) {
      return new Response('Too Many Requests', { status: 429 });
    }
    return new Response(JSON.stringify(SAMPLE_OPEN_METEO_PAYLOAD), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const retried = await fetchDirectOpenMeteoForecast(25.44, 30.55, {
    fetchImpl: retry429Fetch,
    bypassCache: true,
    rateLimitRetryDelayMs: 5,
  });
  assert.equal(singleAttempt, 2);
  assert.equal(retried.available, true);
  assert.equal(retried.current?.towardDeg, 160);

  let activeRequests = 0;
  let maxConcurrent = 0;
  const batchedFetch: typeof fetch = async () => {
    activeRequests += 1;
    maxConcurrent = Math.max(maxConcurrent, activeRequests);
    await new Promise((r) => setTimeout(r, 15));
    activeRequests -= 1;
    return new Response(JSON.stringify(SAMPLE_OPEN_METEO_PAYLOAD), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const regional = await fetchDirectOpenMeteoRegionalSummary({
    fetchImpl: batchedFetch,
    bypassCache: true,
    batchSize: 2,
    batchDelayMs: 5,
  });
  assert.equal(regional.availableCount, 7);
  assert.ok(maxConcurrent <= 2, `Expected maxConcurrent <= 2, got ${maxConcurrent}`);
});
