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
