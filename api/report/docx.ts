import fs from 'node:fs';
import path from 'node:path';
import { sendJson } from '../_http.ts';
import type { VercelRequestLike, VercelResponseLike } from '../_http.ts';

export const REPORT_DOCX_FILENAME = 'تقرير_مرصد_الكثبان_الرملية_في_مصر.docx';

export function resolveReportDocxPath(rootDir = process.cwd()): string | null {
  const candidates = [
    path.resolve(rootDir, REPORT_DOCX_FILENAME),
    path.resolve(rootDir, 'dist', REPORT_DOCX_FILENAME),
    path.resolve(rootDir, 'public', REPORT_DOCX_FILENAME),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

export async function handleReportDocxRequest(
  req: VercelRequestLike,
  res: VercelResponseLike,
  rootDir = process.cwd()
): Promise<void> {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method Not Allowed. Use GET.' });
    return;
  }

  const resolved = resolveReportDocxPath(rootDir);
  if (!resolved) {
    sendJson(res, 404, {
      error: 'ملف التقرير الأكاديمي (.docx) غير متوفر حالياً على الخادم.',
    });
    return;
  }

  try {
    const fileBuffer = await fs.promises.readFile(resolved);
    const encodedArName = encodeURIComponent(REPORT_DOCX_FILENAME);
    res.statusCode = 200;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Egypt_Dune_Observatory_Report.docx"; filename*=UTF-8''${encodedArName}`
    );
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Content-Length', String(fileBuffer.byteLength));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(fileBuffer);
  } catch {
    sendJson(res, 500, {
      error: 'تعذر قراءة ملف التقرير الأكاديمي (.docx) من الخادم.',
    });
  }
}

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  await handleReportDocxRequest(req, res, process.cwd());
}
