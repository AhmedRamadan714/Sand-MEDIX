import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  GeeApiError,
  inspectGeeCredentials,
  runGeeDuneExtraction,
  validateGeeExtractInput,
} from './server/geeService.ts';
import {
  fetchRegionalEgyptWindSummary,
  fetchWindForecastForLocation,
  validateWindCoords,
} from './server/windService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const distPath = path.resolve(__dirname, 'dist');
const distIndexPath = path.join(distPath, 'index.html');
const isProduction =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  Boolean(process.env.K_SERVICE);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Ensure API responses are never cached or rewritten as HTML by browsers/proxies
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'egypt-dune-observatory' });
  });

  app.get('/api/gee/status', (_req, res) => {
    try {
      const { status } = inspectGeeCredentials(process.env);
      res.type('application/json').json(status);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'تعذر فحص إعدادات Google Earth Engine.';
      res.type('application/json').json({
        configured: false,
        authMode: 'unconfigured',
        projectId: null,
        missingVars: [],
        messageAr: msg,
        messageEn: msg,
      });
    }
  });

  app.get('/api/wind/regions', async (_req, res) => {
    try {
      const summary = await fetchRegionalEgyptWindSummary(process.env);
      res.type('application/json').json(summary);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'تعذر جلب ملخص الرياح الإقليمي.';
      res.type('application/json').json({
        availableCount: 0,
        regions: [],
        fetchedAtIso: new Date().toISOString(),
        errorAr: msg,
      });
    }
  });

  app.get('/api/wind', async (req, res) => {
    const valid = validateWindCoords(req.query.lat, req.query.lon);
    if (!valid.ok) {
      res.type('application/json').status(400).json({
        available: false,
        provider: 'unavailable',
        errorAr: valid.errorAr,
      });
      return;
    }

    try {
      const forecast = await fetchWindForecastForLocation(valid.lat, valid.lon, process.env);
      res.type('application/json').json(forecast);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'تعذر جلب بيانات الرياح الحية للموقع.';
      res.type('application/json').json({
        available: false,
        provider: 'unavailable',
        providerLabelAr: 'خدمة الرياح غير متاحة',
        lat: valid.lat,
        lon: valid.lon,
        timezone: 'Africa/Cairo',
        fetchedAtIso: new Date().toISOString(),
        current: null,
        hourly: [],
        daily: [],
        errorAr: msg,
      });
    }
  });

  app.post('/api/gee/extract-dunes', async (req, res) => {
    const validation = validateGeeExtractInput(req.body);
    if (!validation.ok) {
      res.type('application/json').status(400).json({
        error: validation.errorAr,
      });
      return;
    }

    try {
      const result = await runGeeDuneExtraction(validation.data, process.env);
      if (!result.ok) {
        res.type('application/json').status(result.statusCode).json({
          configured: false,
          status: result.status,
          error: result.status.messageAr,
        });
        return;
      }

      res.type('application/json').json(result.geojson);
    } catch (err: unknown) {
      const statusCode = err instanceof GeeApiError ? err.statusCode : 422;
      const message =
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء الاتصال بخدمة Google Earth Engine.';
      res.type('application/json').status(statusCode).json({ error: message });
    }
  });

  app.post('/api/analyze', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(500).json({
        error:
          'لم يتم ضبط مفتاح GEMINI_API_KEY في الخادم. يرجى إعداده في لوحة Secrets لتشغيل التحليل الجيومورفولوجي.',
      });
      return;
    }

    const { scope, question, baselineYear, targetYear, sitesSummary } = req.body ?? {};
    if (!Array.isArray(sitesSummary) || sitesSummary.length === 0) {
      res.status(400).json({
        error: 'لا توجد مواقع نشطة في الحزمة المرسلة للتحليل.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = `أنت عالم جيومورفولوجيا ريحية (Aeolian Geomorphologist) ومهندس نظم معلومات جغرافية (GIS) متخصص في الكثبان الرملية المصرية.
قواعد الصدق العلمي الصارمة:
1. اعتمد حصراً على البيانات النشطة المرسلة إليك (معدلات الزحف م/سنة، السمت بالدرجات، الارتفاعات، المسافات للبنية التحتية، ومستوى الدقة/مصدر البيانات).
2. ميّز بوضوح في إجابتك بين: (أ) البيانات المستوردة الموثقة (Verified Import)، (ب) بيانات خط الأساس المرجعية (Curated Seed)، و(ج) الإسقاطات النمذجية (Modeled Projection).
3. لا تخترع أي محطات أرصاد أو مستشعرات ميدانية أو أقمار صناعية لحظية غير موجودة في البيانات.
4. اكتب باللغة العربية الفصحى العلمية الواضحة مع إدراج المصطلحات الإنجليزية الدقيقة بين أقواس (مثل Barchan, Slip-face, Azimuth, UTM).
5. اذكر الافتراضات المنهجية وحدود عدم اليقين (± م أو ± م/سنة) صراحةً.`;

      const promptPayload = {
        analysisScope: scope || 'regional_overview',
        userQuestion:
          question ||
          'حلل اتجاهات الزحف السنوي والتحولات المورفولوجية ومخاطر التعرض للبنية التحتية في المواقع النشطة.',
        timeInterval: { baselineYear, targetYear },
        activeSites: sitesSummary,
      };

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify(promptPayload, null, 2),
        config: {
          systemInstruction,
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
                description: 'نقاط تحليلية حول معدلات الزحف (m/yr) وانحراف السمت والتطور المورفولوجي.',
              },
              infrastructureExposureAr: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'تقييم تعرض الطرق والآبار والأراضي الزراعية استناداً إلى التوافق الاتجاهي والمسافة.',
              },
              explicitAssumptionsAndUncertaintyAr: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'الافتراضات الصريحة وهامش الخطأ المكاني وفئات مصادر البيانات المستخدمة.',
              },
              recommendedMitigationAr: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'توصيات هندسية وجيومورفولوجية عملية (مصدات، تثبيت، رصد بدقة أعلى).',
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'عاد النموذج باستجابة فارغة. يرجى إعادة المحاولة.',
        });
        return;
      }

      const structured = JSON.parse(rawText);
      res.json({
        model: 'gemini-4-hydrogen',
        generatedAt: new Date().toISOString(),
        analysis: structured,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'حدث خطأ غير متوقع أثناء استدعاء Gemini API.';
      res.status(502).json({ error: message });
    }
  });

  // Guarantee that no unmatched or failing /api/* route ever falls through to Vite/SPA HTML
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `المسار ${req.originalUrl} غير موجود على الخادم.`,
    });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        const message =
          err instanceof Error
            ? err.message
            : 'حدث خطأ غير متوقع في معالجة طلب API.';
        res.status(500).json({ error: message });
        return;
      }
      next(err);
    }
  );

  if (!isProduction || !fs.existsSync(distIndexPath)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        res.type('application/json').status(404).json({
          error: `المسار ${req.originalUrl} غير موجود على الخادم.`,
        });
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Egypt Dune Observatory running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Egypt Dune Observatory server:', err);
  process.exit(1);
});
