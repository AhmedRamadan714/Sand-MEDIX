import { sendJson } from './_http.ts';
import type { VercelRequestLike, VercelResponseLike } from './_http.ts';

export default function handler(_req: VercelRequestLike, res: VercelResponseLike): void {
  sendJson(res, 200, {
    ok: true,
    service: 'egypt-dune-observatory',
    runtime: 'vercel-serverless',
  });
}
