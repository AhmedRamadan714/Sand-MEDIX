import {
  GeeApiError,
  runGeeDuneExtraction,
  validateGeeExtractInput,
} from '../../server/geeService.ts';
import { readJsonBody, sendJson } from '../_http.ts';
import type { VercelRequestLike, VercelResponseLike } from '../_http.ts';

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed. Use POST.' });
    return;
  }

  const body = await readJsonBody(req);
  const validation = validateGeeExtractInput(body);
  if (!validation.ok) {
    sendJson(res, 400, { error: validation.errorAr });
    return;
  }

  try {
    const result = await runGeeDuneExtraction(validation.data, process.env);
    if (!result.ok) {
      sendJson(res, result.statusCode, {
        configured: false,
        status: result.status,
        error: result.status.messageAr,
      });
      return;
    }

    sendJson(res, 200, result.geojson);
  } catch (err: unknown) {
    const statusCode = err instanceof GeeApiError ? err.statusCode : 422;
    const message =
      err instanceof Error
        ? err.message
        : 'حدث خطأ أثناء الاتصال بخدمة Google Earth Engine.';
    sendJson(res, statusCode, { error: message });
  }
}
