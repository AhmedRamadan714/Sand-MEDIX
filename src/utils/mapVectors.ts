import { projectPoint } from './geomorphology.ts';

export const REGIONAL_WIND_ANCHORS: Record<string, { lat: number; lon: number }> = {
  siwa: { lat: 28.45, lon: 25.2 },
  farafra: { lat: 27.62, lon: 27.25 },
  great_sand_sea: { lat: 25.25, lon: 25.35 },
  kharga_dakhla: { lat: 24.68, lon: 29.55 },
  north_sinai: { lat: 30.52, lon: 33.45 },
  east_oweinat: { lat: 22.62, lon: 28.45 },
  west_nile_natrun: { lat: 30.35, lon: 30.15 },
};

export function metersPerPixelAtLatZoom(lat: number, zoom: number): number {
  const clampedZoom = Math.min(20, Math.max(1, zoom));
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  return (156543.03392 * cosLat) / Math.pow(2, clampedZoom);
}

/**
 * Prevents starburst clutter on dense clusters (Kharga/Dakhla & GEE polygons):
 * - At regional/corridor zoom (< 13), drift arrows render ONLY for the selected site
 *   or critical-priority manual threats.
 * - At close dune-inspection zoom (>= 13), individual polygons are separated enough
 *   to show true-scale drift arrows cleanly without overlapping neighbors.
 */
export function shouldRenderSiteDriftVector(params: {
  zoomLevel: number;
  isSelected: boolean;
  isCriticalManual: boolean;
  hasMeasurableDrift: boolean;
}): boolean {
  if (!params.hasMeasurableDrift) return false;
  if (params.isSelected || params.isCriticalManual) return true;
  return params.zoomLevel >= 13;
}

/**
 * Computes a balanced, readable, zoom-appropriate dune drift arrow segment:
 * - Uses exact true-scale baseline->target geodesic displacement when zoom >= 11 AND
 *   the rendered displacement spans at least 34 px (so the arrow never shrinks inside the marker).
 * - Otherwise renders a clear ~48–76 px directional trajectory shaft scaled to zoom level
 *   and bounded per zoom tier so it stays readable without crisscrossing neighboring clusters.
 */
export function computeSiteDriftVectorSegment(params: {
  baseLat: number;
  baseLon: number;
  currLat: number;
  currLon: number;
  displacementM: number;
  annualRateMYr: number;
  azimuthDeg: number;
  zoomLevel: number;
}): {
  useTrueScale: boolean;
  tailLat: number;
  tailLon: number;
  tipLat: number;
  tipLon: number;
  lengthM: number;
} {
  const {
    baseLat,
    baseLon,
    currLat,
    currLon,
    displacementM,
    annualRateMYr,
    azimuthDeg,
    zoomLevel,
  } = params;

  const mPerPx = metersPerPixelAtLatZoom(currLat, zoomLevel);
  const trueScalePx = displacementM / Math.max(0.5, mPerPx);

  if (
    zoomLevel >= 11 &&
    displacementM > 15 &&
    displacementM <= 1500 &&
    trueScalePx >= 34
  ) {
    return {
      useTrueScale: true,
      tailLat: baseLat,
      tailLon: baseLon,
      tipLat: currLat,
      tipLon: currLon,
      lengthM: displacementM,
    };
  }

  const targetPx = Math.min(76, Math.max(48, 44 + annualRateMYr * 1.9));
  const maxMetersForZoom =
    zoomLevel >= 13
      ? 520
      : zoomLevel >= 11
        ? 1600
        : zoomLevel >= 9
          ? 24000
          : 58000;
  const lengthM = Math.min(maxMetersForZoom, Math.max(95, mPerPx * targetPx));

  const tip = projectPoint(currLat, currLon, lengthM, azimuthDeg);
  return {
    useTrueScale: false,
    tailLat: currLat,
    tailLon: currLon,
    tipLat: tip.lat,
    tipLon: tip.lon,
    lengthM: Math.round(lengthM),
  };
}

/**
 * Picks whether to offset the supporting wind arrow to the left (-90 deg) or
 * right (+90 deg) side of the dune's windward/downwind axis so it never overlaps
 * the infrastructure threat link or the dune's drift line.
 */
export function chooseClearWindSideBearing(
  windTowardDeg: number,
  infraBearingDeg?: number | null
): number {
  const leftSide = (windTowardDeg + 270) % 360;
  const rightSide = (windTowardDeg + 90) % 360;
  if (infraBearingDeg === undefined || infraBearingDeg === null || !Number.isFinite(infraBearingDeg)) {
    return leftSide;
  }
  const diffLeft = Math.abs((((infraBearingDeg - leftSide + 540) % 360) - 180));
  const diffRight = Math.abs((((infraBearingDeg - rightSide + 540) % 360) - 180));
  return diffLeft >= diffRight ? leftSide : rightSide;
}

/**
 * Computes balanced offset and length (~66–108 px) for the selected site's supporting
 * meteorological wind arrow ("متجه إلى") so its trajectory is unmistakable at all zoom levels.
 */
export function computeSelectedWindVectorMetrics(
  lat: number,
  zoomLevel: number,
  windSpeedMs: number
): { offsetM: number; lengthM: number } {
  const mPerPx = metersPerPixelAtLatZoom(lat, zoomLevel);
  const offsetM = Math.min(42000, Math.max(90, mPerPx * 56));
  const targetPx = Math.min(108, Math.max(66, 54 + windSpeedMs * 5.5));
  const maxWindMeters =
    zoomLevel >= 13 ? 850 : zoomLevel >= 11 ? 2600 : zoomLevel >= 9 ? 28000 : 68000;
  const lengthM = Math.min(maxWindMeters, Math.max(120, mPerPx * targetPx));
  return {
    offsetM: Math.round(offsetM),
    lengthM: Math.round(lengthM),
  };
}

export function computeRegionalWindArrowKm(zoomLevel: number, windSpeedMs: number): number {
  if (zoomLevel <= 6) {
    return Number(Math.min(46, Math.max(26, windSpeedMs * 5.2)).toFixed(1));
  }
  return Number(Math.min(26, Math.max(14, windSpeedMs * 3.0)).toFixed(1));
}

/**
 * Determines which sites should display full SVG icons vs lightweight dots/polygons
 * so dense clusters (e.g., 10-25 sites in Kharga) never stack 22px icons over each other.
 */
export function computeClusteredMarkerVisibility(
  sites: Array<{
    id: string;
    lat: number;
    lon: number;
    hasGeometry: boolean;
    isSelected: boolean;
    isCriticalManual: boolean;
  }>,
  zoomLevel: number,
  minPixelSpacing = 22
): Map<string, 'full' | 'dot' | 'none'> {
  const result = new Map<string, 'full' | 'dot' | 'none'>();
  const placedFullCoords: Array<{ lat: number; lon: number }> = [];
  const placedDotCoords: Array<{ lat: number; lon: number }> = [];

  for (const s of sites) {
    if (s.isSelected || s.isCriticalManual) {
      result.set(s.id, 'full');
      placedFullCoords.push({ lat: s.lat, lon: s.lon });
    }
  }

  const effectiveFullSpacingPx = zoomLevel <= 7 ? Math.max(minPixelSpacing, 30) : minPixelSpacing;

  for (const s of sites) {
    if (result.has(s.id)) continue;

    if (s.hasGeometry && zoomLevel >= 11) {
      result.set(s.id, 'none');
      continue;
    }
    if (s.hasGeometry && zoomLevel >= 10) {
      result.set(s.id, 'dot');
      continue;
    }

    const mPerPx = metersPerPixelAtLatZoom(s.lat, zoomLevel);
    const minDistMeters = mPerPx * effectiveFullSpacingPx;
    const minDegApprox = minDistMeters / 111000;

    const collidesWithFull = placedFullCoords.some(
      (p) => Math.hypot(s.lat - p.lat, (s.lon - p.lon) * 0.9) < minDegApprox
    );

    if (collidesWithFull) {
      if (zoomLevel <= 7) {
        const dotMinDegApprox = (mPerPx * 11) / 111000;
        const overlapsExisting =
          placedFullCoords.some(
            (p) => Math.hypot(s.lat - p.lat, (s.lon - p.lon) * 0.9) < dotMinDegApprox
          ) ||
          placedDotCoords.some(
            (p) => Math.hypot(s.lat - p.lat, (s.lon - p.lon) * 0.9) < dotMinDegApprox
          );
        if (overlapsExisting) {
          result.set(s.id, 'none');
          continue;
        }
      }
      result.set(s.id, 'dot');
      placedDotCoords.push({ lat: s.lat, lon: s.lon });
    } else {
      result.set(s.id, 'full');
      placedFullCoords.push({ lat: s.lat, lon: s.lon });
    }
  }

  return result;
}
