import test from 'node:test';
import assert from 'node:assert/strict';
import type { DuneSite } from '../types/dune.ts';
import {
  DEFAULT_WORKSPACE_SESSION,
  IMPORTED_SITES_SESSION_KEY,
  WORKSPACE_SESSION_KEY,
  loadImportedSitesFromSession,
  loadWorkspaceSession,
  sanitizeWorkspaceSession,
  saveImportedSitesToSession,
  saveWorkspaceSession,
} from './sessionPersistence.ts';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test('sessionPersistence saves and restores importedSites across reloads preserving sourceTier', () => {
  const storage = createMemoryStorage();
  const sample: DuneSite[] = [
    {
      id: 'imported-kharga-1',
      nameAr: 'كثيب الخارجة المستورد',
      nameEn: 'Kharga Imported',
      region: 'kharga_dakhla',
      morphology: 'barchan',
      windRegimeAr: 'شمالية غربية',
      windRegimeEn: 'NNW Trade',
      windwardSlopeDeg: 11,
      slipFaceDeg: 33,
      elevationBaseM: 92,
      sourceTier: 'literature_reference',
      crsContext: 'WGS84 / UTM Zone 36N',
      priority: 'high',
      nearestInfra: {
        nameAr: 'طريق الخارجة',
        nameEn: 'Kharga Highway',
        type: 'highway',
        lat: 25.44,
        lon: 30.55,
      },
      scientificNotesAr: 'مرجع علمي موثق',
      epochs: [
        {
          year: 2015,
          lat: 25.45,
          lon: 30.54,
          crestHeightM: 12,
          uncertaintyM: 2,
          resolutionM: 10,
          sourceTier: 'literature_reference',
          morphologyProcess: 'migration',
          sensorSource: 'Sentinel-2',
          morphologyNoteAr: 'رصد مرجعي',
        },
        {
          year: 2024,
          lat: 25.449,
          lon: 30.541,
          crestHeightM: 12.5,
          uncertaintyM: 1.5,
          resolutionM: 10,
          sourceTier: 'literature_reference',
          morphologyProcess: 'migration',
          sensorSource: 'Sentinel-2',
          morphologyNoteAr: 'تقدم جنوب شرق',
        },
      ],
    },
  ];

  saveImportedSitesToSession(sample, storage);
  const restored = loadImportedSitesFromSession(storage);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, 'imported-kharga-1');
  assert.equal(restored[0].sourceTier, 'literature_reference');
  assert.equal(restored[0].epochs.length, 2);

  storage.setItem(IMPORTED_SITES_SESSION_KEY, '{corrupt-json');
  assert.deepEqual(loadImportedSitesFromSession(storage), []);
});

test('sessionPersistence saves and restores workspace preferences, filters, and tab drafts', () => {
  const storage = createMemoryStorage();
  const nextState = {
    ...DEFAULT_WORKSPACE_SESSION,
    basemap: 'dark_topo' as const,
    layers: {
      ...DEFAULT_WORKSPACE_SESSION.layers,
      showEgyptBorder: false,
      showWindLayer: false,
    },
    regionFilter: 'farafra' as const,
    morphologyFilter: 'barchan' as const,
    minRateFilter: 9,
    riskFilter: 'high' as const,
    analyst: {
      scope: 'selected_only' as const,
      question: 'سؤال محفوظ في الجلسة',
      error: null,
      result: {
        model: 'gemini-4-hydrogen',
        generatedAt: '2026-11-30T10:00:00Z',
        analysis: {
          executiveSummaryAr: 'ملخص محفوظ',
          migrationDynamicsAr: ['حركة مستمرة'],
          infrastructureExposureAr: ['قرب الطريق'],
          explicitAssumptionsAndUncertaintyAr: ['±2 م'],
          recommendedMitigationAr: ['مصدات'],
        },
      },
    },
    loader: {
      format: 'csv' as const,
      rawText: 'nameAr,lat,lon',
      errors: [],
      statusMessage: 'جاهز للاستيراد',
    },
    gee: {
      minLon: 29.1,
      minLat: 26.2,
      maxLon: 29.5,
      maxLat: 26.7,
      startYear: 2019,
      endYear: 2024,
      extractMessage: null,
    },
  };

  saveWorkspaceSession(nextState, storage);
  const restored = loadWorkspaceSession(storage);
  assert.equal(restored.basemap, 'dark_topo');
  assert.equal(restored.layers.showEgyptBorder, false);
  assert.equal(restored.layers.showWindLayer, false);
  assert.equal(restored.regionFilter, 'farafra');
  assert.equal(restored.morphologyFilter, 'barchan');
  assert.equal(restored.minRateFilter, 9);
  assert.equal(restored.riskFilter, 'high');
  assert.equal(restored.analyst.question, 'سؤال محفوظ في الجلسة');
  assert.equal(restored.analyst.result?.analysis.executiveSummaryAr, 'ملخص محفوظ');
  assert.equal(restored.loader.format, 'csv');
  assert.equal(restored.gee.minLon, 29.1);

  storage.setItem(WORKSPACE_SESSION_KEY, '{broken');
  const fallback = loadWorkspaceSession(storage);
  assert.equal(fallback.basemap, 'satellite');
  assert.equal(sanitizeWorkspaceSession({ minRateFilter: 999, basemap: 'invalid' }).minRateFilter, 0);
});

test('sessionPersistence handles null or SecurityError-throwing storage gracefully without crashing', () => {
  const throwingStorage = {
    getItem: () => {
      throw new Error('SecurityError: The operation is insecure.');
    },
    setItem: () => {
      throw new Error('SecurityError: The operation is insecure.');
    },
  };

  assert.deepEqual(loadImportedSitesFromSession(null), []);
  assert.deepEqual(loadImportedSitesFromSession(throwingStorage), []);
  assert.doesNotThrow(() => saveImportedSitesToSession([], throwingStorage));

  const sessionFromNull = loadWorkspaceSession(null);
  assert.equal(sessionFromNull.basemap, 'satellite');
  const sessionFromThrowing = loadWorkspaceSession(throwingStorage);
  assert.equal(sessionFromThrowing.basemap, 'satellite');
  assert.doesNotThrow(() => saveWorkspaceSession(DEFAULT_WORKSPACE_SESSION, throwingStorage));
});

