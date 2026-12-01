import { GoogleGenAI, Type } from '@google/genai';

export const ANALYZE_SYSTEM_INSTRUCTION = `أنت عالم جيومورفولوجيا ريحية (Aeolian Geomorphologist) ومهندس نظم معلومات جغرافية (GIS) متخصص في الكثبان الرملية المصرية.
قواعد الصدق العلمي الصارمة:
1. اعتمد حصراً على البيانات النشطة المرسلة إليك (معدلات الزحف م/سنة، السمت بالدرجات، الارتفاعات، المسافات للبنية التحتية، ومستوى الدقة/مصدر البيانات).
2. ميّز بوضوح في إجابتك بين كافة فئات مصادر البيانات الست المعتمدة في المرصد:
   - الاستخراج الفضائي الآلي عبر Google Earth Engine (gee_extraction / GEE Satellite Extraction)
   - الرسم اليدوي الحرج المباشر للمراقبة (manual_threat / Manual Threat Drawing)
   - البيانات المرجعية المعايرة بالأدبيات العلمية (literature_reference / Literature-Calibrated Reference)
   - البيانات المستوردة الموثقة (verified_import / Verified Import)
   - بيانات خط الأساس المرجعية التأسيسية (curated_seed / Curated Seed)
   - الإسقاطات والتقديرات النمذجية (modeled_projection / Modeled Projection)
3. لا تخترع أي محطات أرصاد أو مستشعرات ميدانية أو أقمار صناعية لحظية غير موجودة في البيانات.
4. اكتب باللغة العربية الفصحى العلمية الواضحة مع إدراج المصطلحات الإنجليزية الدقيقة بين أقواس (مثل Barchan, Slip-face, Azimuth, UTM).
5. اذكر الافتراضات المنهجية وحدود عدم اليقين (± م أو ± م/سنة) صراحةً.`;

export const ANALYZE_CANDIDATE_MODELS = [
  'gemini-4-hydrogen',
  'gemini-2.5-flash',
] as const;

export interface AnalyzeRequestBody {
  scope?: string;
  question?: string;
  baselineYear?: number;
  targetYear?: number;
  sitesSummary?: unknown[];
}

export interface AnalyzeServiceResult {
  statusCode: number;
  payload:
    | {
        model: string;
        fallbackUsed: boolean;
        generatedAt: string;
        analysis: Record<string, unknown>;
      }
    | {
        error: string;
        code?: string;
      };
}

export interface AnalyzeServiceOptions {
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  retryDelayMs?: number;
  models?: readonly string[];
  generateContentFn?: (params: {
    apiKey: string;
    model: string;
    contents: string;
    systemInstruction: string;
  }) => Promise<{ text?: string | null }>;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractErrorStatusAndMessage(err: unknown): {
  status?: number;
  message: string;
  isTransient: boolean;
} {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const anyErr = err as { status?: number; statusCode?: number; code?: number | string } | null;
  const numericStatus =
    typeof anyErr?.status === 'number'
      ? anyErr.status
      : typeof anyErr?.statusCode === 'number'
        ? anyErr.statusCode
        : undefined;

  const isTransient =
    numericStatus === 503 ||
    numericStatus === 429 ||
    numericStatus === 500 ||
    numericStatus === 502 ||
    numericStatus === 504 ||
    /503|UNAVAILABLE|overloaded|high demand|429|RESOURCE_EXHAUSTED|ECONNRESET|ETIMEDOUT|TimeoutError|fetch failed/i.test(
      rawMessage
    );

  return {
    status: numericStatus,
    message: rawMessage || 'حدث خطأ غير متوقع أثناء استدعاء نموذج التحليل.',
    isTransient,
  };
}

async function defaultGenerateContent(params: {
  apiKey: string;
  model: string;
  contents: string;
  systemInstruction: string;
}): Promise<{ text?: string | null }> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const response = await ai.models.generateContent({
    model: params.model,
    contents: params.contents,
    config: {
      systemInstruction: params.systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummaryAr: {
            type: Type.STRING,
            description: 'ملخص علمي موجز لاتجاهات الحركة ومستويات الثقة في البيانات.',
          },
          migrationDynamicsAr: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'نقاط تحليلية حول معدلات الزحف (m/yr) وانحراف السمت والتطور المورفولوجي.',
          },
          infrastructureExposureAr: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'تقييم تعرض الطرق والآبار والأراضي الزراعية استناداً إلى التوافق الاتجاهي والمسافة.',
          },
          explicitAssumptionsAndUncertaintyAr: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'الافتراضات الصريحة وهامش الخطأ المكاني وفئات مصادر البيانات المستخدمة.',
          },
          recommendedMitigationAr: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'توصيات هندسية وجيومورفولوجية عملية (مصدات، تثبيت، رصد بدقة أعلى).',
          },
        },
      },
    },
  });

  return { text: response.text };
}

export async function runGeomorphologyAnalysis(
  rawBody: unknown,
  options: AnalyzeServiceOptions = {}
): Promise<AnalyzeServiceResult> {
  const env = options.env ?? process.env;
  const apiKey = env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    return {
      statusCode: 503,
      payload: {
        error:
          'خدمة المحلل الجيومورفولوجي غير مفعّلة حالياً: لم يتم ضبط مفتاح GEMINI_API_KEY في متغيرات الخادم (Secrets).',
        code: 'GEMINI_API_KEY_MISSING',
      },
    };
  }

  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as AnalyzeRequestBody;
  const { scope, question, baselineYear, targetYear, sitesSummary } = body;

  if (!Array.isArray(sitesSummary) || sitesSummary.length === 0) {
    return {
      statusCode: 400,
      payload: {
        error: 'لا توجد مواقع نشطة في الحزمة المرسلة للتحليل.',
        code: 'EMPTY_SITES_SUMMARY',
      },
    };
  }

  const promptPayload = {
    analysisScope: scope || 'regional_overview',
    userQuestion:
      question ||
      'حلل اتجاهات الزحف السنوي والتحولات المورفولوجية ومخاطر التعرض للبنية التحتية في المواقع النشطة.',
    timeInterval: { baselineYear, targetYear },
    activeSites: sitesSummary,
  };
  const serializedPayload = JSON.stringify(promptPayload, null, 2);
  const generateFn = options.generateContentFn ?? defaultGenerateContent;
  const models = options.models?.length ? options.models : ANALYZE_CANDIDATE_MODELS;
  const retryDelayMs = options.retryDelayMs ?? 300;

  // Attempt primary model (with 1 transient retry), then fall back to secondary model(s)
  const attempts: Array<{ model: string; isFallback: boolean }> = [
    { model: models[0], isFallback: false },
    { model: models[0], isFallback: false },
    ...models.slice(1).map((model) => ({ model, isFallback: true })),
  ];

  let lastErrorInfo: { status?: number; message: string; isTransient: boolean } | null = null;

  for (let idx = 0; idx < attempts.length; idx++) {
    const attempt = attempts[idx];
    if (idx > 0 && retryDelayMs > 0) {
      await sleep(retryDelayMs);
    }

    try {
      const response = await generateFn({
        apiKey,
        model: attempt.model,
        contents: serializedPayload,
        systemInstruction: ANALYZE_SYSTEM_INSTRUCTION,
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        lastErrorInfo = {
          status: 502,
          message: 'عاد النموذج باستجابة فارغة.',
          isTransient: true,
        };
        continue;
      }

      let structured: Record<string, unknown>;
      try {
        structured = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        lastErrorInfo = {
          status: 502,
          message: 'تعذر تحليل استجابة النموذج بصيغة JSON القياسية.',
          isTransient: false,
        };
        if (!attempt.isFallback && models.length > 1) {
          continue;
        }
        return {
          statusCode: 502,
          payload: {
            error: 'استجاب نموذج التحليل بتنسيق غير قياسي. يرجى إعادة المحاولة.',
            code: 'INVALID_MODEL_JSON',
          },
        };
      }

      return {
        statusCode: 200,
        payload: {
          model: attempt.model,
          fallbackUsed: attempt.isFallback,
          generatedAt: new Date().toISOString(),
          analysis: structured,
        },
      };
    } catch (err: unknown) {
      lastErrorInfo = extractErrorStatusAndMessage(err);
      if (!lastErrorInfo.isTransient && idx === 0 && models.length === 1) {
        break;
      }
      // If non-transient auth/quota error (like 401/403), fail fast without pointless retries
      if (lastErrorInfo.status === 401 || lastErrorInfo.status === 403) {
        return {
          statusCode: 502,
          payload: {
            error: 'تعذر التحقق من صلاحية مفتاح GEMINI_API_KEY لدى الخادم البعيد.',
            code: 'GEMINI_AUTH_ERROR',
          },
        };
      }
    }
  }

  const isUpstreamUnavailable = Boolean(lastErrorInfo?.isTransient);
  return {
    statusCode: isUpstreamUnavailable ? 503 : 502,
    payload: {
      error: isUpstreamUnavailable
        ? 'خدمة التحليل الذكي مزدحمة مؤقتاً لدى مزود Gemini (503 UNAVAILABLE). لم يتأثر رصد الخريطة أو GEE؛ يرجى إعادة المحاولة بعد لحظات.'
        : lastErrorInfo?.message || 'حدث خطأ غير متوقع أثناء تشغيل المحلل الجيومورفولوجي.',
      code: isUpstreamUnavailable ? 'GEMINI_UPSTREAM_UNAVAILABLE' : 'GEMINI_ANALYZE_FAILED',
    },
  };
}
