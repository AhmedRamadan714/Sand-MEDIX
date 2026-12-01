import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  ANALYZE_SYSTEM_INSTRUCTION,
  runGeomorphologyAnalysis,
} from './analyzeService.ts';
import analyzeHandler from '../api/analyze.ts';
import {
  handleReportDocxRequest,
  REPORT_DOCX_FILENAME,
  resolveReportDocxPath,
} from '../api/report/docx.ts';
import type { VercelRequestLike, VercelResponseLike } from '../api/_http.ts';

function createMockReq(method: string, body?: unknown): VercelRequestLike {
  const raw = body !== undefined ? JSON.stringify(body) : '';
  const stream = Readable.from(raw ? [raw] : []) as unknown as VercelRequestLike;
  stream.method = method;
  stream.headers = { 'content-type': 'application/json' };
  return stream;
}

function createMockRes(): {
  res: VercelResponseLike;
  headers: Record<string, string>;
  getBodyBuffer: () => Buffer;
} {
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string | number | readonly string[]) {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return res;
    },
    end(chunk?: unknown) {
      if (chunk !== undefined && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return res;
    },
  } as unknown as VercelResponseLike;
  return {
    res,
    headers,
    getBodyBuffer: () => Buffer.concat(chunks),
  };
}

test('ANALYZE_SYSTEM_INSTRUCTION documents all 6 observatory source tiers', () => {
  const tiers = [
    'gee_extraction',
    'manual_threat',
    'literature_reference',
    'verified_import',
    'curated_seed',
    'modeled_projection',
  ];
  for (const tier of tiers) {
    assert.ok(
      ANALYZE_SYSTEM_INSTRUCTION.includes(tier),
      `Expected system instruction to mention ${tier}`
    );
  }
});

test('runGeomorphologyAnalysis returns 503 when GEMINI_API_KEY is missing and 400 when sitesSummary is empty', async () => {
  const missingKey = await runGeomorphologyAnalysis(
    { sitesSummary: [{ id: 's1' }] },
    { env: {} }
  );
  assert.equal(missingKey.statusCode, 503);
  assert.equal((missingKey.payload as { code?: string }).code, 'GEMINI_API_KEY_MISSING');

  const emptySites = await runGeomorphologyAnalysis(
    { sitesSummary: [] },
    { env: { GEMINI_API_KEY: 'test-key' } }
  );
  assert.equal(emptySites.statusCode, 400);
  assert.equal((emptySites.payload as { code?: string }).code, 'EMPTY_SITES_SUMMARY');
});

test('runGeomorphologyAnalysis retries transient 503 and falls back to secondary model cleanly', async () => {
  const calledModels: string[] = [];
  const result = await runGeomorphologyAnalysis(
    {
      scope: 'regional_overview',
      question: 'تحليل',
      baselineYear: 1984,
      targetYear: 2024,
      sitesSummary: [{ id: 'kharga-1' }],
    },
    {
      env: { GEMINI_API_KEY: 'test-key' },
      retryDelayMs: 0,
      generateContentFn: async ({ model }) => {
        calledModels.push(model);
        if (model === 'gemini-4-hydrogen') {
          const err = new Error('503 UNAVAILABLE: This model is currently experiencing high demand.');
          (err as { status?: number }).status = 503;
          throw err;
        }
        return {
          text: JSON.stringify({
            executiveSummaryAr: 'ملخص تحليلي دقيق',
            migrationDynamicsAr: ['معدل 14 م/سنة'],
            infrastructureExposureAr: ['طريق الخارجة'],
            explicitAssumptionsAndUncertaintyAr: ['هامش ±1.5 م'],
            recommendedMitigationAr: ['مصدات رياح'],
          }),
        };
      },
    }
  );

  assert.equal(result.statusCode, 200);
  assert.deepEqual(calledModels, [
    'gemini-4-hydrogen',
    'gemini-4-hydrogen',
    'gemini-2.5-flash',
  ]);
  const payload = result.payload as unknown as {
    model: string;
    fallbackUsed: boolean;
    analysis: { executiveSummaryAr: string };
  };
  assert.equal(payload.model, 'gemini-2.5-flash');
  assert.equal(payload.fallbackUsed, true);
  assert.equal(payload.analysis.executiveSummaryAr, 'ملخص تحليلي دقيق');
});

test('runGeomorphologyAnalysis returns 503 when all models report transient overload and 502 on invalid JSON', async () => {
  const overloaded = await runGeomorphologyAnalysis(
    { sitesSummary: [{ id: 's1' }] },
    {
      env: { GEMINI_API_KEY: 'test-key' },
      retryDelayMs: 0,
      generateContentFn: async () => {
        const err = new Error('503 UNAVAILABLE');
        (err as { status?: number }).status = 503;
        throw err;
      },
    }
  );
  assert.equal(overloaded.statusCode, 503);
  assert.equal((overloaded.payload as { code?: string }).code, 'GEMINI_UPSTREAM_UNAVAILABLE');

  const badJson = await runGeomorphologyAnalysis(
    { sitesSummary: [{ id: 's1' }] },
    {
      env: { GEMINI_API_KEY: 'test-key' },
      retryDelayMs: 0,
      generateContentFn: async () => ({ text: 'not-valid-json' }),
    }
  );
  assert.equal(badJson.statusCode, 502);
  assert.equal((badJson.payload as { code?: string }).code, 'INVALID_MODEL_JSON');
});

test('Vercel api/analyze handler validates method and delegates cleanly', async () => {
  const getMock = createMockRes();
  await analyzeHandler(createMockReq('GET'), getMock.res);
  assert.equal(getMock.res.statusCode, 405);

  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const postMock = createMockRes();
    await analyzeHandler(
      createMockReq('POST', { sitesSummary: [{ id: 's1' }] }),
      postMock.res
    );
    assert.equal(postMock.res.statusCode, 503);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Vercel api/report/docx handler serves the academic DOCX report with OOXML headers and handles 404/405', async () => {
  const resolved = resolveReportDocxPath(process.cwd());
  assert.ok(resolved && resolved.endsWith(REPORT_DOCX_FILENAME));

  const getMock = createMockRes();
  await handleReportDocxRequest(createMockReq('GET'), getMock.res, process.cwd());
  assert.equal(getMock.res.statusCode, 200);
  assert.equal(
    getMock.headers['content-type'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  const buf = getMock.getBodyBuffer();
  assert.ok(buf.byteLength > 10000);
  // OOXML .docx is a ZIP archive starting with 'PK'
  assert.equal(buf.subarray(0, 2).toString('ascii'), 'PK');

  const postMock = createMockRes();
  await handleReportDocxRequest(createMockReq('POST'), postMock.res, process.cwd());
  assert.equal(postMock.res.statusCode, 405);

  const missingMock = createMockRes();
  await handleReportDocxRequest(
    createMockReq('GET'),
    missingMock.res,
    path.resolve(process.cwd(), 'nonexistent-folder-xyz')
  );
  assert.equal(missingMock.res.statusCode, 404);
});
