import type { RegionId } from '../types/dune.ts';

export type ObservatoryTab = 'map' | 'monitor' | 'timeline' | 'loader' | 'analyst';

export interface ObservatoryUrlState {
  lat?: number;
  lng?: number;
  z?: number;
  region?: RegionId | 'all';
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
]);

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

export function serializeObservatoryUrlState(state: ObservatoryUrlState): string {
  const params = new URLSearchParams();

  if (state.tab && state.tab !== 'map') {
    params.set('tab', state.tab);
  }
  if (state.region && state.region !== 'all') {
    params.set('region', state.region);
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
