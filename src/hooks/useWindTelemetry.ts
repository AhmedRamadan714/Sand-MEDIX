import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LocationWindForecast,
  RegionalWindSnapshot,
  WindReadingPoint,
} from '../types/wind';
import { buildWindReadingPoint } from '../utils/wind';
import { parseApiJsonResponse } from '../utils/apiResponse';

export type WindTimeMode = 'current' | 'hourly' | 'daily';

export function resolveWindPointForHorizon(
  forecast: LocationWindForecast | null | undefined,
  mode: WindTimeMode,
  slotIndex: number
): WindReadingPoint | null {
  if (!forecast || !forecast.available) return null;

  if (mode === 'hourly' && forecast.hourly.length > 0) {
    const safeIdx = Math.min(Math.max(0, slotIndex), forecast.hourly.length - 1);
    return forecast.hourly[safeIdx];
  }

  if (mode === 'daily' && forecast.daily.length > 0) {
    const safeIdx = Math.min(Math.max(0, slotIndex), forecast.daily.length - 1);
    const day = forecast.daily[safeIdx];
    return buildWindReadingPoint({
      timestampIso: day.dateIso,
      labelAr: `${day.labelAr} (الذروة اليومية)`,
      speedMs: day.maxSpeedMs,
      gustsMs: day.maxGustsMs,
      fromDeg: day.dominantFromDeg,
    });
  }

  return forecast.current ?? forecast.hourly[0] ?? null;
}

export function useWindTelemetry(siteLat?: number, siteLon?: number) {
  const [regionalWinds, setRegionalWinds] = useState<RegionalWindSnapshot[]>([]);
  const [regionalLoading, setRegionalLoading] = useState<boolean>(true);
  const [regionalError, setRegionalError] = useState<string | null>(null);

  const [siteWindForecast, setSiteWindForecast] = useState<LocationWindForecast | null>(null);
  const [siteWindLoading, setSiteWindLoading] = useState<boolean>(false);

  const [windTimeMode, setWindTimeMode] = useState<WindTimeMode>('current');
  const [windSlotIndex, setWindSlotIndex] = useState<number>(0);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const refreshWind = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  const handleSetTimeMode = useCallback((mode: WindTimeMode) => {
    setWindTimeMode(mode);
    setWindSlotIndex(0);
  }, []);

  // Fetch 5-region summary once (or on manual refresh)
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);

    setRegionalLoading(true);
    (async () => {
      try {
        const resp = await fetch('/api/wind/regions', { signal: controller.signal });
        const parsed = await parseApiJsonResponse<{
          availableCount?: number;
          regions?: RegionalWindSnapshot[];
          errorAr?: string;
        }>(resp, '/api/wind/regions');

        if (!active) return;
        if (parsed.ok && parsed.data && Array.isArray(parsed.data.regions)) {
          setRegionalWinds(parsed.data.regions);
          setRegionalError(parsed.data.errorAr ?? null);
        } else {
          setRegionalError(
            parsed.errorMessage || 'تعذر تحميل طبقة الرياح الإقليمية حالياً.'
          );
        }
      } catch (err: unknown) {
        if (!active) return;
        setRegionalError(
          err instanceof Error && err.name === 'AbortError'
            ? 'انتهت مهلة تحميل طبقة الرياح الإقليمية.'
            : 'تعذر الاتصال بخدمة الرياح الإقليمية.'
        );
      } finally {
        window.clearTimeout(timer);
        if (active) setRegionalLoading(false);
      }
    })();

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [reloadTick]);

  // Fetch exact coordinate wind forecast whenever selected site changes
  const roundedLat =
    typeof siteLat === 'number' && Number.isFinite(siteLat) ? Number(siteLat.toFixed(3)) : null;
  const roundedLon =
    typeof siteLon === 'number' && Number.isFinite(siteLon) ? Number(siteLon.toFixed(3)) : null;

  useEffect(() => {
    if (roundedLat === null || roundedLon === null) return;
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);

    setSiteWindLoading(true);
    (async () => {
      try {
        const resp = await fetch(
          `/api/wind?lat=${encodeURIComponent(String(roundedLat))}&lon=${encodeURIComponent(
            String(roundedLon)
          )}`,
          { signal: controller.signal }
        );
        const parsed = await parseApiJsonResponse<LocationWindForecast>(resp, '/api/wind');
        if (!active) return;

        if (parsed.ok && parsed.data) {
          setSiteWindForecast(parsed.data);
        } else {
          setSiteWindForecast({
            available: false,
            provider: 'unavailable',
            providerLabelAr: 'خدمة الرياح غير متاحة',
            lat: roundedLat,
            lon: roundedLon,
            timezone: 'Africa/Cairo',
            fetchedAtIso: new Date().toISOString(),
            current: null,
            hourly: [],
            daily: [],
            errorAr: parsed.errorMessage || 'تعذر قراءة استجابة خدمة الرياح.',
          });
        }
      } catch (err: unknown) {
        if (!active) return;
        setSiteWindForecast({
          available: false,
          provider: 'unavailable',
          providerLabelAr: 'خدمة الرياح غير متاحة',
          lat: roundedLat,
          lon: roundedLon,
          timezone: 'Africa/Cairo',
          fetchedAtIso: new Date().toISOString(),
          current: null,
          hourly: [],
          daily: [],
          errorAr:
            err instanceof Error && err.name === 'AbortError'
              ? 'انتهت مهلة الاتصال بخدمة الرياح الحية.'
              : 'تعذر الاتصال بخدمة الرياح الحية.',
        });
      } finally {
        window.clearTimeout(timer);
        if (active) setSiteWindLoading(false);
      }
    })();

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [roundedLat, roundedLon, reloadTick]);

  const activeSiteWindPoint = useMemo(
    () => resolveWindPointForHorizon(siteWindForecast, windTimeMode, windSlotIndex),
    [siteWindForecast, windTimeMode, windSlotIndex]
  );

  return {
    regionalWinds,
    regionalLoading,
    regionalError,
    siteWindForecast,
    siteWindLoading,
    windTimeMode,
    setWindTimeMode: handleSetTimeMode,
    windSlotIndex,
    setWindSlotIndex,
    activeSiteWindPoint,
    refreshWind,
  };
}
