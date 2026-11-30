import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeeSandDuneVectorExpression,
  inspectGeeCredentials,
  normalizePrivateKey,
  normalizeServiceAccountEmail,
  ringAreaWeightedCentroid,
  runGeeDuneExtraction,
  validateGeeExtractInput,
} from './geeService.ts';

test('inspectGeeCredentials returns honest unconfigured status with missingVars when env is empty', () => {
  const res = inspectGeeCredentials({});
  assert.equal(res.status.configured, false);
  assert.equal(res.status.authMode, 'unconfigured');
  assert.equal(res.credentials, null);
  assert.ok(res.status.missingVars.includes('GEE_SERVICE_ACCOUNT_EMAIL'));
  assert.ok(res.status.missingVars.includes('GEE_PRIVATE_KEY'));
});

test('inspectGeeCredentials resolves service account env vars and normalizes accidental JSON snippet pastes without leaking privateKey', () => {
  const res = inspectGeeCredentials({
    GEE_SERVICE_ACCOUNT_EMAIL: 'client_email": "dune-observatory-gee@top-glass-479111-a8.iam.gserviceaccount.com",',
    GEE_PRIVATE_KEY: '"private_key": "-----BEGIN PRIVATE KEY-----\\nMOCK_KEY_LINE\\n-----END PRIVATE KEY-----\\n",',
    GEE_PROJECT_ID: '"project_id": "top-glass-479111-a8",',
  });
  assert.equal(res.status.configured, true);
  assert.equal(res.status.authMode, 'service_account_env');
  assert.equal(res.status.projectId, 'top-glass-479111-a8');
  assert.equal(
    res.credentials?.clientEmail,
    'dune-observatory-gee@top-glass-479111-a8.iam.gserviceaccount.com'
  );
  assert.equal(
    res.credentials?.privateKey,
    '-----BEGIN PRIVATE KEY-----\nMOCK_KEY_LINE\n-----END PRIVATE KEY-----\n'
  );
  assert.equal((res.status as unknown as Record<string, unknown>).privateKey, undefined);

  assert.equal(
    normalizeServiceAccountEmail('  "client_email": "bot@proj.iam.gserviceaccount.com"  '),
    'bot@proj.iam.gserviceaccount.com'
  );
  assert.ok(normalizePrivateKey('-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----').includes('\nABC\n'));
});

test('validateGeeExtractInput enforces Egypt bounds, max span, and Sentinel-2 years', () => {
  const valid = validateGeeExtractInput({
    minLon: 30.42,
    minLat: 25.12,
    maxLon: 30.68,
    maxLat: 25.55,
    startYear: 2018,
    endYear: 2024,
  });
  assert.equal(valid.ok, true);

  const outsideEgypt = validateGeeExtractInput({
    minLon: -3.8,
    minLat: 40.3,
    maxLon: -3.5,
    maxLat: 40.5,
    startYear: 2018,
    endYear: 2024,
  });
  assert.equal(outsideEgypt.ok, false);

  const tooWide = validateGeeExtractInput({
    minLon: 25.0,
    minLat: 24.0,
    maxLon: 29.0,
    maxLat: 27.0,
    startYear: 2018,
    endYear: 2024,
  });
  assert.equal(tooWide.ok, false);

  const badYears = validateGeeExtractInput({
    minLon: 30.42,
    minLat: 25.12,
    maxLon: 30.68,
    maxLat: 25.55,
    startYear: 2012,
    endYear: 2024,
  });
  assert.equal(badYears.ok, false);

  const slightlyTooWide = validateGeeExtractInput({
    minLon: 30.2,
    minLat: 25.1,
    maxLon: 30.66, // 0.46° > 0.45°
    maxLat: 25.5,
    startYear: 2018,
    endYear: 2024,
  });
  assert.equal(slightlyTooWide.ok, false);

  const maxAllowedSpan = validateGeeExtractInput({
    minLon: 30.2,
    minLat: 25.1,
    maxLon: 30.64, // 0.44° <= 0.45°
    maxLat: 25.54, // 0.44° <= 0.45°
    startYear: 2018,
    endYear: 2024,
  });
  assert.equal(maxAllowedSpan.ok, true);
});

test('buildGeeSandDuneVectorExpression constructs 10m Sentinel-2 quartz-sand isolation + opening/closing + Geometry.simplify DAG', () => {
  const expr = buildGeeSandDuneVectorExpression(
    { minLon: 30.42, minLat: 25.12, maxLon: 30.68, maxLat: 25.55 },
    2024
  );
  const serialized = JSON.stringify(expr);
  assert.equal(serialized.includes('ImageCollection.select'), false);
  assert.equal(serialized.includes('ImageCollection.median'), false);
  assert.equal(serialized.includes('Filter.bounds'), false);
  assert.ok(serialized.includes('ImageCollection.reduce'));
  assert.ok(serialized.includes('Reducer.median'));
  assert.ok(serialized.includes('Filter.intersects'));
  assert.ok(serialized.includes('".geo"'));
  assert.ok(serialized.includes('Image.constant'));
  assert.ok(serialized.includes('Image.focalMax'));
  assert.ok(serialized.includes('Image.focalMin'));
  assert.ok(serialized.includes('Geometry.simplify'));
  assert.ok(serialized.includes('ErrorMargin'));
  assert.equal(expr.result, 'smoothedVectors');
  assert.equal(expr.values.s2col.functionInvocationValue.arguments.id.constantValue, 'COPERNICUS/S2_SR_HARMONIZED');
  assert.deepEqual(expr.values.s2ImgBands.functionInvocationValue.arguments.bandSelectors.constantValue, ['B2', 'B3', 'B4', 'B8', 'B11']);
  assert.equal(expr.values.s2Median.functionInvocationValue.functionName, 'Image.select');
  assert.equal(expr.values.redBlueRatio.functionInvocationValue.functionName, 'Image.normalizedDifference');
  assert.equal(expr.values.swirBlueRatio.functionInvocationValue.functionName, 'Image.normalizedDifference');
  assert.equal(expr.values.demCol.functionInvocationValue.arguments.id.constantValue, 'COPERNICUS/DEM/GLO30');
  assert.equal(expr.values.demMosaic.functionInvocationValue.functionName, 'Image.select');
  assert.equal(expr.values.demProjected.functionInvocationValue.functionName, 'Image.setDefaultProjection');
  assert.equal(expr.values.erodedSand.functionInvocationValue.functionName, 'Image.focalMin');
  assert.equal(expr.values.dilatedSand.functionInvocationValue.functionName, 'Image.focalMax');
  assert.equal(expr.values.closedSand.functionInvocationValue.functionName, 'Image.focalMin');
  assert.equal(expr.values.vectors.functionInvocationValue.functionName, 'Image.reduceToVectors');
  assert.equal(expr.values.vectors.functionInvocationValue.arguments.scale.constantValue, 10);
  assert.equal(expr.values.vectors.functionInvocationValue.arguments.eightConnected.constantValue, true);
  assert.equal(expr.values.featSimplifiedGeom.functionInvocationValue.functionName, 'Geometry.simplify');
});

test('runGeeDuneExtraction returns 503 and zero fake features when credentials are absent', async () => {
  const res = await runGeeDuneExtraction(
    {
      minLon: 30.42,
      minLat: 25.12,
      maxLon: 30.68,
      maxLat: 25.55,
      startYear: 2018,
      endYear: 2024,
    },
    {}
  );
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 503);
  assert.equal(res.status.configured, false);
  assert.equal((res as unknown as Record<string, unknown>).geojson, undefined);
});

test('ringAreaWeightedCentroid computes true geometric center of mass invariant to vertex clustering', () => {
  // Unit rectangle [30.50, 30.52] x [25.40, 25.42] with 9 dense collinear vertices along the west edge
  // Naive vertex-mean would pull lon heavily toward 30.50; area-weighted centroid stays at (30.51, 25.41).
  const denseWestSquare: [number, number][] = [
    [30.5, 25.4],
    [30.52, 25.4],
    [30.52, 25.42],
    [30.5, 25.42],
    [30.5, 25.418],
    [30.5, 25.416],
    [30.5, 25.414],
    [30.5, 25.412],
    [30.5, 25.41],
    [30.5, 25.408],
    [30.5, 25.406],
    [30.5, 25.402],
    [30.5, 25.4],
  ];
  const centroid = ringAreaWeightedCentroid(denseWestSquare);
  assert.ok(Math.abs(centroid.lon - 30.51) < 1e-6, `Expected lon ~30.51, got ${centroid.lon}`);
  assert.ok(Math.abs(centroid.lat - 25.41) < 1e-6, `Expected lat ~25.41, got ${centroid.lat}`);
});
