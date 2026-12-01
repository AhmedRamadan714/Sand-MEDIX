import test from 'node:test';
import assert from 'node:assert/strict';
import { parseObservatoryUrlState, serializeObservatoryUrlState } from './urlState.ts';

test('parseObservatoryUrlState extracts valid viewport, region, site, epochs, and tab', () => {
  const parsed = parseObservatoryUrlState(
    '?tab=timeline&region=kharga_dakhla&site=kharga-barchan-1&from=2005&to=2024&lat=25.4412&lng=30.5518&z=13'
  );
  assert.deepEqual(parsed, {
    tab: 'timeline',
    region: 'kharga_dakhla',
    site: 'kharga-barchan-1',
    from: 2005,
    to: 2024,
    lat: 25.4412,
    lng: 30.5518,
    z: 13,
  });
});

test('parseObservatoryUrlState safely ignores invalid coordinates or unknown regions without throwing', () => {
  const parsed = parseObservatoryUrlState('?lat=999&lng=abc&region=mars&tab=bogus&from=2024&to=1990');
  assert.deepEqual(parsed, {});
});

test('serializeObservatoryUrlState omits default map/all params and round-trips cleanly', () => {
  const qs = serializeObservatoryUrlState({
    tab: 'map',
    region: 'all',
    site: 'siwa-star-1',
    from: 1984,
    to: 2024,
    lat: 29.15,
    lng: 25.55,
    z: 11,
  });
  assert.equal(qs, '?site=siwa-star-1&from=1984&to=2024&lat=29.1500&lng=25.5500&z=11');
  const reparsed = parseObservatoryUrlState(qs);
  assert.equal(reparsed.site, 'siwa-star-1');
  assert.equal(reparsed.from, 1984);
  assert.equal(reparsed.to, 2024);
  assert.equal(reparsed.z, 11);
});

test('parseObservatoryUrlState and serializeObservatoryUrlState handle morph, minRate, risk, and basemap cleanly', () => {
  const qs = serializeObservatoryUrlState({
    tab: 'map',
    region: 'farafra',
    morph: 'barchan',
    minRate: 9,
    risk: 'critical',
    basemap: 'dark_topo',
  });
  assert.equal(
    qs,
    '?region=farafra&morph=barchan&minRate=9&risk=critical&basemap=dark_topo'
  );
  const parsed = parseObservatoryUrlState(qs);
  assert.deepEqual(parsed, {
    region: 'farafra',
    morph: 'barchan',
    minRate: 9,
    risk: 'critical',
    basemap: 'dark_topo',
  });

  // Defaults should remain omitted
  assert.equal(
    serializeObservatoryUrlState({
      tab: 'map',
      region: 'all',
      morph: 'all',
      minRate: 0,
      risk: 'all',
      basemap: 'satellite',
    }),
    ''
  );
});

test('serializeObservatoryUrlState preserves external account/platform params like authuser and hl', () => {
  const preserved = serializeObservatoryUrlState(
    {
      tab: 'map',
      region: 'all',
      morph: 'all',
      minRate: 0,
      risk: 'all',
      basemap: 'satellite',
      site: 'farafra-qarawin-barchan',
    },
    '?authuser=1&hl=ar&site=old-site&tab=timeline'
  );
  const params = new URLSearchParams(preserved);
  assert.equal(params.get('authuser'), '1');
  assert.equal(params.get('hl'), 'ar');
  assert.equal(params.get('site'), 'farafra-qarawin-barchan');
  assert.equal(params.get('tab'), null);

  const clearedObservatory = serializeObservatoryUrlState(
    {
      tab: 'map',
      region: 'all',
      morph: 'all',
      minRate: 0,
      risk: 'all',
      basemap: 'satellite',
    },
    '?authuser=2&pli=1&z=13'
  );
  const clearedParams = new URLSearchParams(clearedObservatory);
  assert.equal(clearedParams.get('authuser'), '2');
  assert.equal(clearedParams.get('pli'), '1');
  assert.equal(clearedParams.get('z'), null);
});

