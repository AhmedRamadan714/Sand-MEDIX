export interface ParsedApiResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage: string | null;
  isHtmlFallback: boolean;
}

/**
 * Safely parses a fetch Response from `/api/*`.
 * Prevents raw `Unexpected token '<', "<!doctype "... is not valid JSON` crashes
 * when a server or proxy falls back to HTML (SPA index.html / gateway error page).
 */
export async function parseApiJsonResponse<T>(
  resp: Response,
  endpointPath: string
): Promise<ParsedApiResponse<T>> {
  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  const rawText = await resp.text();
  const trimmed = rawText.trim();

  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html');

  if (looksLikeHtml) {
    return {
      ok: false,
      status: resp.status,
      data: null,
      isHtmlFallback: true,
      errorMessage: `المسار ${endpointPath} أعاد صفحة HTML بدلاً من JSON (HTTP ${resp.status}). تأكد من أن مسارات /api/* مسجّلة على الخادم الفعلي (server.ts) قبل وسيط SPA.`,
    };
  }

  if (!trimmed) {
    return {
      ok: false,
      status: resp.status,
      data: null,
      isHtmlFallback: false,
      errorMessage: resp.ok
        ? `استجابة فارغة غير متوقعة من ${endpointPath}.`
        : `تعذر إتمام الطلب على ${endpointPath} (HTTP ${resp.status}).`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & { error?: string; message?: string };
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        data: parsed,
        isHtmlFallback: false,
        errorMessage:
          parsed?.error ||
          parsed?.message ||
          `فشل طلب ${endpointPath} برمز الحالة HTTP ${resp.status}.`,
      };
    }

    return {
      ok: true,
      status: resp.status,
      data: parsed,
      isHtmlFallback: false,
      errorMessage: null,
    };
  } catch {
    return {
      ok: false,
      status: resp.status,
      data: null,
      isHtmlFallback: false,
      errorMessage: `أعاد الخادم استجابة غير صالحة كـ JSON من ${endpointPath} (HTTP ${resp.status}): ${trimmed.slice(0, 140)}`,
    };
  }
}
