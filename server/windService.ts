import {
  buildDailyWindSummary,
  buildWindReadingPoint,
} from '../src/utils/wind.ts';
import type {
  DailyWindSummary,
  LocationWindForecast,
  RegionalWindSnapshot,
  WindReadingPoint,
} from '../src/types/wind.ts';

export const EGYPT_WIND_REGIONS: Array<{
  regionId: string;
  regionNameAr: string;
  lat: number;
  lon: number;
}> = [
  {
    regionId: 'kharga_dakhla',
    regionNameAr: 'ممرات الواحات الخارجة والداخلة',
    lat: 25.35,
    lon: 30.48,
  },
  {
    regionId: 'farafra',
    regionNameAr: 'بحر رمال الفرافرة',
    lat: 27.08,
    lon: 28.05,
  },
  {
    regionId: 'great_sand_sea',
    regionNameAr: 'بحر الرمال الأعظم',
    lat: 26.25,
    lon: 25.85,
  },
  {
    regionId: 'siwa',
    regionNameAr: 'أطراف سيوة',
    lat: 29.15,
    lon: 25.55,
  },
  {
    regionId: 'north_sinai',
    regionNameAr: 'أحزمة كثبان شمال سيناء',
    lat: 30.98,
    lon: 33.25,
  },
];

const CACHE_TTL_MS = 10 * 60 * 1000;
const windCache = new Map<string, { expiresAt: number; value: LocationWindForecast }>();

export function clearWindServiceCache(): void {
  windCache.clear();
}

export function validateWindCoords(
  rawLat: unknown,
  rawLon: unknown
): { ok: true; lat: number; lon: number } | { ok: false; errorAr: string } {
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return {
      ok: false,
      errorAr: 'إحداثيات الرياح (lat / lon) غير صالحة أو ناقصة.',
    };
  }
  if (lat < 18 || lat > 35 || lon < 21 || lon > 39) {
    return {
      ok: false,
      errorAr: 'يجب أن تقع إحداثيات الرصد الجوي ضمن النطاق المصري (18°–35°N, 21°–39°E).',
    };
  }
  return {
    ok: true,
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
  };
}

function formatHourLabelAr(isoHour: string, baseDateIso: string): string {
  const [datePart, timePart = '00:00'] = isoHour.split('T');
  const hhmm = timePart.slice(0, 5);
  if (datePart === baseDateIso) return `اليوم ${hhmm}`;
  const baseDate = new Date(`${baseDateIso}T00:00:00Z`);
  const currDate = new Date(`${datePart}T00:00:00Z`);
  const diffDays = Math.round((currDate.getTime() - baseDate.getTime()) / 86400000);
  if (diffDays === 1) return `غداً ${hhmm}`;
  const [, m, d] = datePart.split('-');
  return `${d}/${m} ${hhmm}`;
}

function formatDayLabelAr(dateIso: string, idx: number): string {
  if (idx === 0) return 'اليوم';
  if (idx === 1) return 'غداً';
  try {
    const dt = new Date(`${dateIso}T12:00:00Z`);
    return new Intl.DateTimeFormat('ar-EG', {
      weekday: 'short',
      day: 'numeric',
      month: 'numeric',
    }).format(dt);
  } catch {
    const [, m, d] = dateIso.split('-');
    return `${d}/${m}`;
  }
}

function buildUnavailableForecast(
  lat: number,
  lon: number,
  errorAr: string
): LocationWindForecast {
  return {
    available: false,
    provider: 'unavailable',
    providerLabelAr: 'خدمة الرياح الحية غير متاحة حالياً',
    lat,
    lon,
    elevationM: null,
    timezone: 'Africa/Cairo',
    fetchedAtIso: new Date().toISOString(),
    current: null,
    hourly: [],
    daily: [],
    errorAr,
  };
}

export function normalizeOpenMeteoResponse(
  raw: Record<string, unknown>,
  lat: number,
  lon: number
): LocationWindForecast {
  const currentRaw = (raw.current ?? {}) as Record<string, unknown>;
  const hourlyRaw = (raw.hourly ?? {}) as Record<string, unknown>;
  const dailyRaw = (raw.daily ?? {}) as Record<string, unknown>;

  const curTime = typeof currentRaw.time === 'string' ? currentRaw.time : '';
  const curSpeed = Number(currentRaw.wind_speed_10m);
  const curDir = Number(currentRaw.wind_direction_10m);
  const curGusts = Number(currentRaw.wind_gusts_10m);

  if (!Number.isFinite(curSpeed) || !Number.isFinite(curDir)) {
    return buildUnavailableForecast(
      lat,
      lon,
      'استجاب مزود Open-Meteo ببيانات غير مكتملة للرياح الحالية.'
    );
  }

  const baseDateIso = curTime.split('T')[0] || new Date().toISOString().slice(0, 10);
  const current = buildWindReadingPoint({
    timestampIso: curTime || new Date().toISOString(),
    labelAr: 'الآن (الرصدة الحالية)',
    speedMs: curSpeed,
    gustsMs: Number.isFinite(curGusts) ? curGusts : null,
    fromDeg: curDir,
  });

  const hTimes = Array.isArray(hourlyRaw.time) ? hourlyRaw.time : [];
  const hSpeeds = Array.isArray(hourlyRaw.wind_speed_10m) ? hourlyRaw.wind_speed_10m : [];
  const hDirs = Array.isArray(hourlyRaw.wind_direction_10m) ? hourlyRaw.wind_direction_10m : [];
  const hGusts = Array.isArray(hourlyRaw.wind_gusts_10m) ? hourlyRaw.wind_gusts_10m : [];

  const curHourPrefix = curTime ? curTime.slice(0, 13) : '';
  const hourly: WindReadingPoint[] = [];
  for (let i = 0; i < hTimes.length; i++) {
    const t = String(hTimes[i] ?? '');
    if (curHourPrefix && t.slice(0, 13) < curHourPrefix) continue;
    const spd = Number(hSpeeds[i]);
    const dir = Number(hDirs[i]);
    const gst = Number(hGusts[i]);
    if (!t || !Number.isFinite(spd) || !Number.isFinite(dir)) continue;
    hourly.push(
      buildWindReadingPoint({
        timestampIso: t,
        labelAr: formatHourLabelAr(t, baseDateIso),
        speedMs: spd,
        gustsMs: Number.isFinite(gst) ? gst : null,
        fromDeg: dir,
      })
    );
    if (hourly.length >= 48) break;
  }

  // Compute daily mean speeds from hourly slots per date
  const hourlyByDay = new Map<string, number[]>();
  for (let i = 0; i < hTimes.length; i++) {
    const t = String(hTimes[i] ?? '');
    const d = t.split('T')[0];
    const spd = Number(hSpeeds[i]);
    if (!d || !Number.isFinite(spd)) continue;
    const list = hourlyByDay.get(d) ?? [];
    list.push(spd);
    hourlyByDay.set(d, list);
  }

  const dTimes = Array.isArray(dailyRaw.time) ? dailyRaw.time : [];
  const dMaxSpeeds = Array.isArray(dailyRaw.wind_speed_10m_max)
    ? dailyRaw.wind_speed_10m_max
    : [];
  const dMaxGusts = Array.isArray(dailyRaw.wind_gusts_10m_max)
    ? dailyRaw.wind_gusts_10m_max
    : [];
  const dDomDirs = Array.isArray(dailyRaw.wind_direction_10m_dominant)
    ? dailyRaw.wind_direction_10m_dominant
    : [];

  const daily: DailyWindSummary[] = [];
  for (let i = 0; i < dTimes.length; i++) {
    const dateIso = String(dTimes[i] ?? '');
    const maxSpd = Number(dMaxSpeeds[i]);
    const domDir = Number(dDomDirs[i]);
    const maxGst = Number(dMaxGusts[i]);
    if (!dateIso || !Number.isFinite(maxSpd) || !Number.isFinite(domDir)) continue;
    const dayHourSpeeds = hourlyByDay.get(dateIso) ?? [maxSpd];
    const meanSpd =
      dayHourSpeeds.reduce((s, v) => s + v, 0) / Math.max(1, dayHourSpeeds.length);
    daily.push(
      buildDailyWindSummary({
        dateIso,
        labelAr: formatDayLabelAr(dateIso, i),
        maxSpeedMs: maxSpd,
        meanSpeedMs: meanSpd,
        maxGustsMs: Number.isFinite(maxGst) ? maxGst : null,
        dominantFromDeg: domDir,
      })
    );
  }

  return {
    available: true,
    provider: 'open-meteo',
    providerLabelAr: 'Open-Meteo (ECMWF / GFS Live Wind)',
    lat: Number(raw.latitude ?? lat),
    lon: Number(raw.longitude ?? lon),
    elevationM: Number.isFinite(Number(raw.elevation)) ? Number(raw.elevation) : null,
    timezone: typeof raw.timezone === 'string' ? raw.timezone : 'Africa/Cairo',
    fetchedAtIso: new Date().toISOString(),
    current,
    hourly,
    daily,
  };
}

export function normalizeOpenWeatherResponse(
  currentRaw: Record<string, unknown>,
  forecastRaw: Record<string, unknown>,
  lat: number,
  lon: number
): LocationWindForecast {
  const curWind = (currentRaw.wind ?? {}) as Record<string, unknown>;
  const curSpeed = Number(curWind.speed);
  const curDeg = Number(curWind.deg);
  const curGust = Number(curWind.gust);

  if (!Number.isFinite(curSpeed) || !Number.isFinite(curDeg)) {
    return buildUnavailableForecast(
      lat,
      lon,
      'استجاب OpenWeatherMap ببيانات رياح غير مكتملة.'
    );
  }

  const nowIso = new Date().toISOString();
  const baseDateIso = nowIso.slice(0, 10);

  const current = buildWindReadingPoint({
    timestampIso: nowIso,
    labelAr: 'الآن (OpenWeather Live)',
    speedMs: curSpeed,
    gustsMs: Number.isFinite(curGust) ? curGust : null,
    fromDeg: curDeg,
  });

  const list = Array.isArray(forecastRaw.list)
    ? (forecastRaw.list as Array<Record<string, unknown>>)
    : [];

  const hourly: WindReadingPoint[] = [];
  const dayAgg = new Map<
    string,
    { speeds: number[]; gusts: number[]; vecX: number; vecY: number }
  >();

  for (const item of list) {
    const dtTxt = typeof item.dt_txt === 'string' ? item.dt_txt.replace(' ', 'T').slice(0, 16) : '';
    const w = (item.wind ?? {}) as Record<string, unknown>;
    const spd = Number(w.speed);
    const deg = Number(w.deg);
    const gst = Number(w.gust);
    if (!dtTxt || !Number.isFinite(spd) || !Number.isFinite(deg)) continue;

    if (hourly.length < 16) {
      hourly.push(
        buildWindReadingPoint({
          timestampIso: dtTxt,
          labelAr: formatHourLabelAr(dtTxt, baseDateIso),
          speedMs: spd,
          gustsMs: Number.isFinite(gst) ? gst : null,
          fromDeg: deg,
        })
      );
    }

    const dayKey = dtTxt.split('T')[0];
    const bucket = dayAgg.get(dayKey) ?? { speeds: [], gusts: [], vecX: 0, vecY: 0 };
    bucket.speeds.push(spd);
    if (Number.isFinite(gst)) bucket.gusts.push(gst);
    const rad = (deg * Math.PI) / 180;
    bucket.vecX += spd * Math.sin(rad);
    bucket.vecY += spd * Math.cos(rad);
    dayAgg.set(dayKey, bucket);
  }

  const daily: DailyWindSummary[] = [];
  let idx = 0;
  for (const [dateIso, b] of dayAgg.entries()) {
    const maxSpd = Math.max(...b.speeds);
    const meanSpd = b.speeds.reduce((s, v) => s + v, 0) / b.speeds.length;
    const maxGst = b.gusts.length > 0 ? Math.max(...b.gusts) : null;
    const domFrom = ((Math.atan2(b.vecX, b.vecY) * 180) / Math.PI + 360) % 360;
    daily.push(
      buildDailyWindSummary({
        dateIso,
        labelAr: formatDayLabelAr(dateIso, idx),
        maxSpeedMs: maxSpd,
        meanSpeedMs: meanSpd,
        maxGustsMs: maxGst,
        dominantFromDeg: domFrom,
      })
    );
    idx++;
    if (daily.length >= 5) break;
  }

  return {
    available: true,
    provider: 'openweather',
    providerLabelAr: 'OpenWeatherMap Live Wind (m/s)',
    lat,
    lon,
    elevationM: null,
    timezone: 'UTC',
    fetchedAtIso: nowIso,
    current,
    hourly,
    daily,
  };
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
        // Fall through smoothly to Open-Meteo if OpenWeatherMap key is invalid/rate-limited
      } else {
        const [curJson, fcJson] = (await Promise.all([
          curResp.json(),
          fcResp.json(),
        ])) as [Record<string, unknown>, Record<string, unknown>];
        const normalized = normalizeOpenWeatherResponse(curJson, fcJson, valid.lat, valid.lon);
        if (normalized.available) {
          windCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value: normalized });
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
    const omUrl = new URL('https://api.open-meteo.com/v1/forecast');
    omUrl.searchParams.set('latitude', String(valid.lat));
    omUrl.searchParams.set('longitude', String(valid.lon));
    omUrl.searchParams.set('current', 'wind_speed_10m,wind_direction_10m,wind_gusts_10m');
    omUrl.searchParams.set('hourly', 'wind_speed_10m,wind_direction_10m,wind_gusts_10m');
    omUrl.searchParams.set(
      'daily',
      'wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant'
    );
    omUrl.searchParams.set('wind_speed_unit', 'ms');
    omUrl.searchParams.set('timezone', 'Africa/Cairo');
    omUrl.searchParams.set('forecast_days', '5');

    const resp = await fetchImpl(omUrl.toString(), { signal: AbortSignal.timeout(8000) });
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
      windCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value: normalized });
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
