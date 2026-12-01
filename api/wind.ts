import {
  fetchWindForecastForLocation,
  validateWindCoords,
} from '../server/windService.ts';
import { getQueryParam, sendJson } from './_http.ts';
import type { VercelRequestLike, VercelResponseLike } from './_http.ts';

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  const lat = getQueryParam(req, 'lat');
  const lon = getQueryParam(req, 'lon');
  const valid = validateWindCoords(lat, lon);

  if (!valid.ok) {
    sendJson(res, 400, {
      available: false,
      provider: 'unavailable',
      errorAr: valid.errorAr,
    });
    return;
  }

  try {
    const forecast = await fetchWindForecastForLocation(valid.lat, valid.lon, process.env);
    sendJson(res, 200, forecast);
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'تعذر جلب بيانات الرياح الحية للموقع.';
    sendJson(res, 200, {
      available: false,
      provider: 'unavailable',
      providerLabelAr: 'خدمة الرياح غير متاحة',
      lat: valid.lat,
      lon: valid.lon,
      timezone: 'Africa/Cairo',
      fetchedAtIso: new Date().toISOString(),
      current: null,
      hourly: [],
      daily: [],
      errorAr: msg,
    });
  }
}
