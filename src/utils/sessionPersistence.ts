import type { DuneMorphology, DuneSite, RegionId, RiskLevel } from '../types/dune.ts';
import { sanitizeMonitoredSites } from './geomorphology.ts';
import type { BasemapMode } from './urlState.ts';

export const IMPORTED_SITES_SESSION_KEY = 'egypt-dune-imported-sites-v1';
export const WORKSPACE_SESSION_KEY = 'egypt-dune-workspace-session-v1';

export interface MapLayerPrefs {
  showEgyptBorder: boolean;
  showGraticule: boolean;
  showRegions: boolean;
  showInfra: boolean;
  showWindLayer: boolean;
  showVectors: boolean;
  showGeometries: boolean;
  showGeePolygons: boolean;
  showManualPolygons: boolean;
}

export const DEFAULT_MAP_LAYER_PREFS: MapLayerPrefs = {
  showEgyptBorder: true,
  showGraticule: true,
  showRegions: true,
  showInfra: true,
  showWindLayer: true,
  showVectors: true,
  showGeometries: true,
  showGeePolygons: true,
  showManualPolygons: true,
};

export interface StructuredAnalystResult {
  model: string;
  generatedAt: string;
  analysis: {
    executiveSummaryAr: string;
    migrationDynamicsAr: string[];
    infrastructureExposureAr: string[];
    explicitAssumptionsAndUncertaintyAr: string[];
    recommendedMitigationAr: string[];
  };
}

export interface AnalystPersistedState {
  scope: 'all_active' | 'selected_only';
  question: string;
  error: string | null;
  result: StructuredAnalystResult | null;
}

export const DEFAULT_ANALYST_QUESTION =
  'حلل التباين المكاني في معدلات الزحف السنوي بين الواحات وبحر الرمال الأعظم وشمال سيناء، وحدد المواقع ذات الأولوية القصوى لحماية الطرق والآبار مع بيان حدود عدم اليقين.';

export const DEFAULT_ANALYST_STATE: AnalystPersistedState = {
  scope: 'all_active',
  question: DEFAULT_ANALYST_QUESTION,
  error: null,
  result: null,
};

export interface LoaderDraftState {
  format: 'geojson' | 'csv';
  rawText: string;
  errors: string[];
  statusMessage: string | null;
}

export const DEFAULT_LOADER_DRAFT: LoaderDraftState = {
  format: 'geojson',
  rawText: '',
  errors: [],
  statusMessage: null,
};

export interface GeePanelDraftState {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  startYear: number;
  endYear: number;
  extractMessage: {
    type: 'success' | 'error' | 'unconfigured';
    text: string;
    missingVars?: string[];
  } | null;
}

export const DEFAULT_GEE_DRAFT: GeePanelDraftState = {
  minLon: 30.42,
  minLat: 25.12,
  maxLon: 30.68,
  maxLat: 25.55,
  startYear: 2018,
  endYear: 2024,
  extractMessage: null,
};

export interface WorkspaceSessionState {
  basemap: BasemapMode;
  layers: MapLayerPrefs;
  regionFilter: RegionId | 'all';
  morphologyFilter: DuneMorphology | 'all';
  minRateFilter: number;
  riskFilter: RiskLevel | 'all';
  analyst: AnalystPersistedState;
  loader: LoaderDraftState;
  gee: GeePanelDraftState;
}

export const DEFAULT_WORKSPACE_SESSION: WorkspaceSessionState = {
  basemap: 'satellite',
  layers: { ...DEFAULT_MAP_LAYER_PREFS },
  regionFilter: 'all',
  morphologyFilter: 'all',
  minRateFilter: 0,
  riskFilter: 'all',
  analyst: { ...DEFAULT_ANALYST_STATE },
  loader: { ...DEFAULT_LOADER_DRAFT },
  gee: { ...DEFAULT_GEE_DRAFT },
};

type StorageReaderWriter = Pick<Storage, 'getItem' | 'setItem'>;

function getDefaultSessionStorage(): StorageReaderWriter | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const probeKey = '__egypt_dune_ss_probe__';
      window.sessionStorage.setItem(probeKey, '1');
      window.sessionStorage.removeItem(probeKey);
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getSafeLocalStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function clearAllObservatoryStorage(): void {
  try {
    const ls = getSafeLocalStorage();
    ls?.removeItem('egypt-dune-monitored-sites-v1');
  } catch {
    // Ignore storage access restrictions
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(IMPORTED_SITES_SESSION_KEY);
      window.sessionStorage.removeItem(WORKSPACE_SESSION_KEY);
      window.sessionStorage.removeItem('__dune_preload_retry__');
      window.sessionStorage.removeItem('__dune_sw_cleaned__');
    }
  } catch {
    // Ignore storage access restrictions
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistrations) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
    }
  } catch {
    // Ignore serviceWorker restrictions
  }
  try {
    if (typeof window !== 'undefined' && window.caches?.keys) {
      void window.caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
        .catch(() => undefined);
    }
  } catch {
    // Ignore CacheStorage restrictions
  }
}

export function loadImportedSitesFromSession(
  storage: StorageReaderWriter | null = getDefaultSessionStorage()
): DuneSite[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(IMPORTED_SITES_SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeMonitoredSites(parsed);
  } catch {
    return [];
  }
}

export function saveImportedSitesToSession(
  sites: DuneSite[],
  storage: StorageReaderWriter | null = getDefaultSessionStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(IMPORTED_SITES_SESSION_KEY, JSON.stringify(sites));
  } catch {
    // Ignore sessionStorage quota or restricted environment errors gracefully
  }
}

function asFiniteNumber(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

export function sanitizeWorkspaceSession(raw: unknown): WorkspaceSessionState {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_WORKSPACE_SESSION,
      layers: { ...DEFAULT_MAP_LAYER_PREFS },
      analyst: { ...DEFAULT_ANALYST_STATE },
      loader: { ...DEFAULT_LOADER_DRAFT },
      gee: { ...DEFAULT_GEE_DRAFT },
    };
  }
  const obj = raw as Record<string, unknown>;

  const basemap: BasemapMode =
    obj.basemap === 'osm_topo' || obj.basemap === 'dark_topo' || obj.basemap === 'satellite'
      ? obj.basemap
      : 'satellite';

  const rawLayers = (obj.layers && typeof obj.layers === 'object' ? obj.layers : {}) as Record<
    string,
    unknown
  >;
  const layers: MapLayerPrefs = {
    showEgyptBorder:
      typeof rawLayers.showEgyptBorder === 'boolean'
        ? rawLayers.showEgyptBorder
        : DEFAULT_MAP_LAYER_PREFS.showEgyptBorder,
    showGraticule:
      typeof rawLayers.showGraticule === 'boolean'
        ? rawLayers.showGraticule
        : DEFAULT_MAP_LAYER_PREFS.showGraticule,
    showRegions:
      typeof rawLayers.showRegions === 'boolean'
        ? rawLayers.showRegions
        : DEFAULT_MAP_LAYER_PREFS.showRegions,
    showInfra:
      typeof rawLayers.showInfra === 'boolean'
        ? rawLayers.showInfra
        : DEFAULT_MAP_LAYER_PREFS.showInfra,
    showWindLayer:
      typeof rawLayers.showWindLayer === 'boolean'
        ? rawLayers.showWindLayer
        : DEFAULT_MAP_LAYER_PREFS.showWindLayer,
    showVectors:
      typeof rawLayers.showVectors === 'boolean'
        ? rawLayers.showVectors
        : DEFAULT_MAP_LAYER_PREFS.showVectors,
    showGeometries:
      typeof rawLayers.showGeometries === 'boolean'
        ? rawLayers.showGeometries
        : DEFAULT_MAP_LAYER_PREFS.showGeometries,
    showGeePolygons:
      typeof rawLayers.showGeePolygons === 'boolean'
        ? rawLayers.showGeePolygons
        : DEFAULT_MAP_LAYER_PREFS.showGeePolygons,
    showManualPolygons:
      typeof rawLayers.showManualPolygons === 'boolean'
        ? rawLayers.showManualPolygons
        : DEFAULT_MAP_LAYER_PREFS.showManualPolygons,
  };

  const validRegions = new Set([
    'all',
    'great_sand_sea',
    'farafra',
    'kharga_dakhla',
    'siwa',
    'north_sinai',
    'east_oweinat',
    'west_nile_natrun',
  ]);
  const regionFilter =
    typeof obj.regionFilter === 'string' && validRegions.has(obj.regionFilter)
      ? (obj.regionFilter as RegionId | 'all')
      : 'all';

  const validMorphs = new Set(['all', 'barchan', 'linear', 'star', 'transverse', 'sand_sheet']);
  const morphologyFilter =
    typeof obj.morphologyFilter === 'string' && validMorphs.has(obj.morphologyFilter)
      ? (obj.morphologyFilter as DuneMorphology | 'all')
      : 'all';

  const minRateFilter = asFiniteNumber(obj.minRateFilter, 0, 0, 50);

  const validRisks = new Set(['all', 'critical', 'high', 'moderate', 'low']);
  const riskFilter =
    typeof obj.riskFilter === 'string' && validRisks.has(obj.riskFilter)
      ? (obj.riskFilter as RiskLevel | 'all')
      : 'all';

  const rawAnalyst = (obj.analyst && typeof obj.analyst === 'object' ? obj.analyst : {}) as Record<
    string,
    unknown
  >;
  const analyst: AnalystPersistedState = {
    scope: rawAnalyst.scope === 'selected_only' ? 'selected_only' : 'all_active',
    question:
      typeof rawAnalyst.question === 'string' && rawAnalyst.question.trim().length > 0
        ? rawAnalyst.question
        : DEFAULT_ANALYST_QUESTION,
    error: typeof rawAnalyst.error === 'string' ? rawAnalyst.error : null,
    result:
      rawAnalyst.result &&
      typeof rawAnalyst.result === 'object' &&
      'analysis' in (rawAnalyst.result as Record<string, unknown>)
        ? (rawAnalyst.result as StructuredAnalystResult)
        : null,
  };

  const rawLoader = (obj.loader && typeof obj.loader === 'object' ? obj.loader : {}) as Record<
    string,
    unknown
  >;
  const loader: LoaderDraftState = {
    format: rawLoader.format === 'csv' ? 'csv' : 'geojson',
    rawText: typeof rawLoader.rawText === 'string' ? rawLoader.rawText : '',
    errors: Array.isArray(rawLoader.errors)
      ? rawLoader.errors.filter((x): x is string => typeof x === 'string')
      : [],
    statusMessage: typeof rawLoader.statusMessage === 'string' ? rawLoader.statusMessage : null,
  };

  const rawGee = (obj.gee && typeof obj.gee === 'object' ? obj.gee : {}) as Record<
    string,
    unknown
  >;
  const gee: GeePanelDraftState = {
    minLon: asFiniteNumber(rawGee.minLon, DEFAULT_GEE_DRAFT.minLon, 20, 38),
    minLat: asFiniteNumber(rawGee.minLat, DEFAULT_GEE_DRAFT.minLat, 19, 34),
    maxLon: asFiniteNumber(rawGee.maxLon, DEFAULT_GEE_DRAFT.maxLon, 20, 38),
    maxLat: asFiniteNumber(rawGee.maxLat, DEFAULT_GEE_DRAFT.maxLat, 19, 34),
    startYear: Math.round(asFiniteNumber(rawGee.startYear, DEFAULT_GEE_DRAFT.startYear, 2015, 2026)),
    endYear: Math.round(asFiniteNumber(rawGee.endYear, DEFAULT_GEE_DRAFT.endYear, 2016, 2026)),
    extractMessage:
      rawGee.extractMessage &&
      typeof rawGee.extractMessage === 'object' &&
      typeof (rawGee.extractMessage as Record<string, unknown>).text === 'string'
        ? (rawGee.extractMessage as GeePanelDraftState['extractMessage'])
        : null,
  };

  return {
    basemap,
    layers,
    regionFilter,
    morphologyFilter,
    minRateFilter,
    riskFilter,
    analyst,
    loader,
    gee,
  };
}

export function loadWorkspaceSession(
  storage: StorageReaderWriter | null = getDefaultSessionStorage()
): WorkspaceSessionState {
  if (!storage) return sanitizeWorkspaceSession(null);
  try {
    const raw = storage.getItem(WORKSPACE_SESSION_KEY);
    if (!raw) return sanitizeWorkspaceSession(null);
    return sanitizeWorkspaceSession(JSON.parse(raw));
  } catch {
    return sanitizeWorkspaceSession(null);
  }
}

export function saveWorkspaceSession(
  state: WorkspaceSessionState,
  storage: StorageReaderWriter | null = getDefaultSessionStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(WORKSPACE_SESSION_KEY, JSON.stringify(state));
  } catch {
    // Ignore sessionStorage write failures gracefully
  }
}
