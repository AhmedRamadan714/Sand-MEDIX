import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runGeomorphologyAnalysis } from './server/analyzeService.ts';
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

  app.get('/api/report/docx', (_req, res) => {
    const fileNameAr = 'تقرير_مرصد_الكثبان_الرملية_في_مصر.docx';
    const candidates = [
      path.resolve(__dirname, fileNameAr),
      path.join(distPath, fileNameAr),
      path.resolve(__dirname, 'public', fileNameAr),
    ];
    const resolved = candidates.find((candidate) => fs.existsSync(candidate));
    if (!resolved) {
      res.status(404).json({
        error: 'ملف التقرير الأكاديمي (.docx) غير متوفر حالياً على الخادم.',
      });
      return;
    }

    const encodedArName = encodeURIComponent(fileNameAr);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Egypt_Dune_Observatory_Report.docx"; filename*=UTF-8''${encodedArName}`
    );
    res.sendFile(resolved);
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
    const result = await runGeomorphologyAnalysis(req.body, { env: process.env });
    res.type('application/json').status(result.statusCode).json(result.payload);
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
    app.use((req, res, next) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api') &&
        !req.path.startsWith('/assets/') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/@') &&
        !path.extname(req.path)
      ) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      next();
    });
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
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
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
      if (req.path.startsWith('/assets/')) {
        res.status(404).type('text/plain').send('Asset not found');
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
