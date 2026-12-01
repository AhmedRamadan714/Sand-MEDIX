import test from 'node:test';
import assert from 'node:assert/strict';
import {
  angularDifferenceDeg,
  appendEpochReadingToSite,
  assessInfrastructureRisk,
  computeIntervalMetrics,
  computeLineLengthM,
  computePolygonAreaM2,
  computeSiteAnalysis,
  exportFilteredReportToCSV,
  exportSitesToGeoJSON,
  exportSitesToKML,
  geodesicDistanceAndAzimuth,
  latLonToUTM,
  parseCSVToDuneSites,
  parseGeoJSONToDuneSites,
  persistMonitoredSitesToStorage,
  sanitizeMonitoredSites,
} from './geomorphology';
import {
  buildKhargaDakhlaReferenceCSV,
  buildKhargaDakhlaReferenceGeoJSON,
  KHARGA_DAKHLA_REFERENCE_SITES,
} from '../data/khargaDakhlaReference';
import { DuneSite } from '../types/dune';

test('latLonToUTM maps Western Desert to UTM Zone 35N and Kharga/Sinai to Zone 36N', () => {
  const siwa = latLonToUTM(29.2, 25.5);
  assert.equal(siwa.zone, 35);
  assert.equal(siwa.hemisphere, 'N');
  assert.equal(siwa.epsg, 'EPSG:32635');
  assert.ok(siwa.easting > 300000 && siwa.easting < 400000);

  const kharga = latLonToUTM(25.45, 30.55);
  assert.equal(kharga.zone, 36);
  assert.equal(kharga.epsg, 'EPSG:32636');
});

test('geodesicDistanceAndAzimuth calculates accurate distance and South-Southeast drift azimuth', () => {
  const { distanceM, azimuthDeg } = geodesicDistanceAndAzimuth(25.45, 30.55, 25.441, 30.552);
  assert.ok(distanceM > 980 && distanceM < 1050, `Expected ~1020m, got ${distanceM}`);
  assert.ok(azimuthDeg > 160 && azimuthDeg < 175, `Expected ~168 deg, got ${azimuthDeg}`);
});

test('computePolygonAreaM2 and computeLineLengthM accurately measure dune geometry dimensions', () => {
  // ~100m x 100m square near Kharga (~25.27°N)
  const dLat = 100 / 111195;
  const dLon = 100 / (111195 * Math.cos((25.27 * Math.PI) / 180));
  const area = computePolygonAreaM2([
    [
      [30.5, 25.27],
      [30.5 + dLon, 25.27],
      [30.5 + dLon, 25.27 + dLat],
      [30.5, 25.27 + dLat],
      [30.5, 25.27],
    ],
  ]);
  assert.ok(area > 9700 && area < 10300, `Expected ~10,000 m2, got ${area}`);

  const length = computeLineLengthM([
    [30.5, 25.27],
    [30.5 + dLon, 25.27],
    [30.5 + dLon, 25.27 + dLat],
  ]);
  assert.ok(length > 195 && length < 205, `Expected ~200 m, got ${length}`);
});

test('angularDifferenceDeg wraps cleanly across 0/360 North boundary', () => {
  assert.equal(Math.round(angularDifferenceDeg(355, 5)), 10);
  assert.equal(Math.round(angularDifferenceDeg(10, 350)), -20);
});

test('computeIntervalMetrics computes annual rate and propagated uncertainty', () => {
  const metrics = computeIntervalMetrics(
    {
      year: 2000,
      lat: 25.45,
      lon: 30.55,
      crestHeightM: 12,
      morphologyProcess: 'migration',
      morphologyNoteAr: 'baseline',
      resolutionM: 30,
      sensorSource: 'Landsat 7',
      uncertaintyM: 15,
      sourceTier: 'curated_seed',
    },
    {
      year: 2020,
      lat: 25.4482,
      lon: 30.5506,
      crestHeightM: 13.5,
      morphologyProcess: 'horn_shift',
      morphologyNoteAr: 'later',
      resolutionM: 10,
      sensorSource: 'Sentinel-2',
      uncertaintyM: 5,
      sourceTier: 'curated_seed',
    }
  );

  assert.equal(metrics.years, 20);
  assert.ok(metrics.annualRateMYr > 9 && metrics.annualRateMYr < 11.5);
  assert.ok(metrics.rateUncertaintyMYr > 0.7 && metrics.rateUncertaintyMYr < 0.85);
});

test('computeSiteAnalysis flags modeled_projection and computes infrastructure uncertainty margins', () => {
  const sampleSite: DuneSite = {
    id: 'test-kharga',
    nameAr: 'كثيب اختبار',
    nameEn: 'Test Barchan',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'شمالية غربية',
    windRegimeEn: 'NNW',
    windwardSlopeDeg: 11,
    slipFaceDeg: 33,
    elevationBaseM: 90,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 / UTM 36N',
    epochs: [
      {
        year: 2004,
        lat: 25.45,
        lon: 30.55,
        crestHeightM: 11,
        morphologyProcess: 'migration',
        morphologyNoteAr: '2004',
        resolutionM: 30,
        sensorSource: 'Landsat 5',
        uncertaintyM: 12,
        sourceTier: 'curated_seed',
      },
      {
        year: 2024,
        lat: 25.448,
        lon: 30.5508,
        crestHeightM: 12.2,
        morphologyProcess: 'migration',
        morphologyNoteAr: '2024',
        resolutionM: 10,
        sensorSource: 'Sentinel-2',
        uncertaintyM: 4,
        sourceTier: 'curated_seed',
      },
    ],
    nearestInfra: {
      nameAr: 'طريق الخارجة',
      nameEn: 'Kharga Road',
      type: 'highway',
      lat: 25.4465,
      lon: 30.5514,
    },
    scientificNotesAr: 'اختبار',
  };

  const obs = computeSiteAnalysis(sampleSite, 2004, 2024);
  assert.equal(obs.isModeledProjection, false);
  assert.equal(obs.effectiveSourceTier, 'curated_seed');
  assert.equal(obs.risk.alignedWithDrift, true);
  assert.ok(obs.risk.level === 'critical' || obs.risk.level === 'high');
  assert.equal(obs.risk.distanceUncertaintyM, 4);
  assert.ok((obs.risk.timeToImpactUncertaintyYr ?? 0) > 0);
  assert.ok(obs.risk.closingRateMYr > 0);

  const proj = computeSiteAnalysis(sampleSite, 2004, 2034);
  assert.equal(proj.isModeledProjection, true);
  assert.equal(proj.effectiveSourceTier, 'modeled_projection');
  assert.ok(proj.targetEpoch.uncertaintyM > obs.targetEpoch.uncertaintyM);
});

test('assessInfrastructureRisk handles non-aligned drift safely without false impact time', () => {
  const site: DuneSite = {
    id: 'test-risk',
    nameAr: 'موقع',
    nameEn: 'Site',
    region: 'siwa',
    morphology: 'star',
    windRegimeAr: 'متعددة',
    windRegimeEn: 'Multi',
    windwardSlopeDeg: 14,
    slipFaceDeg: 32,
    elevationBaseM: -10,
    sourceTier: 'curated_seed',
    crsContext: 'UTM 35N',
    epochs: [],
    nearestInfra: {
      nameAr: 'آبار',
      nameEn: 'Wells',
      type: 'oasis_wells',
      lat: 29.25,
      lon: 25.5,
    },
    scientificNotesAr: '',
  };

  const risk = assessInfrastructureRisk(
    site,
    {
      year: 2024,
      lat: 29.2,
      lon: 25.5,
      crestHeightM: 20,
      morphologyProcess: 'accretion',
      morphologyNoteAr: '',
      resolutionM: 10,
      sensorSource: 'S2',
      uncertaintyM: 5,
      sourceTier: 'curated_seed',
    },
    5,
    180,
    0.4
  );

  assert.equal(risk.alignedWithDrift, false);
  assert.equal(risk.estimatedYearsToImpact, null);
  assert.equal(risk.timeToImpactUncertaintyYr, null);
  assert.equal(risk.level, 'low');
});

test('parseGeoJSONToDuneSites preserves full Polygon, MultiPolygon, and LineString geometries and computes area/length', () => {
  const geo = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { nameAr: 'مضلع كثيب الفرافرة', region: 'farafra', morphology: 'barchan' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [27.98, 27.05],
              [27.982, 27.05],
              [27.982, 27.052],
              [27.98, 27.052],
              [27.98, 27.05],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { nameAr: 'خط قمة سيف', region: 'great_sand_sea', morphology: 'linear' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [26.82, 27.31],
            [26.825, 27.3],
            [26.83, 27.29],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { nameAr: 'خارج مصر' },
        geometry: { type: 'Point', coordinates: [-3.7, 40.4] },
      },
    ],
  });

  const geoRes = parseGeoJSONToDuneSites(geo);
  assert.equal(geoRes.sites.length, 2);
  assert.equal(geoRes.errors.length, 1);

  const polySite = geoRes.sites[0];
  assert.equal(polySite.geometry?.type, 'Polygon');
  assert.ok((polySite.areaM2 ?? 0) > 35000);

  const lineSite = geoRes.sites[1];
  assert.equal(lineSite.geometry?.type, 'LineString');
  assert.ok((lineSite.crestLengthM ?? 0) > 2000);

  const exported = JSON.parse(exportSitesToGeoJSON(geoRes.sites, 2015, 2024));
  // 2 sites * (Point + Vector + Morphology Geometry) = 6 features
  assert.equal(exported.features.length, 6);

  const csv = `name_ar,region,morphology,lat,lon,year,rate_m_yr\nكثيب سيناء الميداني,north_sinai,transverse,31.02,33.05,2024,6.4`;
  const csvRes = parseCSVToDuneSites(csv);
  assert.equal(csvRes.sites.length, 1);
  assert.equal(csvRes.sites[0].region, 'north_sinai');
});

test('Kharga/Dakhla reference dataset contains 10 calibrated sites with full geometries, valid GeoJSON/CSV round-trips, and CSV report export', () => {
  assert.equal(KHARGA_DAKHLA_REFERENCE_SITES.length, 10);

  for (const site of KHARGA_DAKHLA_REFERENCE_SITES) {
    assert.equal(site.region, 'kharga_dakhla');
    assert.equal(site.sourceTier, 'literature_reference');
    assert.ok(site.geometry, `Site ${site.id} missing geometry`);
    assert.ok(site.epochs.length === 5, `Site ${site.id} expected 5 epochs`);

    const analysis = computeSiteAnalysis(site, 1984, 2024);
    assert.ok(
      analysis.interval.annualRateMYr >= 8 && analysis.interval.annualRateMYr <= 18.5,
      `Site ${site.id} rate ${analysis.interval.annualRateMYr} outside expected 8-18 m/yr range`
    );
    assert.ok(
      analysis.interval.azimuthDeg >= 155 && analysis.interval.azimuthDeg <= 200,
      `Site ${site.id} azimuth ${analysis.interval.azimuthDeg} outside S/SSE/SSW corridor`
    );
    assert.ok(analysis.risk.estimatedYearsToImpact !== null);
    assert.ok((analysis.risk.timeToImpactUncertaintyYr ?? 0) > 0);
  }

  const refGeo = buildKhargaDakhlaReferenceGeoJSON();
  const parsedGeo = parseGeoJSONToDuneSites(refGeo);
  assert.equal(parsedGeo.errors.length, 0);
  assert.equal(parsedGeo.sites.length, 10);
  assert.equal(parsedGeo.sites[0].sourceTier, 'literature_reference');
  assert.equal(parsedGeo.sites[0].epochs.length, 5);

  const refCsv = buildKhargaDakhlaReferenceCSV();
  const parsedCsv = parseCSVToDuneSites(refCsv);
  assert.equal(parsedCsv.errors.length, 0);
  assert.equal(parsedCsv.sites.length, 10);
  assert.equal(parsedCsv.sites[0].sourceTier, 'literature_reference');

  const csvReport = exportFilteredReportToCSV(KHARGA_DAKHLA_REFERENCE_SITES, 1984, 2024);
  const reportLines = csvReport.trim().split('\n');
  assert.equal(reportLines.length, 11); // header + 10 rows
});

test('parseGeoJSONToDuneSites preserves gee_extraction & manual_threat tiers and appendEpochReadingToSite updates displacement', () => {
  const raw = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          id: 'gee-test-1',
          nameAr: 'كثيب GEE اختبار',
          sourceTier: 'gee_extraction',
          baselineYear: 2018,
          year: 2024,
          annualRateMYr: 11.2,
          azimuthDeg: 168,
          bbox: [30.42, 25.12, 30.68, 25.55],
        },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [30.52, 25.35],
              [30.522, 25.35],
              [30.522, 25.352],
              [30.52, 25.352],
              [30.52, 25.35],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: {
          id: 'manual-test-1',
          nameAr: 'كثيب مهدِّد مرسوم',
          sourceTier: 'manual_threat',
          priority: 'critical',
          isManualThreat: true,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [30.54, 25.44],
            [30.545, 25.436],
          ],
        },
      },
    ],
  });

  const parsed = parseGeoJSONToDuneSites(raw);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.sites.length, 2);
  assert.equal(parsed.sites[0].sourceTier, 'gee_extraction');
  assert.ok(parsed.sites[0].geeMetadata);
  assert.equal(parsed.sites[1].sourceTier, 'manual_threat');
  assert.equal(parsed.sites[1].priority, 'critical');

  const updated = appendEpochReadingToSite(parsed.sites[1], {
    year: 2026,
    lat: 25.435,
    lon: 30.5435,
    crestHeightM: 16.4,
    uncertaintyM: 3.5,
    sensorSource: 'Field GPS Update',
    morphologyNoteAr: 'تقدم مرصود ميدانياً',
  });
  assert.equal(updated.epochs.length, 3);
  assert.equal(updated.epochs[updated.epochs.length - 1].year, 2026);

  const csvOut = exportFilteredReportToCSV([updated], 2015, 2026);
  assert.ok(csvOut.includes('critical'));
  assert.ok(csvOut.includes('manual_threat'));
});

test('exportSitesToKML generates valid UTF-8 KML 2.2 with closed Polygon rings and ExtendedData', () => {
  const raw = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          id: 'gee-kml-1',
          nameAr: 'كثيب الخارجة & شمال',
          region: 'kharga_dakhla',
          sourceTier: 'gee_extraction',
          baselineYear: 2018,
          year: 2024,
          annualRateMYr: 9.4,
        },
        geometry: {
          type: 'Polygon',
          // Intentionally unclosed ring to verify automatic KML ring closure
          coordinates: [
            [
              [30.52, 25.35],
              [30.522, 25.35],
              [30.522, 25.352],
              [30.52, 25.352],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: {
          id: 'manual-kml-1',
          nameAr: 'قمة تهديد يدوية',
          region: 'farafra',
          sourceTier: 'manual_threat',
          priority: 'critical',
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [28.11, 27.08],
            [28.12, 27.07],
          ],
        },
      },
    ],
  });

  const { sites } = parseGeoJSONToDuneSites(raw);
  const kml = exportSitesToKML(sites, 2018, 2024);

  assert.ok(kml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(kml.includes('<kml xmlns="http://www.opengis.net/kml/2.2">'));
  assert.ok(kml.includes('<Placemark>'));
  assert.ok(kml.includes('كثيب الخارجة &amp; شمال'));
  assert.ok(kml.includes('<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>30.52,25.35,0 30.522,25.35,0 30.522,25.352,0 30.52,25.352,0 30.52,25.35,0</coordinates></LinearRing></outerBoundaryIs></Polygon>'));
  assert.ok(kml.includes('<LineString><tessellate>1</tessellate><coordinates>28.11,27.08,0 28.12,27.07,0</coordinates></LineString>'));
  assert.ok(kml.includes('<ExtendedData>'));
  assert.ok(kml.includes('<Data name="area_m2">'));
  assert.ok(kml.includes('<Data name="priority"><value>critical</value></Data>'));
});

test('sanitizeMonitoredSites filters corrupted localStorage entries safely without crashing computeSiteAnalysis', () => {
  const sanitized = sanitizeMonitoredSites([
    null,
    { id: '', nameAr: 'invalid' },
    { id: 'broken-no-epochs', nameAr: 'بدون حقب', epochs: [] },
    {
      id: 'valid-manual-1',
      nameAr: 'كثيب سليم',
      nameEn: 'Valid',
      region: 'kharga_dakhla',
      morphology: 'barchan',
      sourceTier: 'manual_threat',
      priority: 'critical',
      epochs: [
        {
          year: 2024,
          lat: 25.44,
          lon: 30.55,
          crestHeightM: 14,
          morphologyProcess: 'migration',
          morphologyNoteAr: 'ok',
          resolutionM: 5,
          sensorSource: 'Manual',
          uncertaintyM: 4,
          sourceTier: 'manual_threat',
        },
      ],
    },
  ]);

  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, 'valid-manual-1');
  const analysis = computeSiteAnalysis(sanitized[0], 2018, 2024);
  assert.equal(analysis.targetEpoch.year, 2024);
});

test('exportSitesToGeoJSON and exportSitesToKML shift polygon coordinates to match non-latest targetEpoch', () => {
  const shiftingSite: DuneSite = {
    id: 'shift-export-1',
    nameAr: 'كثيب إزاحة التصدير',
    nameEn: 'Shift Export Dune',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'شمالية غربية',
    windRegimeEn: 'NNW',
    windwardSlopeDeg: 11,
    slipFaceDeg: 33,
    elevationBaseM: 90,
    sourceTier: 'gee_extraction',
    crsContext: 'EPSG:32636',
    epochs: [
      {
        year: 2018,
        lat: 25.4,
        lon: 30.5,
        crestHeightM: 12,
        morphologyProcess: 'migration',
        morphologyNoteAr: '2018',
        resolutionM: 10,
        sensorSource: 'S2',
        uncertaintyM: 5,
        sourceTier: 'gee_extraction',
      },
      {
        year: 2024,
        lat: 25.398,
        lon: 30.501,
        crestHeightM: 12.5,
        morphologyProcess: 'migration',
        morphologyNoteAr: '2024',
        resolutionM: 10,
        sensorSource: 'S2',
        uncertaintyM: 4,
        sourceTier: 'gee_extraction',
      },
    ],
    nearestInfra: {
      nameAr: 'طريق',
      nameEn: 'Road',
      type: 'highway',
      lat: 25.39,
      lon: 30.505,
    },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [30.5005, 25.3975],
          [30.5015, 25.3975],
          [30.5015, 25.3985],
          [30.5005, 25.3985],
          [30.5005, 25.3975],
        ],
      ],
      geometryTier: 'gee_extraction',
      geometryLabelAr: 'مضلع GEE',
    },
    scientificNotesAr: '',
  };

  // Export at baseline year 2018 (differs from latest stored epoch 2024 by +0.002 lat, -0.001 lon)
  const geo = JSON.parse(exportSitesToGeoJSON([shiftingSite], 2018, 2018));
  const polyFeature = geo.features.find(
    (f: { properties: { featureRole: string } }) =>
      f.properties.featureRole === 'dune_morphology_geometry'
  );
  assert.ok(polyFeature);
  assert.equal(polyFeature.properties.targetYear, 2018);
  assert.deepEqual(polyFeature.geometry.coordinates[0][0], [30.4995, 25.3995]);

  const kml = exportSitesToKML([shiftingSite], 2018, 2018);
  assert.ok(kml.includes('30.4995,25.3995,0'));
  assert.equal(kml.includes('30.5005,25.3975,0'), false);
});

test('persistMonitoredSitesToStorage reports QuotaExceededError cleanly for UI alert', () => {
  const okResult = persistMonitoredSitesToStorage('k', [], {
    setItem: () => {},
  });
  assert.equal(okResult.ok, true);
  assert.equal(okResult.warningMessageAr, null);

  const quotaResult = persistMonitoredSitesToStorage('k', [], {
    setItem: () => {
      const err = new Error('Storage quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    },
  });
  assert.equal(quotaResult.ok, false);
  assert.equal(quotaResult.isQuotaExceeded, true);
  assert.ok(quotaResult.warningMessageAr?.includes('GeoJSON'));
  assert.ok(quotaResult.warningMessageAr?.includes('KML'));
});

test('EGYPT_BORDER_GEOJSON provides high-resolution closed [lon, lat] national border covering Sinai, Red Sea, 22°N, and Libya border', async () => {
  const {
    EGYPT_BORDER_GEOJSON,
    EGYPT_NATIONAL_BORDER_RING,
    validateClosedLonLatRing,
  } = await import('../data/egyptBorder.ts');

  assert.equal(EGYPT_BORDER_GEOJSON.type, 'FeatureCollection');
  assert.equal(EGYPT_BORDER_GEOJSON.features.length, 1);
  assert.equal(EGYPT_BORDER_GEOJSON.features[0].geometry.type, 'Polygon');

  const ring = EGYPT_BORDER_GEOJSON.features[0].geometry.coordinates[0];
  assert.equal(ring, EGYPT_NATIONAL_BORDER_RING);

  const check = validateClosedLonLatRing(ring);
  assert.equal(check.valid, true, check.error);
  assert.equal(check.isClosed, true);
  assert.equal(check.duplicateAdjacentCount, 0);
  assert.ok(check.vertexCount >= 500, `Expected high-res ring >= 500 pts, got ${check.vertexCount}`);
  assert.ok(check.minLon >= 24.5 && check.minLon <= 25.0);
  assert.ok(check.maxLon >= 36.85 && check.maxLon <= 37.0);
  assert.ok(check.minLat >= 21.99 && check.minLat <= 22.01);
  assert.ok(check.maxLat >= 31.6 && check.maxLat <= 31.75);

  // Confirm key regions are represented: Sinai Taba (~34.9E, 29.5N), Red Sea 22N (~36.88E, 22N), Nile Delta (~31.1E, 31.5N)
  assert.ok(ring.some(([lon, lat]) => lon >= 34.8 && lat >= 29.3 && lat <= 29.7), 'Sinai Aqaba/Taba missing');
  assert.ok(ring.some(([lon, lat]) => lon >= 36.8 && lat <= 22.1), 'Red Sea 22N corner missing');
  assert.ok(ring.some(([lon, lat]) => lon >= 30.8 && lon <= 31.6 && lat >= 31.4), 'Nile Delta coast missing');

  // Invalid unclosed ring rejection
  const unclosed = validateClosedLonLatRing([
    [30, 25],
    [31, 25],
    [31, 26],
    [30, 26],
  ]);
  assert.equal(unclosed.valid, false);
  assert.equal(unclosed.isClosed, false);
});

test('EGYPT_DUNE_SITES includes >= 20 curated sites across all 7 regions with natural geometries and computed morphometrics', async () => {
  const { EGYPT_DUNE_SITES, REGIONS } = await import('../data/egyptDunes.ts');

  assert.equal(REGIONS.length, 7);
  assert.ok(EGYPT_DUNE_SITES.length >= 20, `Expected >= 20 sites, got ${EGYPT_DUNE_SITES.length}`);

  const representedRegions = new Set<string>();
  for (const site of EGYPT_DUNE_SITES) {
    assert.equal(site.sourceTier, 'curated_seed');
    assert.ok(site.geometry, `Site ${site.id} missing natural geometry`);
    assert.ok(site.epochs.length >= 3, `Site ${site.id} has fewer than 3 epochs`);
    representedRegions.add(site.region);

    const analysis = computeSiteAnalysis(site, 2000, 2024);
    assert.ok(
      (analysis.computedAreaM2 ?? 0) > 0 || (analysis.computedCrestLengthM ?? 0) > 0,
      `Site ${site.id} missing computed area/length`
    );
  }

  for (const reg of REGIONS) {
    assert.ok(
      representedRegions.has(reg.id),
      `Region ${reg.id} has no documented dune sites`
    );
  }
});
