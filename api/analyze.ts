import { runGeomorphologyAnalysis } from '../server/analyzeService.ts';
import { readJsonBody, sendJson } from './_http.ts';
import type { VercelRequestLike, VercelResponseLike } from './_http.ts';

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed. Use POST.' });
    return;
  }

  const body = await readJsonBody(req);
  const result = await runGeomorphologyAnalysis(body, { env: process.env });
  sendJson(res, result.statusCode, result.payload);
}
