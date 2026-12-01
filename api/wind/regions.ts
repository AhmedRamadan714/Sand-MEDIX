import { fetchRegionalEgyptWindSummary } from '../../server/windService.ts';
import { sendJson } from '../_http.ts';
import type { VercelRequestLike, VercelResponseLike } from '../_http.ts';

export default async function handler(
  _req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  try {
    const summary = await fetchRegionalEgyptWindSummary(process.env);
    sendJson(res, 200, summary);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'تعذر جلب ملخص الرياح الإقليمي.';
    sendJson(res, 200, {
      availableCount: 0,
      regions: [],
      fetchedAtIso: new Date().toISOString(),
      errorAr: msg,
    });
  }
}
