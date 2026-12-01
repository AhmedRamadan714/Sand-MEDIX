import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseClearWindSideBearing,
  computeClusteredMarkerVisibility,
  computeRegionalWindArrowKm,
  computeSelectedWindVectorMetrics,
  computeSiteDriftVectorSegment,
  shouldRenderSiteDriftVector,
} from './mapVectors';

test('shouldRenderSiteDriftVector prevents cluster starbursts below zoom 13 while keeping selected & critical vectors visible', () => {
  assert.equal(
    shouldRenderSiteDriftVector({
      zoomLevel: 6,
      isSelected: false,
      isCriticalManual: false,
      hasMeasurableDrift: true,
    }),
    false
  );
  assert.equal(
    shouldRenderSiteDriftVector({
      zoomLevel: 10,
      isSelected: false,
      isCriticalManual: false,
      hasMeasurableDrift: true,
    }),
    false
  );
  assert.equal(
    shouldRenderSiteDriftVector({
      zoomLevel: 6,
      isSelected: true,
      isCriticalManual: false,
      hasMeasurableDrift: true,
    }),
    true
  );
  assert.equal(
    shouldRenderSiteDriftVector({
      zoomLevel: 9,
      isSelected: false,
      isCriticalManual: true,
      hasMeasurableDrift: true,
    }),
    true
  );
  assert.equal(
    shouldRenderSiteDriftVector({
      zoomLevel: 13,
      isSelected: false,
      isCriticalManual: false,
      hasMeasurableDrift: true,
    }),
    true
  );
  assert.equal(
    shouldRenderSiteDriftVector({
      zoomLevel: 14,
      isSelected: true,
      isCriticalManual: true,
      hasMeasurableDrift: false,
    }),
    false
  );
});

test('computeSiteDriftVectorSegment provides readable trajectories across zooms and true scale only when visually long enough', () => {
  // At Z6 national view, arrow extends clearly beyond icon (<= 58 km) without shooting across Egypt
  const z6 = computeSiteDriftVectorSegment({
    baseLat: 25.2768,
    baseLon: 30.5061,
    currLat: 25.2719,
    currLon: 30.508,
    displacementM: 577,
    annualRateMYr: 14.43,
    azimuthDeg: 160.7,
    zoomLevel: 6,
  });
  assert.equal(z6.useTrueScale, false);
  assert.ok(z6.lengthM >= 40000 && z6.lengthM <= 58000);

  // At Z9 corridor view, arrow is a crisp ~16-22 km readable trajectory
  const z9 = computeSiteDriftVectorSegment({
    baseLat: 25.2768,
    baseLon: 30.5061,
    currLat: 25.2719,
    currLon: 30.508,
    displacementM: 577,
    annualRateMYr: 14.43,
    azimuthDeg: 160.7,
    zoomLevel: 9,
  });
  assert.equal(z9.useTrueScale, false);
  assert.ok(z9.lengthM >= 14000 && z9.lengthM <= 24000);

  // At Z11 when 577m true displacement would be < 34px, falls back to visible directional shaft
  const z11 = computeSiteDriftVectorSegment({
    baseLat: 25.2768,
    baseLon: 30.5061,
    currLat: 25.2719,
    currLon: 30.508,
    displacementM: 577,
    annualRateMYr: 14.43,
    azimuthDeg: 160.7,
    zoomLevel: 11,
  });
  assert.equal(z11.useTrueScale, false);
  assert.ok(z11.lengthM >= 1000 && z11.lengthM <= 1600);

  // At Z14 local view where 577m is > 60px, uses exact baseline->target geodesic displacement
  const z14 = computeSiteDriftVectorSegment({
    baseLat: 25.2768,
    baseLon: 30.5061,
    currLat: 25.2719,
    currLon: 30.508,
    displacementM: 577,
    annualRateMYr: 14.43,
    azimuthDeg: 160.7,
    zoomLevel: 14,
  });
  assert.equal(z14.useTrueScale, true);
  assert.equal(z14.tailLat, 25.2768);
  assert.equal(z14.tipLat, 25.2719);
});

test('computeSelectedWindVectorMetrics, chooseClearWindSideBearing, and computeRegionalWindArrowKm scale clearly', () => {
  const windZ6 = computeSelectedWindVectorMetrics(25.3, 6, 6.0);
  const windZ9 = computeSelectedWindVectorMetrics(25.3, 9, 6.0);
  const windZ14 = computeSelectedWindVectorMetrics(25.3, 14, 6.0);

  assert.ok(windZ6.lengthM >= 45000 && windZ6.lengthM <= 68000);
  assert.ok(windZ9.lengthM >= 18000 && windZ9.lengthM <= 28000);
  assert.ok(windZ14.lengthM >= 500 && windZ14.lengthM <= 850);
  assert.ok(windZ14.offsetM >= 350);

  assert.equal(chooseClearWindSideBearing(180, 270), 90);
  assert.equal(chooseClearWindSideBearing(180, 90), 270);

  assert.ok(computeRegionalWindArrowKm(6, 5.5) >= 26 && computeRegionalWindArrowKm(6, 5.5) <= 46);
  assert.ok(computeRegionalWindArrowKm(8, 5.5) >= 14 && computeRegionalWindArrowKm(8, 5.5) <= 26);
});

test('computeClusteredMarkerVisibility suppresses stacked SVG icons in dense clusters and over zoomed polygons', () => {
  const denseSites = [
    { id: 'sel', lat: 25.27, lon: 30.5, hasGeometry: true, isSelected: true, isCriticalManual: false },
    { id: 'near1', lat: 25.275, lon: 30.502, hasGeometry: true, isSelected: false, isCriticalManual: false },
    { id: 'near2', lat: 25.278, lon: 30.504, hasGeometry: true, isSelected: false, isCriticalManual: false },
    { id: 'far', lat: 27.15, lon: 28.28, hasGeometry: true, isSelected: false, isCriticalManual: false },
  ];

  const visZ6 = computeClusteredMarkerVisibility(denseSites, 6);
  assert.equal(visZ6.get('sel'), 'full');
  assert.equal(visZ6.get('near1'), 'none');
  assert.equal(visZ6.get('near2'), 'none');
  assert.equal(visZ6.get('far'), 'full');

  const visZ9 = computeClusteredMarkerVisibility(denseSites, 9);
  assert.equal(visZ9.get('sel'), 'full');
  assert.equal(visZ9.get('near1'), 'dot');
  assert.equal(visZ9.get('near2'), 'dot');
  assert.equal(visZ9.get('far'), 'full');

  const visZ12 = computeClusteredMarkerVisibility(denseSites, 12);
  assert.equal(visZ12.get('sel'), 'full');
  assert.equal(visZ12.get('near1'), 'none');
  assert.equal(visZ12.get('far'), 'none');
});
