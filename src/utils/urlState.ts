import type { DuneMorphology, RegionId, RiskLevel } from '../types/dune.ts';

export type ObservatoryTab = 'map' | 'monitor' | 'timeline' | 'loader' | 'analyst';
export type BasemapMode = 'satellite' | 'osm_topo' | 'dark_topo';

export interface ObservatoryUrlState {
  lat?: number;
  lng?: number;
  z?: number;
  region?: RegionId | 'all';
  morph?: DuneMorphology | 'all';
  minRate?: number;
  risk?: RiskLevel | 'all';
  basemap?: BasemapMode;
  site?: string;
  from?: number;
  to?: number;
  tab?: ObservatoryTab;
}

const VALID_REGIONS = new Set<string>([
  'all',
  'great_sand_sea',
  'farafra',
  'kharga_dakhla',
  'siwa',
  'north_sinai',
  'east_oweinat',
  'west_nile_natrun',
]);

const VALID_MORPHS = new Set<string>([
  'all',
  'barchan',
  'linear',
  'star',
  'transverse',
  'sand_sheet',
]);

const VALID_RISKS = new Set<string>([
  'all',
  'critical',
  'high',
  'moderate',
  'low',
]);

const VALID_BASEMAPS = new Set<string>(['satellite', 'osm_topo', 'dark_topo']);

const VALID_TABS = new Set<string>(['map', 'monitor', 'timeline', 'loader', 'analyst']);

function parseBoundedNumber(
  raw: string | null,
  min: number,
  max: number
): number | undefined {
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  if (n < min || n > max) return undefined;
  return n;
}

export function parseObservatoryUrlState(search: string): ObservatoryUrlState {
  const query = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  const result: ObservatoryUrlState = {};

  const lat = parseBoundedNumber(params.get('lat'), 19, 34);
  const lng = parseBoundedNumber(params.get('lng'), 22, 38);
  const z = parseBoundedNumber(params.get('z'), 5, 18);

  if (lat !== undefined && lng !== undefined) {
    result.lat = Number(lat.toFixed(4));
    result.lng = Number(lng.toFixed(4));
  }
  if (z !== undefined) {
    result.z = Math.round(z);
  }

  const region = params.get('region');
  if (region && VALID_REGIONS.has(region)) {
    result.region = region as RegionId | 'all';
  }

  const morph = params.get('morph');
  if (morph && VALID_MORPHS.has(morph)) {
    result.morph = morph as DuneMorphology | 'all';
  }

  const minRate = parseBoundedNumber(params.get('minRate'), 0, 50);
  if (minRate !== undefined) {
    result.minRate = Number(minRate.toFixed(1));
  }

  const risk = params.get('risk');
  if (risk && VALID_RISKS.has(risk)) {
    result.risk = risk as RiskLevel | 'all';
  }

  const basemap = params.get('basemap');
  if (basemap && VALID_BASEMAPS.has(basemap)) {
    result.basemap = basemap as BasemapMode;
  }

  const site = params.get('site')?.trim();
  if (site && site.length <= 120) {
    result.site = site;
  }

  const from = parseBoundedNumber(params.get('from'), 1950, 2050);
  const to = parseBoundedNumber(params.get('to'), 1950, 2050);
  if (from !== undefined && to !== undefined) {
    if (to >= from) {
      result.from = Math.round(from);
      result.to = Math.round(to);
    }
  } else if (from !== undefined && !params.has('to')) {
    result.from = Math.round(from);
  } else if (to !== undefined && !params.has('from')) {
    result.to = Math.round(to);
  }

  const tab = params.get('tab');
  if (tab && VALID_TABS.has(tab)) {
    result.tab = tab as ObservatoryTab;
  }

  return result;
}

const OBSERVATORY_PARAM_KEYS = [
  'tab',
  'region',
  'morph',
  'minRate',
  'risk',
  'basemap',
  'site',
  'from',
  'to',
  'lat',
  'lng',
  'z',
] as const;

export function serializeObservatoryUrlState(
  state: ObservatoryUrlState,
  existingSearch?: string
): string {
  const initialQuery = existingSearch
    ? existingSearch.startsWith('?')
      ? existingSearch.slice(1)
      : existingSearch
    : '';
  const params = new URLSearchParams(initialQuery);
  for (const key of OBSERVATORY_PARAM_KEYS) {
    params.delete(key);
  }

  if (state.tab && state.tab !== 'map') {
    params.set('tab', state.tab);
  }
  if (state.region && state.region !== 'all') {
    params.set('region', state.region);
  }
  if (state.morph && state.morph !== 'all') {
    params.set('morph', state.morph);
  }
  if (
    state.minRate !== undefined &&
    Number.isFinite(state.minRate) &&
    state.minRate > 0
  ) {
    params.set('minRate', String(state.minRate));
  }
  if (state.risk && state.risk !== 'all') {
    params.set('risk', state.risk);
  }
  if (state.basemap && state.basemap !== 'satellite') {
    params.set('basemap', state.basemap);
  }
  if (state.site) {
    params.set('site', state.site);
  }
  if (state.from !== undefined && Number.isFinite(state.from)) {
    params.set('from', String(Math.round(state.from)));
  }
  if (state.to !== undefined && Number.isFinite(state.to)) {
    params.set('to', String(Math.round(state.to)));
  }
  if (
    state.lat !== undefined &&
    state.lng !== undefined &&
    Number.isFinite(state.lat) &&
    Number.isFinite(state.lng)
  ) {
    params.set('lat', Number(state.lat).toFixed(4));
    params.set('lng', Number(state.lng).toFixed(4));
  }
  if (state.z !== undefined && Number.isFinite(state.z)) {
    params.set('z', String(Math.round(state.z)));
  }

  const qs = params.toString();
  return qs ? `?${qs}` : '';
}
