import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LocationWindForecast,
  RegionalWindSnapshot,
  WindReadingPoint,
} from '../types/wind';
import { buildWindReadingPoint } from '../utils/wind';
import {
  clearClientWindCache,
  fetchSiteWindWithFallback,
  fetchWindRegionsWithFallback,
} from '../utils/windNormalizer';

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

  const [siteWindForecast, setSiteWindForecast] = useState<LocationWindForecast | null>(
    null
  );
  const [siteWindLoading, setSiteWindLoading] = useState<boolean>(false);

  const [windTimeMode, setWindTimeMode] = useState<WindTimeMode>('current');
  const [windSlotIndex, setWindSlotIndex] = useState<number>(0);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const refreshWind = useCallback(() => {
    clearClientWindCache();
    setReloadTick((t) => t + 1);
  }, []);

  const handleSetTimeMode = useCallback((mode: WindTimeMode) => {
    setWindTimeMode(mode);
    setWindSlotIndex(0);
  }, []);

  // Fetch regional summary once (with automatic Open-Meteo direct fallback on 404/HTML/network failure)
  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    setRegionalLoading(true);
    (async () => {
      try {
        const summary = await fetchWindRegionsWithFallback({
          signal: controller.signal,
          timeoutMs: 6500,
          bypassCache: reloadTick > 0,
        });
        if (!active) return;
        setRegionalWinds(summary.regions);
        setRegionalError(summary.errorAr ?? null);
      } catch (err: unknown) {
        if (!active) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setRegionalError('تعذر الاتصال بخدمة الرياح الإقليمية.');
      } finally {
        if (active) setRegionalLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadTick]);

  // Fetch exact coordinate wind forecast whenever selected site changes
  const roundedLat =
    typeof siteLat === 'number' && Number.isFinite(siteLat)
      ? Number(siteLat.toFixed(3))
      : null;
  const roundedLon =
    typeof siteLon === 'number' && Number.isFinite(siteLon)
      ? Number(siteLon.toFixed(3))
      : null;

  useEffect(() => {
    if (roundedLat === null || roundedLon === null) return;
    let active = true;
    const controller = new AbortController();

    setSiteWindLoading(true);
    (async () => {
      try {
        const forecast = await fetchSiteWindWithFallback(roundedLat, roundedLon, {
          signal: controller.signal,
          timeoutMs: 6500,
          bypassCache: reloadTick > 0,
        });
        if (!active) return;
        setSiteWindForecast(forecast);
      } catch (err: unknown) {
        if (!active) return;
        if (err instanceof Error && err.name === 'AbortError') return;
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
          errorAr: 'تعذر الاتصال بخدمة الرياح الحية.',
        });
      } finally {
        if (active) setSiteWindLoading(false);
      }
    })();

    return () => {
      active = false;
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
