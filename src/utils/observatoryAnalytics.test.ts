import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessCustomHazardProximity,
  computeTemporalDuneComparison,
  findNearbyTargetPresets,
  formatYearsAndMonthsAr,
  summarizeWindActivity,
  transitionHazardModeState,
} from './observatoryAnalytics.ts';
import { computeWindDriftSupport } from './wind.ts';
import { computeSiteAnalysis } from './geomorphology.ts';
import type { DuneSite } from '../types/dune.ts';
import type { LocationWindForecast } from '../types/wind.ts';

test('formatYearsAndMonthsAr converts fractional years accurately including 12-month rollover', () => {
  assert.deepEqual(formatYearsAndMonthsAr(12.25), {
    years: 12,
    months: 3,
    labelAr: '12 سنة و3 أشهر',
  });
  assert.deepEqual(formatYearsAndMonthsAr(1.99), {
    years: 2,
    months: 0,
    labelAr: 'سنتان',
  });
  assert.equal(formatYearsAndMonthsAr(0.02).labelAr, 'أقل من شهر واحد');
});

test('assessCustomHazardProximity computes geodesic distance, years+months ETA, and contextual wind without modifying GEE rate', () => {
  const windSupport = computeWindDriftSupport(7.2, 340, 160, 9.1);
  // Target 1 km straight SSE (160 deg) along dune migration azimuth
  const duneLat = 25.3;
  const duneLon = 30.5;
  // ~0.00845 deg south, ~0.0034 deg east is ~1000m at ~160 deg
  const res = assessCustomHazardProximity({
    duneLat,
    duneLon,
    duneRateMYr: 10,
    duneAzimuthDeg: 160,
    duneUncertaintyM: 4,
    targetLat: 25.29155,
    targetLon: 30.5034,
    targetNameAr: 'طريق الخارجة السريع',
    targetType: 'highway',
    windSupport,
  });

  assert.ok(res.distanceM > 950 && res.distanceM < 1060);
  assert.equal(res.alignedWithDrift, true);
  assert.ok(res.closingRateMYr > 9.5 && res.closingRateMYr <= 10);
  assert.ok(res.etaYearsTotal !== null && res.etaYearsTotal > 90 && res.etaYearsTotal < 115);
  assert.ok(res.etaWholeYears !== null && res.etaWholeMonths !== null);
  assert.match(res.windContextAr, /دعم قوي/);
});

test('assessCustomHazardProximity marks opposing-direction targets as non-converging', () => {
  const res = assessCustomHazardProximity({
    duneLat: 25.3,
    duneLon: 30.5,
    duneRateMYr: 14,
    duneAzimuthDeg: 165, // moving SSE
    duneUncertaintyM: 4,
    targetLat: 25.32, // directly NORTH of dune
    targetLon: 30.5,
    targetNameAr: 'مزرعة شمال الكثيب',
    targetType: 'agriculture',
  });

  assert.equal(res.alignedWithDrift, false);
  assert.equal(res.closingRateMYr, 0);
  assert.equal(res.etaYearsTotal, null);
  assert.match(res.etaTextAr, /خارج ممر الزحف/);
});

test('findNearbyTargetPresets returns closest oases and desert roads first', () => {
  const presets = findNearbyTargetPresets(
    25.44,
    30.55,
    [
      { nameAr: 'الخارجة', nameEn: 'Kharga', lat: 25.445, lon: 30.555 },
      { nameAr: 'سيوة', nameEn: 'Siwa', lat: 29.2, lon: 25.5 },
    ],
    [
      {
        nameAr: 'طريق الخارجة – أسيوط',
        coords: [
          [30.54, 25.43],
          [30.6, 25.6],
        ],
      },
    ],
    2
  );
  assert.equal(presets.length, 2);
  assert.equal(presets[0].nameAr, 'الخارجة');
});

test('computeTemporalDuneComparison compares morphometric horn-width expansion accurately and honestly', () => {
  const site: DuneSite = {
    id: 'test-barchan',
    nameAr: 'كثيب هلالي اختباري',
    nameEn: 'Test Barchan',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'NNW',
    windRegimeEn: 'NNW',
    windwardSlopeDeg: 12,
    slipFaceDeg: 33,
    elevationBaseM: 120,
    sourceTier: 'curated_seed',
    crsContext: 'EPSG:32636',
    areaM2: 24200,
    epochs: [
      {
        year: 2015,
        lat: 25.5,
        lon: 30.5,
        crestHeightM: 14,
        hornWidthM: 200,
        morphologyProcess: 'migration',
        morphologyNoteAr: 'Baseline',
        resolutionM: 10,
        sensorSource: 'Sentinel-2',
        uncertaintyM: 5,
        sourceTier: 'curated_seed',
      },
      {
        year: 2024,
        lat: 25.499,
        lon: 30.5003,
        crestHeightM: 15.4,
        hornWidthM: 220,
        morphologyProcess: 'accretion',
        morphologyNoteAr: 'Target',
        resolutionM: 10,
        sensorSource: 'Sentinel-2',
        uncertaintyM: 4,
        sourceTier: 'curated_seed',
      },
    ],
    nearestInfra: {
      nameAr: 'طريق',
      nameEn: 'Road',
      type: 'highway',
      lat: 25.49,
      lon: 30.501,
    },
    scientificNotesAr: 'Notes',
  };

  const analysis = computeSiteAnalysis(site, 2015, 2024);
  const cmp = computeTemporalDuneComparison(site, analysis);
  assert.equal(cmp.baselineYear, 2015);
  assert.equal(cmp.targetYear, 2024);
  assert.equal(cmp.areaComparisonMode, 'morphometric_horn_width');
  assert.equal(cmp.targetAreaM2, 24200);
  assert.equal(cmp.baselineAreaM2, 20000);
  assert.equal(cmp.areaChangePct, 21);
  assert.equal(cmp.trendStatus, 'expanding');
});

test('summarizeWindActivity counts active saltation hours/days (>= 4.5 m/s) and handles circular direction wrapping', () => {
  const forecast: LocationWindForecast = {
    available: true,
    provider: 'open-meteo',
    providerLabelAr: 'Open-Meteo',
    lat: 25.4,
    lon: 30.5,
    timezone: 'Africa/Cairo',
    fetchedAtIso: '2026-11-27T12:00:00Z',
    current: {
      timestampIso: '2026-11-27T12:00:00Z',
      labelAr: 'الآن',
      speedMs: 6.2,
      gustsMs: 8.0,
      fromDeg: 350,
      towardDeg: 170,
      fromCompassAr: 'شمال (N)',
      towardCompassAr: 'جنوب (S)',
    },
    hourly: [
      {
        timestampIso: 't1',
        labelAr: '1',
        speedMs: 5.5,
        gustsMs: null,
        fromDeg: 190,
        towardDeg: 10,
        fromCompassAr: '',
        towardCompassAr: '',
      },
      {
        timestampIso: 't2',
        labelAr: '2',
        speedMs: 5.5,
        gustsMs: null,
        fromDeg: 170,
        towardDeg: 350,
        fromCompassAr: '',
        towardCompassAr: '',
      },
      {
        timestampIso: 't3',
        labelAr: '3',
        speedMs: 2.1,
        gustsMs: null,
        fromDeg: 180,
        towardDeg: 0,
        fromCompassAr: '',
        towardCompassAr: '',
      },
      {
        timestampIso: 't4',
        labelAr: '4',
        speedMs: 6.8,
        gustsMs: null,
        fromDeg: 180,
        towardDeg: 0,
        fromCompassAr: '',
        towardCompassAr: '',
      },
    ],
    daily: [
      {
        dateIso: 'd1',
        labelAr: 'اليوم',
        maxSpeedMs: 6.8,
        meanSpeedMs: 4.9,
        maxGustsMs: null,
        dominantFromDeg: 180,
        dominantTowardDeg: 0,
        dominantFromCompassAr: '',
        dominantTowardCompassAr: '',
      },
      {
        dateIso: 'd2',
        labelAr: 'غداً',
        maxSpeedMs: 3.2,
        meanSpeedMs: 2.5,
        maxGustsMs: null,
        dominantFromDeg: 180,
        dominantTowardDeg: 0,
        dominantFromCompassAr: '',
        dominantTowardCompassAr: '',
      },
    ],
  };

  const summary = summarizeWindActivity(forecast, 5);
  assert.equal(summary.available, true);
  assert.equal(summary.activeHourlyCount, 3);
  assert.equal(summary.totalHourlyCount, 4);
  assert.equal(summary.activeHourlyPct, 75);
  assert.equal(summary.activeDailyCount, 1);
  assert.equal(summary.totalDailyCount, 2);
  assert.equal(summary.classification, 'active');
  // Circular mean of 350°, 10°, 0°, 0° must be ~0° (or 360°), never ~180°
  assert.ok(summary.dominantTowardDeg !== null && (summary.dominantTowardDeg < 5 || summary.dominantTowardDeg > 355));
});

test('assessInfrastructureRisk and assessCustomHazardProximity produce identical risk levels, labels, closing rates, and ETAs', async () => {
  const { assessInfrastructureRisk, projectPoint } = await import('./geomorphology.ts');
  const baseLat = 25.4;
  const baseLon = 30.5;

  const buildSite = (targetLat: number, targetLon: number): DuneSite => ({
    id: 'parity-site',
    nameAr: 'كثيب تطابق',
    nameEn: 'Parity Dune',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'NNW',
    windRegimeEn: 'NNW',
    windwardSlopeDeg: 11,
    slipFaceDeg: 33,
    elevationBaseM: 90,
    sourceTier: 'gee_extraction',
    crsContext: 'EPSG:32636',
    epochs: [
      {
        year: 2024,
        lat: baseLat,
        lon: baseLon,
        crestHeightM: 12,
        morphologyProcess: 'migration',
        morphologyNoteAr: '',
        resolutionM: 10,
        sensorSource: 'S2',
        uncertaintyM: 4,
        sourceTier: 'gee_extraction',
      },
    ],
    nearestInfra: {
      nameAr: 'طريق مرجعي',
      nameEn: 'Ref Road',
      type: 'highway',
      lat: targetLat,
      lon: targetLon,
    },
    scientificNotesAr: '',
  });

  // Case 1: 3000m away along 165°, rate 30 m/yr -> ETA ~100y <= 120y => BOTH must classify 'moderate'
  const t1 = projectPoint(baseLat, baseLon, 3000, 165);
  const site1 = buildSite(t1.lat, t1.lon);
  const infra1 = assessInfrastructureRisk(site1, site1.epochs[0], 30, 165, 0.5);
  const custom1 = assessCustomHazardProximity({
    duneLat: baseLat,
    duneLon: baseLon,
    duneRateMYr: 30,
    duneAzimuthDeg: 165,
    duneUncertaintyM: 4,
    duneRateUncertaintyMYr: 0.5,
    targetLat: t1.lat,
    targetLon: t1.lon,
    targetNameAr: site1.nearestInfra.nameAr,
    targetType: 'highway',
  });
  assert.equal(infra1.level, 'moderate');
  assert.equal(custom1.riskLevel, infra1.level);
  assert.equal(custom1.riskLabelAr, infra1.labelAr);
  assert.equal(custom1.alignedWithDrift, infra1.alignedWithDrift);
  assert.equal(custom1.closingRateMYr, infra1.closingRateMYr);
  assert.equal(custom1.etaYearsTotal, infra1.estimatedYearsToImpact);

  // Case 2: 52° angle (> 50° cutoff, previously misaligned between 50° and 56.6°), 3000m away => BOTH outside corridor & 'low'
  const t2 = projectPoint(baseLat, baseLon, 3000, 165 + 52);
  const site2 = buildSite(t2.lat, t2.lon);
  const infra2 = assessInfrastructureRisk(site2, site2.epochs[0], 15, 165, 0.5);
  const custom2 = assessCustomHazardProximity({
    duneLat: baseLat,
    duneLon: baseLon,
    duneRateMYr: 15,
    duneAzimuthDeg: 165,
    duneUncertaintyM: 4,
    duneRateUncertaintyMYr: 0.5,
    targetLat: t2.lat,
    targetLon: t2.lon,
    targetNameAr: site2.nearestInfra.nameAr,
    targetType: 'highway',
  });
  assert.equal(infra2.alignedWithDrift, false);
  assert.equal(custom2.alignedWithDrift, false);
  assert.equal(infra2.level, 'low');
  assert.equal(custom2.riskLevel, 'low');
  assert.equal(custom2.riskLabelAr, infra2.labelAr);
  assert.equal(infra2.estimatedYearsToImpact, null);
  assert.equal(custom2.etaYearsTotal, null);

  // Case 3: Aligned (10°), slow closing rate (0.20 m/yr <= 0.25 min threshold), 1200m => BOTH produce null ETA & 'moderate'
  const t3 = projectPoint(baseLat, baseLon, 1200, 175);
  const site3 = buildSite(t3.lat, t3.lon);
  const infra3 = assessInfrastructureRisk(site3, site3.epochs[0], 0.2, 165, 0.1);
  const custom3 = assessCustomHazardProximity({
    duneLat: baseLat,
    duneLon: baseLon,
    duneRateMYr: 0.2,
    duneAzimuthDeg: 165,
    duneUncertaintyM: 4,
    duneRateUncertaintyMYr: 0.1,
    targetLat: t3.lat,
    targetLon: t3.lon,
    targetNameAr: site3.nearestInfra.nameAr,
    targetType: 'highway',
  });
  assert.equal(infra3.estimatedYearsToImpact, null);
  assert.equal(custom3.etaYearsTotal, null);
  assert.equal(infra3.level, 'moderate');
  assert.equal(custom3.riskLevel, infra3.level);
  assert.equal(custom3.riskLabelAr, infra3.labelAr);
});

test('transitionHazardModeState cleanly exits on toggle-off after pick, cancel, and quick reset, while supporting explicit start_pick', () => {
  const target = {
    id: 'custom-1',
    nameAr: 'هدف اختباري',
    nameEn: 'Test Target',
    type: 'custom' as const,
    lat: 25.27,
    lon: 30.51,
    source: 'map_click' as const,
  };

  let s = transitionHazardModeState(
    { hazardToolActive: false, hazardTarget: null },
    { type: 'toggle_tool' }
  );
  assert.equal(s.hazardToolActive, true);
  assert.equal(s.hazardTarget, null);

  s = transitionHazardModeState(s, { type: 'pick_target', target });
  assert.equal(s.hazardToolActive, false);
  assert.equal(s.hazardTarget?.id, 'custom-1');

  // Clicking the toolbar toggle button after picking exits hazard mode cleanly back to normal map
  s = transitionHazardModeState(s, { type: 'toggle_tool' });
  assert.equal(s.hazardToolActive, false);
  assert.equal(s.hazardTarget, null);

  // Explicit repicking via start_pick preserves existing target until new target picked or cancelled
  s = transitionHazardModeState(s, { type: 'pick_target', target });
  s = transitionHazardModeState(s, { type: 'start_pick' });
  assert.equal(s.hazardToolActive, true);
  assert.equal(s.hazardTarget?.id, 'custom-1');

  // Closing active tool clears both flag and target
  s = transitionHazardModeState(s, { type: 'toggle_tool' });
  assert.equal(s.hazardToolActive, false);
  assert.equal(s.hazardTarget, null);

  // cancel_picking_only stops picking while preserving preset target if needed (e.g. tab switch)
  s = transitionHazardModeState(s, { type: 'select_preset', target });
  s = transitionHazardModeState(s, { type: 'start_pick' });
  s = transitionHazardModeState(s, { type: 'cancel_picking_only' });
  assert.equal(s.hazardToolActive, false);
  assert.equal(s.hazardTarget?.id, 'custom-1');

  // cancel_or_clear clears target immediately
  s = transitionHazardModeState(s, { type: 'cancel_or_clear' });
  assert.equal(s.hazardToolActive, false);
  assert.equal(s.hazardTarget, null);

  // Select preset, then quick_reset clears both
  s = transitionHazardModeState(s, { type: 'select_preset', target });
  assert.equal(s.hazardTarget?.id, 'custom-1');
  s = transitionHazardModeState(s, { type: 'quick_reset' });
  assert.equal(s.hazardToolActive, false);
  assert.equal(s.hazardTarget, null);
});

