import {
  EGYPT_WIND_REGIONS,
  buildOpenMeteoForecastUrl,
  buildUnavailableForecast,
  normalizeOpenMeteoResponse,
  normalizeOpenWeatherResponse,
  validateWindCoords,
} from '../src/utils/windNormalizer.ts';
import type {
  LocationWindForecast,
  RegionalWindSnapshot,
} from '../src/types/wind.ts';

export {
  EGYPT_WIND_REGIONS,
  normalizeOpenMeteoResponse,
  normalizeOpenWeatherResponse,
  validateWindCoords,
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const windCache = new Map<string, { expiresAt: number; value: LocationWindForecast }>();

export function clearWindServiceCache(): void {
  windCache.clear();
}

export async function fetchWindForecastForLocation(
  lat: number,
  lon: number,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<LocationWindForecast> {
  const valid = validateWindCoords(lat, lon);
  if (!valid.ok) {
    return buildUnavailableForecast(lat, lon, valid.errorAr);
  }

  const forcedProvider = (env.WIND_PROVIDER || '').trim().toLowerCase();
  const owmApiKey = (env.OPENWEATHER_API_KEY || '').trim();

  if (forcedProvider === 'openweather' && !owmApiKey) {
    return buildUnavailableForecast(
      valid.lat,
      valid.lon,
      'مفتاح OPENWEATHER_API_KEY غير متوفر في بيئة الخادم (WIND_PROVIDER=openweather). أضف المفتاح في Secrets أو اترك المزود الافتراضي Open-Meteo.'
    );
  }

  const useOpenWeather = Boolean(owmApiKey) && forcedProvider !== 'open-meteo';
  const cacheKey = `${useOpenWeather ? 'owm' : 'om'}:${valid.lat.toFixed(2)},${valid.lon.toFixed(2)}`;
  const cached = windCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  if (useOpenWeather) {
    try {
      const curUrl = new URL('https://api.openweathermap.org/data/2.5/weather');
      curUrl.searchParams.set('lat', String(valid.lat));
      curUrl.searchParams.set('lon', String(valid.lon));
      curUrl.searchParams.set('units', 'metric');
      curUrl.searchParams.set('appid', owmApiKey);

      const fcUrl = new URL('https://api.openweathermap.org/data/2.5/forecast');
      fcUrl.searchParams.set('lat', String(valid.lat));
      fcUrl.searchParams.set('lon', String(valid.lon));
      fcUrl.searchParams.set('units', 'metric');
      fcUrl.searchParams.set('appid', owmApiKey);

      const [curResp, fcResp] = await Promise.all([
        fetchImpl(curUrl.toString(), { signal: AbortSignal.timeout(8000) }),
        fetchImpl(fcUrl.toString(), { signal: AbortSignal.timeout(8000) }),
      ]);

      if (!curResp.ok || !fcResp.ok) {
        if (forcedProvider === 'openweather') {
          return buildUnavailableForecast(
            valid.lat,
            valid.lon,
            `تعذر جلب بيانات الرياح من OpenWeatherMap (HTTP ${!curResp.ok ? curResp.status : fcResp.status}). تحقق من صلاحية OPENWEATHER_API_KEY.`
          );
        }
      } else {
        const [curJson, fcJson] = (await Promise.all([
          curResp.json(),
          fcResp.json(),
        ])) as [Record<string, unknown>, Record<string, unknown>];
        const normalized = normalizeOpenWeatherResponse(
          curJson,
          fcJson,
          valid.lat,
          valid.lon
        );
        if (normalized.available) {
          windCache.set(cacheKey, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            value: normalized,
          });
          return normalized;
        }
      }
    } catch (err: unknown) {
      if (forcedProvider === 'openweather') {
        const msg = err instanceof Error ? err.message : 'Network error';
        return buildUnavailableForecast(
          valid.lat,
          valid.lon,
          `تعذر الاتصال بخدمة OpenWeatherMap (${msg}).`
        );
      }
    }
  }

  // Primary zero-key meteorological service: Open-Meteo (ECMWF / GFS 10m wind in m/s)
  try {
    const resp = await fetchImpl(buildOpenMeteoForecastUrl(valid.lat, valid.lon), {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      return buildUnavailableForecast(
        valid.lat,
        valid.lon,
        `تعذر جلب بيانات الرياح الحية من الخادم الجوي (HTTP ${resp.status}). تبقى أرصاد الكثبان ومستخرجات GEE فعالة بشكل مستقل.`
      );
    }

    const json = (await resp.json()) as Record<string, unknown>;
    const normalized = normalizeOpenMeteoResponse(json, valid.lat, valid.lon);
    if (normalized.available) {
      windCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value: normalized,
      });
    }
    return normalized;
  } catch (err: unknown) {
    const reason =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'انتهت مهلة الاتصال بخادم الأرصاد'
        : err instanceof Error
          ? err.message
          : 'فشل الاتصال بالشبكة';
    return buildUnavailableForecast(
      valid.lat,
      valid.lon,
      `تعذر جلب بيانات الرياح الحية حالياً (${reason}). لم يتم استخدام قيم رياح ثابتة وهمية، وتبقى بيانات الكثبان وGEE متاحة بالكامل.`
    );
  }
}

export async function fetchRegionalEgyptWindSummary(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<{
  availableCount: number;
  regions: RegionalWindSnapshot[];
  fetchedAtIso: string;
}> {
  const snapshots = await Promise.all(
    EGYPT_WIND_REGIONS.map(async (reg) => {
      const forecast = await fetchWindForecastForLocation(reg.lat, reg.lon, env, fetchImpl);
      return {
        regionId: reg.regionId,
        regionNameAr: reg.regionNameAr,
        lat: reg.lat,
        lon: reg.lon,
        forecast,
      };
    })
  );

  return {
    availableCount: snapshots.filter((s) => s.forecast.available).length,
    regions: snapshots,
    fetchedAtIso: new Date().toISOString(),
  };
}
