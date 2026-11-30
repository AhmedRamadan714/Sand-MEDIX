import test from 'node:test';
import assert from 'node:assert/strict';
import { parseApiJsonResponse } from './apiResponse.ts';

test('parseApiJsonResponse detects HTML SPA fallback safely instead of throwing SyntaxError', async () => {
  const htmlResp = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  const parsed = await parseApiJsonResponse(htmlResp, '/api/gee/extract-dunes');
  assert.equal(parsed.ok, false);
  assert.equal(parsed.isHtmlFallback, true);
  assert.ok(parsed.errorMessage?.includes('/api/gee/extract-dunes'));
  assert.ok(parsed.errorMessage?.includes('HTML'));
});

test('parseApiJsonResponse extracts server JSON error on HTTP 502/503 without losing payload', async () => {
  const errResp = new Response(
    JSON.stringify({
      configured: false,
      error: 'ربط Google Earth Engine غير مفعّل.',
    }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }
  );
  const parsed = await parseApiJsonResponse<{ configured?: boolean; error?: string }>(
    errResp,
    '/api/gee/extract-dunes'
  );
  assert.equal(parsed.ok, false);
  assert.equal(parsed.status, 503);
  assert.equal(parsed.isHtmlFallback, false);
  assert.equal(parsed.data?.configured, false);
  assert.equal(parsed.errorMessage, 'ربط Google Earth Engine غير مفعّل.');
});
