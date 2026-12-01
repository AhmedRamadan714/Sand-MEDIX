import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface GeeStatusInfo {
  configured: boolean;
  authMode: 'service_account_env' | 'adc_file' | 'unconfigured';
  projectId: string | null;
  missingVars: string[];
  messageAr: string;
  messageEn: string;
}

export interface GeeExtractInput {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  startYear: number;
  endYear: number;
}

interface ResolvedGeeCredentials {
  clientEmail: string;
  privateKey: string;
  projectId: string;
  authMode: 'service_account_env' | 'adc_file';
}

const GEE_SCOPE = 'https://www.googleapis.com/auth/earthengine';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export class GeeApiError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 422) {
    super(message);
    this.name = 'GeeApiError';
    this.statusCode = statusCode;
  }
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Extracts a clean service account email even if the user accidentally pasted
 * a JSON snippet line like `client_email": "name@proj.iam.gserviceaccount.com",`.
 */
export function normalizeServiceAccountEmail(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : trimmed.replace(/^["']|["',]+$/g, '').trim();
}

/**
 * Extracts a clean PEM private key even if pasted with JSON key wrapper
 * (`"private_key": "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n",`),
 * escaped `\n`, or surrounding quotes.
 */
export function normalizePrivateKey(raw: string): string {
  let cleaned = raw.trim();
  if (!cleaned) return '';

  // Remove optional JSON field prefix like `"private_key":` or `private_key":`
  cleaned = cleaned.replace(/^"?private_key"?\s*:\s*/i, '').trim();
  // Remove trailing comma and surrounding quotes
  cleaned = cleaned.replace(/,+\s*$/, '').replace(/^["']|["']$/g, '').trim();
  // Convert escaped newlines (including double-escaped \\n) into real newlines
  cleaned = cleaned.replace(/\\+n/g, '\n').replace(/\r\n/g, '\n');

  const pemMatch = cleaned.match(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/
  );
  if (pemMatch) {
    return `${pemMatch[0].trim()}\n`;
  }
  return cleaned;
}

export function normalizeProjectId(raw: string): string {
  let cleaned = raw.trim();
  if (!cleaned) return '';
  cleaned = cleaned.replace(/^"?project_id"?\s*:\s*/i, '').trim();
  cleaned = cleaned.replace(/,+\s*$/, '').replace(/^["']|["']$/g, '').trim();
  return cleaned;
}

function tryParseServiceAccountJson(raw: string): {
  client_email?: string;
  private_key?: string;
  project_id?: string;
} | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      client_email?: unknown;
      private_key?: unknown;
      project_id?: unknown;
    };
    if (typeof parsed.client_email === 'string' && typeof parsed.private_key === 'string') {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key,
        project_id: typeof parsed.project_id === 'string' ? parsed.project_id : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function inspectGeeCredentials(
  env: Record<string, string | undefined> = process.env
): { status: GeeStatusInfo; credentials: ResolvedGeeCredentials | null } {
  const rawEmail = (env.GEE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const rawKey = (env.GEE_PRIVATE_KEY || '').trim();
  const adcValue = (env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  const explicitProject = normalizeProjectId(
    env.GEE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || ''
  );

  // 0. Full JSON object pasted directly into GEE_PRIVATE_KEY or GOOGLE_APPLICATION_CREDENTIALS
  const inlineJson = tryParseServiceAccountJson(rawKey) || tryParseServiceAccountJson(adcValue);
  if (inlineJson?.client_email && inlineJson?.private_key) {
    const email = normalizeServiceAccountEmail(inlineJson.client_email);
    const privateKey = normalizePrivateKey(inlineJson.private_key);
    const projectId =
      explicitProject ||
      normalizeProjectId(inlineJson.project_id || '') ||
      email.split('@')[1]?.split('.')[0] ||
      'earthengine-legacy';
    return {
      status: {
        configured: true,
        authMode: 'service_account_env',
        projectId,
        missingVars: [],
        messageAr: `اتصال Google Earth Engine مهيأ عبر حساب الخدمة (${email}) ومشروع ${projectId}.`,
        messageEn: `Google Earth Engine configured via service account JSON (project: ${projectId}).`,
      },
      credentials: {
        clientEmail: email,
        privateKey,
        projectId,
        authMode: 'service_account_env',
      },
    };
  }

  // 1. Direct env var service account pair
  if (rawEmail && rawKey) {
    const email = normalizeServiceAccountEmail(rawEmail);
    const privateKey = normalizePrivateKey(rawKey);
    const projectId =
      explicitProject || email.split('@')[1]?.split('.')[0] || 'earthengine-legacy';
    return {
      status: {
        configured: true,
        authMode: 'service_account_env',
        projectId,
        missingVars: [],
        messageAr: `اتصال Google Earth Engine مهيأ عبر حساب الخدمة (${email}) ومشروع ${projectId}.`,
        messageEn: `Google Earth Engine configured via service account env vars (project: ${projectId}).`,
      },
      credentials: {
        clientEmail: email,
        privateKey,
        projectId,
        authMode: 'service_account_env',
      },
    };
  }

  // 2. GOOGLE_APPLICATION_CREDENTIALS JSON file
  if (adcValue) {
    const resolvedPath = path.resolve(adcValue);
    if (fs.existsSync(resolvedPath)) {
      try {
        const rawJson = JSON.parse(fs.readFileSync(resolvedPath, 'utf8')) as {
          client_email?: string;
          private_key?: string;
          project_id?: string;
        };
        if (rawJson.client_email && rawJson.private_key) {
          const email = normalizeServiceAccountEmail(rawJson.client_email);
          const projectId =
            explicitProject || normalizeProjectId(rawJson.project_id || '') || 'earthengine-legacy';
          return {
            status: {
              configured: true,
              authMode: 'adc_file',
              projectId,
              missingVars: [],
              messageAr: `اتصال Google Earth Engine مهيأ عبر ملف GOOGLE_APPLICATION_CREDENTIALS (${email}).`,
              messageEn: `Google Earth Engine configured via ADC service account file (project: ${projectId}).`,
            },
            credentials: {
              clientEmail: email,
              privateKey: normalizePrivateKey(rawJson.private_key),
              projectId,
              authMode: 'adc_file',
            },
          };
        }
      } catch {
        // Fall through to explicit unconfigured response
      }
    }
  }

  const missingVars: string[] = [];
  if (!rawEmail) missingVars.push('GEE_SERVICE_ACCOUNT_EMAIL');
  if (!rawKey) missingVars.push('GEE_PRIVATE_KEY');
  if (!adcValue) missingVars.push('GOOGLE_APPLICATION_CREDENTIALS (أو بديل لها)');
  if (!explicitProject) missingVars.push('GEE_PROJECT_ID (اختياري/موصى به)');

  return {
    status: {
      configured: false,
      authMode: 'unconfigured',
      projectId: null,
      missingVars,
      messageAr:
        'ربط Google Earth Engine API غير مفعّل حالياً في بيئة الخادم. لتشغيل الاستخراج الحقيقي من Sentinel-2 وCopernicus DEM، أضف (GEE_SERVICE_ACCOUNT_EMAIL و GEE_PRIVATE_KEY) أو مسار GOOGLE_APPLICATION_CREDENTIALS مع تفعيل Earth Engine API للمشروع. لم يتم توليد أي بيانات فضائية وهمية.',
      messageEn:
        'Google Earth Engine API credentials are not configured on the server. Provide GEE_SERVICE_ACCOUNT_EMAIL + GEE_PRIVATE_KEY or GOOGLE_APPLICATION_CREDENTIALS (plus GEE_PROJECT_ID) in Secrets/env. No synthetic extraction data was generated.',
    },
    credentials: null,
  };
}

export function validateGeeExtractInput(raw: unknown): {
  ok: true;
  data: GeeExtractInput;
} | {
  ok: false;
  errorAr: string;
} {
  const b = (raw ?? {}) as Record<string, unknown>;
  const minLon = Number(b.minLon);
  const minLat = Number(b.minLat);
  const maxLon = Number(b.maxLon);
  const maxLat = Number(b.maxLat);
  const startYear = Number(b.startYear);
  const endYear = Number(b.endYear);

  if ([minLon, minLat, maxLon, maxLat, startYear, endYear].some((v) => !Number.isFinite(v))) {
    return {
      ok: false,
      errorAr: 'معاملات النطاق الجغرافي أو السنوات غير صالحة أو ناقصة.',
    };
  }

  if (minLat < 20 || maxLat > 33 || minLon < 23 || maxLon > 37) {
    return {
      ok: false,
      errorAr: 'يجب أن يقع النطاق الجغرافي بالكامل داخل حدود مصر (20°–33°N, 23°–37°E).',
    };
  }

  if (minLon >= maxLon || minLat >= maxLat) {
    return {
      ok: false,
      errorAr: 'يجب أن يكون minLon < maxLon و minLat < maxLat.',
    };
  }

  if (maxLon - minLon > 0.45 || maxLat - minLat > 0.45) {
    return {
      ok: false,
      errorAr:
        'نطاق المسح يتجاوز الحد الأقصى المسموح للاستعلام الفوري (0.45° × 0.45°) للحفاظ على دقة 10 أمتار دون تقليل تلقائي في GEE. يرجى تقليص الإطار.',
    };
  }

  const maxAllowedYear = new Date().getUTCFullYear();
  if (
    !Number.isInteger(startYear) ||
    !Number.isInteger(endYear) ||
    startYear < 2015 ||
    endYear > maxAllowedYear ||
    startYear >= endYear
  ) {
    return {
      ok: false,
      errorAr: `يجب أن تكون السنوات صحيحة ضمن تغطية Sentinel-2 (من 2015 حتى ${maxAllowedYear}) مع startYear < endYear.`,
    };
  }

  return {
    ok: true,
    data: { minLon, minLat, maxLon, maxLat, startYear, endYear },
  };
}

async function fetchGoogleAccessToken(creds: ResolvedGeeCredentials): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = toBase64Url(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: GEE_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  let signature: string;
  try {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    signature = toBase64Url(signer.sign(creds.privateKey));
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new GeeApiError(
      `صيغة المفتاح الخاص GEE_PRIVATE_KEY غير صالحة لتوقيع JWT (${detail}). تأكد من نسخ كتلة BEGIN/END PRIVATE KEY كاملة.`,
      400
    );
  }
  const assertion = `${signingInput}.${signature}`;

  const resp = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new GeeApiError(
      `Google OAuth2 token error (${resp.status}): ${errText.slice(0, 300)}`,
      401
    );
  }

  const json = (await resp.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new GeeApiError('لم يُعد خادم مصادقة Google رمز access_token.', 401);
  }
  return json.access_token;
}

/**
 * Builds an Earth Engine REST v1 serialized expression DAG to extract bare-sand dune polygons
 * using Sentinel-2 L2A (or S2 TOA for <=2017) quartz-sand spectral brightness & Blue-Red/SWIR
 * chromaticity (excluding pale concrete, limestone hamada, dark rock, and oasis/urban buffers),
 * Copernicus DEM gentle cliff exclusion (slope < 18 deg), morphological opening+closing
 * (focalMin 12m -> focalMax 22m -> focalMin 10m), 10m vectorization (eightConnected: true),
 * and Geometry.simplify smoothing.
 */
export function buildGeeSandDuneVectorExpression(
  bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number },
  year: number
) {
  const s2CollectionId =
    year >= 2018 ? 'COPERNICUS/S2_SR_HARMONIZED' : 'COPERNICUS/S2_HARMONIZED';

  const imgConst = (value: number) => ({
    functionInvocationValue: {
      functionName: 'Image.constant',
      arguments: { value: { constantValue: value } },
    },
  });

  const imgAnd = (image1Ref: string, image2Node: Record<string, unknown>) => ({
    functionInvocationValue: {
      functionName: 'Image.and',
      arguments: {
        image1: { valueReference: image1Ref },
        image2: image2Node,
      },
    },
  });

  const imgGtConst = (imageRef: string, threshold: number) => ({
    functionInvocationValue: {
      functionName: 'Image.gt',
      arguments: {
        image1: { valueReference: imageRef },
        image2: imgConst(threshold),
      },
    },
  });

  const imgLtConst = (imageRef: string, threshold: number) => ({
    functionInvocationValue: {
      functionName: 'Image.lt',
      arguments: {
        image1: { valueReference: imageRef },
        image2: imgConst(threshold),
      },
    },
  });

  return {
    result: 'smoothedVectors',
    values: {
      geom: {
        functionInvocationValue: {
          functionName: 'GeometryConstructors.BBox',
          arguments: {
            west: { constantValue: bbox.minLon },
            south: { constantValue: bbox.minLat },
            east: { constantValue: bbox.maxLon },
            north: { constantValue: bbox.maxLat },
          },
        },
      },
      s2col: {
        functionInvocationValue: {
          functionName: 'ImageCollection.load',
          arguments: {
            id: { constantValue: s2CollectionId },
          },
        },
      },
      s2ByBounds: {
        functionInvocationValue: {
          functionName: 'Collection.filter',
          arguments: {
            collection: { valueReference: 's2col' },
            filter: {
              functionInvocationValue: {
                functionName: 'Filter.intersects',
                arguments: {
                  leftField: { constantValue: '.geo' },
                  rightValue: { valueReference: 'geom' },
                },
              },
            },
          },
        },
      },
      s2ByDate: {
        functionInvocationValue: {
          functionName: 'Collection.filter',
          arguments: {
            collection: { valueReference: 's2ByBounds' },
            filter: {
              functionInvocationValue: {
                functionName: 'Filter.dateRangeContains',
                arguments: {
                  leftValue: {
                    functionInvocationValue: {
                      functionName: 'DateRange',
                      arguments: {
                        start: { constantValue: `${year}-06-01T00:00:00Z` },
                        end: { constantValue: `${year}-09-15T23:59:59Z` },
                      },
                    },
                  },
                  rightField: { constantValue: 'system:time_start' },
                },
              },
            },
          },
        },
      },
      s2LowCloud: {
        functionInvocationValue: {
          functionName: 'Collection.filter',
          arguments: {
            collection: { valueReference: 's2ByDate' },
            filter: {
              functionInvocationValue: {
                functionName: 'Filter.lessThan',
                arguments: {
                  leftField: { constantValue: 'CLOUDY_PIXEL_PERCENTAGE' },
                  rightValue: { constantValue: 15 },
                },
              },
            },
          },
        },
      },
      s2ImgBands: {
        functionInvocationValue: {
          functionName: 'Image.select',
          arguments: {
            input: { argumentReference: '_s2_img' },
            bandSelectors: {
              constantValue: ['B2', 'B3', 'B4', 'B8', 'B11'],
            },
          },
        },
      },
      s2FiveBands: {
        functionInvocationValue: {
          functionName: 'Collection.map',
          arguments: {
            collection: { valueReference: 's2LowCloud' },
            baseAlgorithm: {
              functionDefinitionValue: {
                argumentNames: ['_s2_img'],
                body: 's2ImgBands',
              },
            },
          },
        },
      },
      s2MedianAll: {
        functionInvocationValue: {
          functionName: 'ImageCollection.reduce',
          arguments: {
            collection: { valueReference: 's2FiveBands' },
            reducer: {
              functionInvocationValue: {
                functionName: 'Reducer.median',
                arguments: {},
              },
            },
          },
        },
      },
      s2Median: {
        functionInvocationValue: {
          functionName: 'Image.select',
          arguments: {
            input: { valueReference: 's2MedianAll' },
            bandSelectors: {
              constantValue: ['B2_median', 'B3_median', 'B4_median', 'B8_median', 'B11_median'],
            },
          },
        },
      },
      b2Band: {
        functionInvocationValue: {
          functionName: 'Image.select',
          arguments: {
            input: { valueReference: 's2Median' },
            bandSelectors: { constantValue: ['B2_median'] },
          },
        },
      },
      b4Band: {
        functionInvocationValue: {
          functionName: 'Image.select',
          arguments: {
            input: { valueReference: 's2Median' },
            bandSelectors: { constantValue: ['B4_median'] },
          },
        },
      },
      b8Band: {
        functionInvocationValue: {
          functionName: 'Image.select',
          arguments: {
            input: { valueReference: 's2Median' },
            bandSelectors: { constantValue: ['B8_median'] },
          },
        },
      },
      b11Band: {
        functionInvocationValue: {
          functionName: 'Image.select',
          arguments: {
            input: { valueReference: 's2Median' },
            bandSelectors: { constantValue: ['B11_median'] },
          },
        },
      },
      b4PlusB8: {
        functionInvocationValue: {
          functionName: 'Image.add',
          arguments: {
            image1: { valueReference: 'b4Band' },
            image2: { valueReference: 'b8Band' },
          },
        },
      },
      sandBrightnessSum: {
        functionInvocationValue: {
          functionName: 'Image.add',
          arguments: {
            image1: { valueReference: 'b4PlusB8' },
            image2: { valueReference: 'b11Band' },
          },
        },
      },
      sandBrightness: {
        functionInvocationValue: {
          functionName: 'Image.divide',
          arguments: {
            image1: { valueReference: 'sandBrightnessSum' },
            image2: imgConst(3.0),
          },
        },
      },
      ndvi: {
        functionInvocationValue: {
          functionName: 'Image.normalizedDifference',
          arguments: {
            input: { valueReference: 's2Median' },
            bandNames: { constantValue: ['B8_median', 'B4_median'] },
          },
        },
      },
      swirGreenRatio: {
        functionInvocationValue: {
          functionName: 'Image.normalizedDifference',
          arguments: {
            input: { valueReference: 's2Median' },
            bandNames: { constantValue: ['B11_median', 'B3_median'] },
          },
        },
      },
      redGreenRatio: {
        functionInvocationValue: {
          functionName: 'Image.normalizedDifference',
          arguments: {
            input: { valueReference: 's2Median' },
            bandNames: { constantValue: ['B4_median', 'B3_median'] },
          },
        },
      },
      redBlueRatio: {
        functionInvocationValue: {
          functionName: 'Image.normalizedDifference',
          arguments: {
            input: { valueReference: 's2Median' },
            bandNames: { constantValue: ['B4_median', 'B2_median'] },
          },
        },
      },
      swirBlueRatio: {
        functionInvocationValue: {
          functionName: 'Image.normalizedDifference',
          arguments: {
            input: { valueReference: 's2Median' },
            bandNames: { constantValue: ['B11_median', 'B2_median'] },
          },
        },
      },
      demCol: {
        functionInvocationValue: {
          functionName: 'ImageCollection.load',
          arguments: {
            id: { constantValue: 'COPERNICUS/DEM/GLO30' },
          },
        },
      },
      demMosaicAll: {
        functionInvocationValue: {
          functionName: 'ImageCollection.mosaic',
          arguments: {
            collection: { valueReference: 'demCol' },
          },
        },
      },
      demMosaic: {
        functionInvocationValue: {
          functionName: 'Image.select',
          arguments: {
            input: { valueReference: 'demMosaicAll' },
            bandSelectors: { constantValue: ['DEM'] },
          },
        },
      },
      demProjected: {
        functionInvocationValue: {
          functionName: 'Image.setDefaultProjection',
          arguments: {
            image: { valueReference: 'demMosaic' },
            crs: {
              functionInvocationValue: {
                functionName: 'Projection',
                arguments: {
                  crs: { constantValue: 'EPSG:4326' },
                },
              },
            },
            scale: { constantValue: 30 },
          },
        },
      },
      slope: {
        functionInvocationValue: {
          functionName: 'Terrain.slope',
          arguments: {
            input: { valueReference: 'demProjected' },
          },
        },
      },
      // Spectral isolation: iron-stained quartz dune sand (strong Red/SWIR vs Blue, bright, low NDVI, excludes urban roofs, limestone pavement & rock)
      condNdvi: imgLtConst('ndvi', 0.08),
      condSwirGreen: imgGtConst('swirGreenRatio', 0.19),
      condRedGreen: imgGtConst('redGreenRatio', 0.11),
      condRedBlue: imgGtConst('redBlueRatio', 0.25),
      condSwirBlue: imgGtConst('swirBlueRatio', 0.38),
      condB2Upper: imgLtConst('b2Band', 1700),
      condB4: imgGtConst('b4Band', 2000),
      condB8: imgGtConst('b8Band', 2400),
      condB11: imgGtConst('b11Band', 3100),
      condBrightness: imgGtConst('sandBrightness', 2600),
      // Gentle upper slope guard excludes steep rocky cliffs without hollowing dune tops
      condNotCliff: imgLtConst('slope', 18.0),
      spectralBandAnd1: imgAnd('condNdvi', { valueReference: 'condSwirGreen' }),
      spectralBandAnd2: imgAnd('condRedGreen', { valueReference: 'condRedBlue' }),
      spectralBandAnd3: imgAnd('condSwirBlue', { valueReference: 'condB2Upper' }),
      spectralBandAnd4: imgAnd('condB4', { valueReference: 'condB8' }),
      spectralBandAnd5: imgAnd('condB11', { valueReference: 'condBrightness' }),
      spectralPairA: imgAnd('spectralBandAnd1', { valueReference: 'spectralBandAnd2' }),
      spectralPairB: imgAnd('spectralBandAnd3', { valueReference: 'spectralBandAnd4' }),
      spectralPairC: imgAnd('spectralBandAnd5', { valueReference: 'condNotCliff' }),
      spectralTripletAB: imgAnd('spectralPairA', { valueReference: 'spectralPairB' }),
      bareSandMask: imgAnd('spectralTripletAB', { valueReference: 'spectralPairC' }),
      clippedSandMask: {
        functionInvocationValue: {
          functionName: 'Image.clip',
          arguments: {
            input: { valueReference: 'bareSandMask' },
            geometry: { valueReference: 'geom' },
          },
        },
      },
      unmaskedSand: {
        functionInvocationValue: {
          functionName: 'Image.unmask',
          arguments: {
            input: { valueReference: 'clippedSandMask' },
            value: imgConst(0),
            sameFootprint: { constantValue: true },
          },
        },
      },
      // Fast Morphological Opening + Closing (-12m -> +22m -> -10m = 0m net): erases narrow urban/rock slivers, fills dune cores, smooths crescent edges
      erodedSand: {
        functionInvocationValue: {
          functionName: 'Image.focalMin',
          arguments: {
            image: { valueReference: 'unmaskedSand' },
            radius: { constantValue: 12 },
            kernelType: { constantValue: 'circle' },
            units: { constantValue: 'meters' },
            iterations: { constantValue: 1 },
          },
        },
      },
      dilatedSand: {
        functionInvocationValue: {
          functionName: 'Image.focalMax',
          arguments: {
            image: { valueReference: 'erodedSand' },
            radius: { constantValue: 22 },
            kernelType: { constantValue: 'circle' },
            units: { constantValue: 'meters' },
            iterations: { constantValue: 1 },
          },
        },
      },
      closedSand: {
        functionInvocationValue: {
          functionName: 'Image.focalMin',
          arguments: {
            image: { valueReference: 'dilatedSand' },
            radius: { constantValue: 10 },
            kernelType: { constantValue: 'circle' },
            units: { constantValue: 'meters' },
            iterations: { constantValue: 1 },
          },
        },
      },
      maskedZone: {
        functionInvocationValue: {
          functionName: 'Image.selfMask',
          arguments: {
            image: { valueReference: 'closedSand' },
          },
        },
      },
      vectors: {
        functionInvocationValue: {
          functionName: 'Image.reduceToVectors',
          arguments: {
            image: { valueReference: 'maskedZone' },
            geometry: { valueReference: 'geom' },
            scale: { constantValue: 10 },
            geometryType: { constantValue: 'polygon' },
            eightConnected: { constantValue: true },
            maxPixels: { constantValue: 2e7 },
            bestEffort: { constantValue: true },
          },
        },
      },
      substantialVectors: {
        functionInvocationValue: {
          functionName: 'Collection.filter',
          arguments: {
            collection: { valueReference: 'vectors' },
            filter: {
              functionInvocationValue: {
                functionName: 'Filter.and',
                arguments: {
                  filters: {
                    arrayValue: {
                      values: [
                        {
                          functionInvocationValue: {
                            functionName: 'Filter.greaterThanOrEquals',
                            arguments: {
                              leftField: { constantValue: 'count' },
                              rightValue: { constantValue: 20 },
                            },
                          },
                        },
                        {
                          functionInvocationValue: {
                            functionName: 'Filter.lessThanOrEquals',
                            arguments: {
                              leftField: { constantValue: 'count' },
                              rightValue: { constantValue: 3000 },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      },
      limitedVectors: {
        functionInvocationValue: {
          functionName: 'Collection.limit',
          arguments: {
            collection: { valueReference: 'substantialVectors' },
            limit: { constantValue: 800 },
          },
        },
      },
      featGeom: {
        functionInvocationValue: {
          functionName: 'Feature.geometry',
          arguments: {
            feature: { argumentReference: '_dune_feat' },
          },
        },
      },
      featSimplifyErr: {
        functionInvocationValue: {
          functionName: 'ErrorMargin',
          arguments: {
            value: { constantValue: 5 },
          },
        },
      },
      featSimplifiedGeom: {
        functionInvocationValue: {
          functionName: 'Geometry.simplify',
          arguments: {
            geometry: { valueReference: 'featGeom' },
            maxError: { valueReference: 'featSimplifyErr' },
          },
        },
      },
      featSetSimplified: {
        functionInvocationValue: {
          functionName: 'Feature.setGeometry',
          arguments: {
            feature: { argumentReference: '_dune_feat' },
            geometry: { valueReference: 'featSimplifiedGeom' },
          },
        },
      },
      smoothedVectors: {
        functionInvocationValue: {
          functionName: 'Collection.map',
          arguments: {
            collection: { valueReference: 'limitedVectors' },
            baseAlgorithm: {
              functionDefinitionValue: {
                argumentNames: ['_dune_feat'],
                body: 'featSetSimplified',
              },
            },
          },
        },
      },
    },
  };
}

function ringApproxAreaM2(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  const meanLatRad =
    (ring.reduce((s, p) => s + p[1], 0) / ring.length) * (Math.PI / 180);
  const mPerDegLat = 111132.95;
  const mPerDegLon = 111319.49 * Math.cos(meanLatRad);
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    const x1 = lon1 * mPerDegLon;
    const y1 = lat1 * mPerDegLat;
    const x2 = lon2 * mPerDegLon;
    const y2 = lat2 * mPerDegLat;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function ringAreaWeightedCentroid(ring: [number, number][]): {
  lon: number;
  lat: number;
} {
  const pts =
    ring.length > 3 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring;
  if (pts.length === 0) return { lon: 0, lat: 0 };
  if (pts.length < 3) {
    return {
      lon: pts.reduce((s, p) => s + p[0], 0) / pts.length,
      lat: pts.reduce((s, p) => s + p[1], 0) / pts.length,
    };
  }

  const originLon = pts[0][0];
  const originLat = pts[0][1];
  const meanLatRad = ((pts.reduce((s, p) => s + p[1], 0) / pts.length) * Math.PI) / 180;
  const mPerDegLat = 111132.95;
  const mPerDegLon = 111319.49 * Math.cos(meanLatRad);

  let twiceArea = 0;
  let cxWeighted = 0;
  let cyWeighted = 0;

  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const x1 = (p1[0] - originLon) * mPerDegLon;
    const y1 = (p1[1] - originLat) * mPerDegLat;
    const x2 = (p2[0] - originLon) * mPerDegLon;
    const y2 = (p2[1] - originLat) * mPerDegLat;
    const cross = x1 * y2 - x2 * y1;
    twiceArea += cross;
    cxWeighted += (x1 + x2) * cross;
    cyWeighted += (y1 + y2) * cross;
  }

  if (Math.abs(twiceArea) < 1e-6) {
    return {
      lon: pts.reduce((s, p) => s + p[0], 0) / pts.length,
      lat: pts.reduce((s, p) => s + p[1], 0) / pts.length,
    };
  }

  const cxMeters = cxWeighted / (3 * twiceArea);
  const cyMeters = cyWeighted / (3 * twiceArea);

  return {
    lon: originLon + cxMeters / mPerDegLon,
    lat: originLat + cyMeters / mPerDegLat,
  };
}

function approxDistanceAndBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): { distanceM: number; azimuthDeg: number } {
  const R = 6371008.8;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const distanceM = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  if (distanceM < 0.1) return { distanceM: 0, azimuthDeg: 160 };
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return {
    distanceM,
    azimuthDeg: (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360,
  };
}

function formatEarthEngineApiError(
  year: number,
  status: number,
  rawBody: string,
  projectId: string,
  clientEmail?: string
): string {
  let upstreamMsg = rawBody.slice(0, 350);
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string; status?: string };
    };
    if (parsed?.error?.message) {
      upstreamMsg = parsed.error.message;
    }
  } catch {
    // Keep raw text snippet
  }

  if (
    status === 403 &&
    upstreamMsg.toLowerCase().includes('not registered to use earth engine')
  ) {
    return `المشروع (${projectId}) غير مسجّل بعد لاستخدام Google Earth Engine API. افتح الرابط التالي لتفعيل Earth Engine للمشروع وتحديد خطة الاستخدام، ثم أعد المحاولة: https://console.cloud.google.com/earth-engine/configuration?project=${encodeURIComponent(projectId)} — (تفاصيل GEE: ${upstreamMsg})`;
  }

  if (
    status === 403 &&
    upstreamMsg.toLowerCase().includes('earthengine.computations.create')
  ) {
    return `تم تسجيل المشروع (${projectId}) لكن حساب الخدمة (${clientEmail || 'Service Account'}) يفتقر إلى صلاحية تنفيذ الحسابات (earthengine.computations.create). افتح Google Cloud IAM على https://console.cloud.google.com/iam-admin/iam?project=${encodeURIComponent(projectId)} وامنح حساب الخدمة دوري «Earth Engine Resource Writer» (أو Admin، لأن Viewer لا يكفي) و«Service Usage Consumer»، وتأكد من تفعيل Earth Engine API. التفاصيل: ${upstreamMsg}`;
  }

  if (status === 403) {
    return `رفضت خدمة Google Earth Engine الصلاحية للمشروع (${projectId}) (HTTP 403). تأكد من تفعيل Earth Engine API ومنح حساب الخدمة دور Earth Engine Resource Writer وService Usage Consumer. التفاصيل: ${upstreamMsg}`;
  }

  return `خطأ من Google Earth Engine API لسنة ${year} (HTTP ${status}): ${upstreamMsg}`;
}

function inferEgyptRegionId(lat: number, lon: number): string {
  if (lon >= 32.0 && lat >= 29.5) return 'north_sinai';
  if (lat >= 29.4 && lat <= 31.1 && lon >= 28.8 && lon <= 31.2) return 'west_nile_natrun';
  if (lat <= 24.0 && lon >= 26.5 && lon <= 31.8) return 'east_oweinat';
  if (lat >= 28.5 && lon <= 27.5) return 'siwa';
  if (lat <= 26.3 && lon >= 28.4) return 'kharga_dakhla';
  if (lat >= 26.3 && lat <= 28.3 && lon >= 27.2 && lon <= 29.2) return 'farafra';
  return 'great_sand_sea';
}

export async function runGeeDuneExtraction(
  input: GeeExtractInput,
  env: Record<string, string | undefined> = process.env
) {
  const { status, credentials } = inspectGeeCredentials(env);
  if (!status.configured || !credentials) {
    return { ok: false as const, statusCode: 503, status };
  }

  const accessToken = await fetchGoogleAccessToken(credentials);
  const endpoint = `https://earthengine.googleapis.com/v1/projects/${encodeURIComponent(
    credentials.projectId
  )}/table:computeFeatures`;

  const queryYear = async (year: number) => {
    const expression = buildGeeSandDuneVectorExpression(input, year);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expression }),
      signal: AbortSignal.timeout(90000),
    });
    if (!resp.ok) {
      const txt = await resp.text();
      const mappedStatus = resp.status === 403 ? 403 : resp.status >= 400 && resp.status < 500 ? resp.status : 422;
      throw new GeeApiError(
        formatEarthEngineApiError(
          year,
          resp.status,
          txt,
          credentials.projectId,
          credentials.clientEmail
        ),
        mappedStatus
      );
    }
    return (await resp.json()) as {
      features?: Array<{
        type: 'Feature';
        geometry?: { type: string; coordinates: unknown };
        properties?: Record<string, unknown>;
      }>;
    };
  };

  const [startCol, endCol] = await Promise.all([
    queryYear(input.startYear),
    queryYear(input.endYear),
  ]);

  const startFeatures = (startCol.features ?? []).filter(
    (f) => f.geometry?.type === 'Polygon' && Array.isArray(f.geometry.coordinates)
  );
  const rawEndFeatures = (endCol.features ?? []).filter(
    (f) => f.geometry?.type === 'Polygon' && Array.isArray(f.geometry.coordinates)
  );
  const substantialEnd = rawEndFeatures.filter(
    (f) => ringApproxAreaM2((f.geometry!.coordinates as [number, number][][])[0]) >= 2000
  );
  const candidateEndFeatures = substantialEnd.length > 0 ? substantialEnd : rawEndFeatures;

  const startCentroids = startFeatures.map((f) => {
    const outer = (f.geometry!.coordinates as [number, number][][])[0];
    return {
      ...ringAreaWeightedCentroid(outer),
      areaM2: ringApproxAreaM2(outer),
    };
  });

  const spanYears = Math.max(1, input.endYear - input.startYear);
  const maxTrackDistM = Math.min(180, Math.max(50, spanYears * 22));
  const extractedAt = new Date().toISOString();

  const trackedCandidates = candidateEndFeatures
    .map((f) => {
      const rawRings = f.geometry!.coordinates as [number, number][][];
      const outerRing = rawRings[0];
      const outerAreaM2 = ringApproxAreaM2(outerRing);
      const currC = ringAreaWeightedCentroid(outerRing);

      let bestMatch: { lon: number; lat: number } | null = null;
      let bestDist = maxTrackDistM;
      for (const sc of startCentroids) {
        const areaRatio =
          Math.max(sc.areaM2, outerAreaM2) / Math.max(1, Math.min(sc.areaM2, outerAreaM2));
        if (areaRatio > 2.0) continue;
        const { distanceM } = approxDistanceAndBearing(sc.lat, sc.lon, currC.lat, currC.lon);
        if (distanceM < bestDist) {
          bestDist = distanceM;
          bestMatch = sc;
        }
      }

      const migration = bestMatch
        ? approxDistanceAndBearing(bestMatch.lat, bestMatch.lon, currC.lat, currC.lon)
        : { distanceM: 0, azimuthDeg: 162 };

      const annualRateMYr = Number((migration.distanceM / spanYears).toFixed(2));
      const isMigrating = Boolean(bestMatch) && migration.distanceM >= 8;
      // Rank migrating barchan-scale dunes (2,000 - 140,000 m2) ahead of static flats
      const barchanScaleBonus = outerAreaM2 >= 2000 && outerAreaM2 <= 140000 ? 1 : 0;

      return {
        outerRing,
        outerAreaM2,
        currC,
        migration,
        annualRateMYr,
        isMigrating,
        barchanScaleBonus,
      };
    })
    .sort((a, b) => {
      if (a.isMigrating !== b.isMigrating) return a.isMigrating ? -1 : 1;
      if (a.barchanScaleBonus !== b.barchanScaleBonus) return b.barchanScaleBonus - a.barchanScaleBonus;
      return b.outerAreaM2 - a.outerAreaM2;
    });

  const normalizedFeatures = trackedCandidates.slice(0, 100).map((item, idx) => {
    const { outerRing, currC, migration, annualRateMYr } = item;
    // Keep solid dune body: drop internal classification holes caused by local crest/shadow variance
    const solidRings: [number, number][][] = [outerRing];
    const region = inferEgyptRegionId(currC.lat, currC.lon);

    return {
      type: 'Feature',
      properties: {
        id: `gee-${input.startYear}-${input.endYear}-${idx + 1}`,
        nameAr: `كثيب مستخرج فضائياً GEE #${idx + 1}`,
        nameEn: `GEE Extracted Dune #${idx + 1}`,
        region,
        sourceTier: 'gee_extraction',
        extractionBadge: 'GEE Satellite Extraction',
        geometryLabelAr: 'مضلع مستخرج آلياً بدقة 10م من Sentinel-2 + DEM (GEE Satellite Extraction)',
        baselineYear: input.startYear,
        year: input.endYear,
        annualRateMYr,
        azimuthDeg: Number(migration.azimuthDeg.toFixed(1)),
        displacementM: Number(migration.distanceM.toFixed(1)),
        resolutionM: 10,
        uncertaintyM: 10,
        sensorSource: 'Google Earth Engine: Sentinel-2 SR (10m) + Copernicus DEM GLO-30',
        extractedAt,
        bbox: [input.minLon, input.minLat, input.maxLon, input.maxLat],
        notes: `استخراج آلي عبر Google Earth Engine API (${input.startYear}–${input.endYear}) بدقة 10م مع فتح وإغلاق مورفولوجي وعزل طيفي للرمال الكوارتزية واستبعاد النطاقات الحضرية والزراعية.`,
      },
      geometry: {
        type: 'Polygon',
        coordinates: solidRings,
      },
    };
  });

  return {
    ok: true as const,
    statusCode: 200,
    geojson: {
      type: 'FeatureCollection',
      name: 'GEE_Satellite_Extraction_Egypt_Dunes',
      metadata: {
        extractionBadge: 'GEE Satellite Extraction',
        sourceTier: 'gee_extraction',
        sensors: ['COPERNICUS/S2_SR_HARMONIZED', 'COPERNICUS/DEM/GLO30'],
        bbox: [input.minLon, input.minLat, input.maxLon, input.maxLat],
        startYear: input.startYear,
        endYear: input.endYear,
        extractedAt,
        featureCount: normalizedFeatures.length,
      },
      features: normalizedFeatures,
    },
  };
}
