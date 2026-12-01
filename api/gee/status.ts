import { inspectGeeCredentials } from '../../server/geeService.ts';
import { sendJson } from '../_http.ts';
import type { VercelRequestLike, VercelResponseLike } from '../_http.ts';

export default function handler(_req: VercelRequestLike, res: VercelResponseLike): void {
  try {
    const { status } = inspectGeeCredentials(process.env);
    sendJson(res, 200, status);
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'تعذر فحص إعدادات Google Earth Engine.';
    sendJson(res, 200, {
      configured: false,
      authMode: 'unconfigured',
      projectId: null,
      missingVars: [],
      messageAr: msg,
      messageEn: msg,
    });
  }
}
