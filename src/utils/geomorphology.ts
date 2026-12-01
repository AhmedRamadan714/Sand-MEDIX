import type {
  DataSourceTier,
  DuneEpoch,
  DuneGeometry,
  DuneMorphology,
  DuneSite,
  InfrastructureRiskAssessment,
  IntervalMigrationMetrics,
  MonitoringPriority,
  RegionId,
  RiskLevel,
  SiteComputedAnalysis,
  UTMCoordinates,
} from '../types/dune.ts';

const WGS84_A = 6378137.0;
const WGS84_E2 = 0.00669437999014;
const EARTH_MEAN_RADIUS_M = 6371008.8;

/**
 * Converts WGS84 geographic coordinates (lat, lon in decimal degrees)
 * to exact UTM Zone Easting/Northing meters (WGS84 ellipsoid Transverse Mercator).
 */
export function latLonToUTM(lat: number, lon: number): UTMCoordinates {
  const zone = Math.floor((lon + 180) / 6) + 1;
  const hemisphere: 'N' | 'S' = lat >= 0 ? 'N' : 'S';
  const epsg = hemisphere === 'N' ? `EPSG:326${zone}` : `EPSG:327${zone}`;

  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const lonOriginDeg = (zone - 1) * 6 - 180 + 3;
  const lonOriginRad = (lonOriginDeg * Math.PI) / 180;

  const k0 = 0.9996;
  const eccPrimeSquared = WGS84_E2 / (1 - WGS84_E2);

  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const tanLat = Math.tan(latRad);

  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = eccPrimeSquared * cosLat * cosLat;
  const A = cosLat * (lonRad - lonOriginRad);

  const M =
    WGS84_A *
    ((1 - WGS84_E2 / 4 - (3 * WGS84_E2 ** 2) / 64 - (5 * WGS84_E2 ** 3) / 256) * latRad -
      ((3 * WGS84_E2) / 8 + (3 * WGS84_E2 ** 2) / 32 + (45 * WGS84_E2 ** 3) / 1024) *
        Math.sin(2 * latRad) +
      ((15 * WGS84_E2 ** 2) / 256 + (45 * WGS84_E2 ** 3) / 1024) * Math.sin(4 * latRad) -
      ((35 * WGS84_E2 ** 3) / 3072) * Math.sin(6 * latRad));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * eccPrimeSquared) * A ** 5) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * eccPrimeSquared) * A ** 6) / 720));

  if (lat < 0) {
    northing += 10000000.0;
  }

  return {
    zone,
    hemisphere,
    epsg,
    easting: Math.round(easting * 10) / 10,
    northing: Math.round(northing * 10) / 10,
    formatted: `${zone}${hemisphere} ${Math.round(easting)}E ${Math.round(northing)}N`,
  };
}

/**
 * Computes geodesic distance (m) and forward azimuth (degrees clockwise from North 0..360).
 */
export function geodesicDistanceAndAzimuth(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): { distanceM: number; azimuthDeg: number } {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLambda = ((lon2 - lon1) * Math.PI) / 180;

  const sinDPhi2 = Math.sin(dPhi / 2);
  const sinDLambda2 = Math.sin(dLambda / 2);

  const a =
    sinDPhi2 * sinDPhi2 +
    Math.cos(phi1) * Math.cos(phi2) * sinDLambda2 * sinDLambda2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceM = EARTH_MEAN_RADIUS_M * c;

  if (distanceM < 1e-6) {
    return { distanceM: 0, azimuthDeg: 0 };
  }

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  const azimuthDeg = ((theta * 180) / Math.PI + 360) % 360;

  return { distanceM, azimuthDeg };
}

/**
 * Computes geodesic polyline length in meters from [lon, lat][] vertices.
 */
export function computeLineLengthM(coords: [number, number][]): number {
  if (coords.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const [lon1, lat1] = coords[i];
    const [lon2, lat2] = coords[i + 1];
    total += geodesicDistanceAndAzimuth(lat1, lon1, lat2, lon2).distanceM;
  }
  return Math.round(total * 10) / 10;
}

/**
 * Computes spherical ring area in square meters using the shoelace spherical excess formula
 * over [lon, lat][] rings (accurate for dune-scale and regional polygons on Earth).
 */
function computeRingAreaM2(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  let total = 0;
  const len = ring.length;
  for (let i = 0; i < len; i++) {
    const [lon1Deg, lat1Deg] = ring[i];
    const [lon2Deg, lat2Deg] = ring[(i + 1) % len];
    const lon1 = (lon1Deg * Math.PI) / 180;
    const lon2 = (lon2Deg * Math.PI) / 180;
    const lat1 = (lat1Deg * Math.PI) / 180;
    const lat2 = (lat2Deg * Math.PI) / 180;
    total += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }
  return Math.abs((total * EARTH_MEAN_RADIUS_M * EARTH_MEAN_RADIUS_M) / 2);
}

/**
 * Computes polygon area in square meters (outer ring minus optional interior holes).
 */
export function computePolygonAreaM2(rings: [number, number][][]): number {
  if (rings.length === 0) return 0;
  let area = computeRingAreaM2(rings[0]);
  for (let i = 1; i < rings.length; i++) {
    area = Math.max(0, area - computeRingAreaM2(rings[i]));
  }
  return Math.round(area * 10) / 10;
}

export function computeGeometryMetrics(geometry?: DuneGeometry): {
  areaM2: number | null;
  crestLengthM: number | null;
} {
  if (!geometry) return { areaM2: null, crestLengthM: null };
  if (geometry.type === 'Polygon') {
    const areaM2 = computePolygonAreaM2(geometry.coordinates);
    const perimeter = geometry.coordinates[0]
      ? computeLineLengthM(geometry.coordinates[0])
      : null;
    return { areaM2, crestLengthM: perimeter };
  }
  if (geometry.type === 'MultiPolygon') {
    const areaM2 = geometry.coordinates.reduce(
      (sum, poly) => sum + computePolygonAreaM2(poly),
      0
    );
    return { areaM2: Math.round(areaM2 * 10) / 10, crestLengthM: null };
  }
  if (geometry.type === 'LineString') {
    return { areaM2: null, crestLengthM: computeLineLengthM(geometry.coordinates) };
  }
  return { areaM2: null, crestLengthM: null };
}

/**
 * Translates a site's geometry by (dLat, dLon) relative to its latest observed epoch
 * so historical baseline polygons or crest lines can be visualized accurately against target positions.
 */
export function shiftDuneGeometry(
  geometry: DuneGeometry,
  dLat: number,
  dLon: number
): DuneGeometry {
  const shiftPt = ([lon, lat]: [number, number]): [number, number] => [
    Number((lon + dLon).toFixed(6)),
    Number((lat + dLat).toFixed(6)),
  ];

  if (geometry.type === 'LineString') {
    return {
      ...geometry,
      coordinates: geometry.coordinates.map(shiftPt),
    };
  }
  if (geometry.type === 'Polygon') {
    return {
      ...geometry,
      coordinates: geometry.coordinates.map((ring) => ring.map(shiftPt)),
    };
  }
  return {
    ...geometry,
    coordinates: geometry.coordinates.map((poly) =>
      poly.map((ring) => ring.map(shiftPt))
    ),
  };
}

/**
 * Translates a site's stored geometry from its latest observed epoch to the active targetEpoch
 * so exported GeoJSON/KML polygons align consistently with the target point & migration vector.
 */
export function resolveShiftedGeometryForEpoch(
  site: DuneSite,
  targetLat: number,
  targetLon: number
): DuneGeometry | undefined {
  if (!site.geometry) return undefined;
  if (!Array.isArray(site.epochs) || site.epochs.length === 0) return site.geometry;
  const sorted = [...site.epochs].sort((a, b) => a.year - b.year);
  const latestObs = sorted[sorted.length - 1];
  const dLat = targetLat - latestObs.lat;
  const dLon = targetLon - latestObs.lon;
  if (Math.abs(dLat) < 1e-9 && Math.abs(dLon) < 1e-9) {
    return site.geometry;
  }
  return shiftDuneGeometry(site.geometry, dLat, dLon);
}

/**
 * Projects a coordinate forward by distance (m) along a forward azimuth (deg).
 */
export function projectPoint(
  lat: number,
  lon: number,
  distanceM: number,
  azimuthDeg: number
): { lat: number; lon: number } {
  const delta = distanceM / EARTH_MEAN_RADIUS_M;
  const theta = (azimuthDeg * Math.PI) / 180;
  const phi1 = (lat * Math.PI) / 180;
  const lambda1 = (lon * Math.PI) / 180;

  const phi2 = Math.asin(
    Math.sin(phi1) * Math.cos(delta) +
      Math.cos(phi1) * Math.sin(delta) * Math.cos(theta)
  );
  const lambda2 =
    lambda1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2)
    );

  return {
    lat: (phi2 * 180) / Math.PI,
    lon: (((lambda2 * 180) / Math.PI + 540) % 360) - 180,
  };
}

/**
 * Shortest signed angular difference from azimuth A to azimuth B (-180 .. +180 deg).
 */
export function angularDifferenceDeg(fromDeg: number, toDeg: number): number {
  let diff = ((toDeg - fromDeg + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

export function azimuthToArabicDirection(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const sectors = [
    { max: 22.5, label: 'شمال (N)' },
    { max: 67.5, label: 'شمال شرق (NE)' },
    { max: 112.5, label: 'شرق (E)' },
    { max: 157.5, label: 'جنوب شرق (SSE/SE)' },
    { max: 202.5, label: 'جنوب (S)' },
    { max: 247.5, label: 'جنوب غرب (SW)' },
    { max: 292.5, label: 'غرب (W)' },
    { max: 337.5, label: 'شمال غرب (NW)' },
    { max: 360, label: 'شمال (N)' },
  ];
  const match = sectors.find((s) => normalized <= s.max);
  return match ? match.label : 'شمال (N)';
}

export function computeIntervalMetrics(
  fromEpoch: DuneEpoch,
  toEpoch: DuneEpoch
): IntervalMigrationMetrics {
  const years = Math.max(0.01, toEpoch.year - fromEpoch.year);
  const { distanceM, azimuthDeg } = geodesicDistanceAndAzimuth(
    fromEpoch.lat,
    fromEpoch.lon,
    toEpoch.lat,
    toEpoch.lon
  );
  const annualRateMYr = distanceM / years;
  const combinedPosUncertainty = Math.sqrt(
    fromEpoch.uncertaintyM ** 2 + toEpoch.uncertaintyM ** 2
  );
  const rateUncertaintyMYr = combinedPosUncertainty / years;

  return {
    fromYear: fromEpoch.year,
    toYear: toEpoch.year,
    years,
    displacementM: Math.round(distanceM * 10) / 10,
    annualRateMYr: Math.round(annualRateMYr * 100) / 100,
    azimuthDeg: Math.round(azimuthDeg * 10) / 10,
    directionLabelAr: azimuthToArabicDirection(azimuthDeg),
    rateUncertaintyMYr: Math.round(rateUncertaintyMYr * 100) / 100,
    positionalUncertaintyM: Math.round(combinedPosUncertainty * 10) / 10,
  };
}

/**
 * Interpolates or models a dune epoch at any requested year.
 */
export function resolveEpochAtYear(
  epochs: DuneEpoch[],
  targetYear: number
): { epoch: DuneEpoch; isModeledProjection: boolean } {
  const sorted = [...epochs].sort((a, b) => a.year - b.year);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (targetYear <= first.year) {
    return { epoch: first, isModeledProjection: false };
  }

  if (targetYear <= last.year) {
    const exact = sorted.find((e) => e.year === targetYear);
    if (exact) return { epoch: exact, isModeledProjection: false };

    let prev = first;
    let next = last;
    for (let i = 0; i < sorted.length - 1; i++) {
      if (sorted[i].year <= targetYear && sorted[i + 1].year >= targetYear) {
        prev = sorted[i];
        next = sorted[i + 1];
        break;
      }
    }
    const span = Math.max(1, next.year - prev.year);
    const t = (targetYear - prev.year) / span;
    const { distanceM, azimuthDeg } = geodesicDistanceAndAzimuth(
      prev.lat,
      prev.lon,
      next.lat,
      next.lon
    );
    const pos = projectPoint(prev.lat, prev.lon, distanceM * t, azimuthDeg);

    return {
      epoch: {
        year: targetYear,
        lat: Number(pos.lat.toFixed(6)),
        lon: Number(pos.lon.toFixed(6)),
        crestHeightM: Number(
          (prev.crestHeightM + (next.crestHeightM - prev.crestHeightM) * t).toFixed(1)
        ),
        hornWidthM:
          prev.hornWidthM && next.hornWidthM
            ? Math.round(prev.hornWidthM + (next.hornWidthM - prev.hornWidthM) * t)
            : next.hornWidthM,
        morphologyProcess: next.morphologyProcess,
        morphologyNoteAr: next.morphologyNoteAr,
        resolutionM: Math.max(prev.resolutionM, next.resolutionM),
        sensorSource: `استيفاء خطي بين ${prev.year} و${next.year}`,
        uncertaintyM: Number(
          Math.max(prev.uncertaintyM, next.uncertaintyM).toFixed(1)
        ),
        sourceTier: next.sourceTier,
      },
      isModeledProjection: false,
    };
  }

  // Extrapolation beyond latest observed epoch: strictly marked as modeled_projection
  const prev = sorted.length >= 2 ? sorted[sorted.length - 2] : first;
  const interval = computeIntervalMetrics(prev, last);
  const deltaYears = targetYear - last.year;
  const projectedDist = interval.annualRateMYr * deltaYears;
  const projectedPos = projectPoint(last.lat, last.lon, projectedDist, interval.azimuthDeg);
  const projectedUncertainty =
    last.uncertaintyM + interval.rateUncertaintyMYr * deltaYears * 1.35;

  return {
    epoch: {
      year: targetYear,
      lat: Number(projectedPos.lat.toFixed(6)),
      lon: Number(projectedPos.lon.toFixed(6)),
      crestHeightM: last.crestHeightM,
      hornWidthM: last.hornWidthM,
      morphologyProcess: 'migration',
      morphologyNoteAr: `إسقاط تحليلي خطي مبني على معدل الفترة ${prev.year}–${last.year} (${interval.annualRateMYr} م/سنة).`,
      resolutionM: last.resolutionM,
      sensorSource: `نموذج استقراء خطي (${prev.year}–${last.year})`,
      uncertaintyM: Number(projectedUncertainty.toFixed(1)),
      sourceTier: 'modeled_projection',
    },
    isModeledProjection: true,
  };
}

export const CORRIDOR_MAX_ALIGNED_ANGLE_DEG = 50;
export const CORRIDOR_MIN_CLOSING_RATE_MYR = 0.25;

export interface UnifiedCorridorRiskMetrics {
  level: RiskLevel;
  labelAr: string;
  labelEn: string;
  distanceM: number;
  distanceUncertaintyM: number;
  bearingToTargetDeg: number;
  directionToTargetAr: string;
  relativeAngleDeg: number;
  alignedWithDrift: boolean;
  alignmentCos: number;
  closingRateMYr: number;
  closingRateUncertaintyMYr: number;
  estimatedYearsToImpact: number | null;
  timeToImpactUncertaintyYr: number | null;
}

const UNIFIED_RISK_LABELS: Record<RiskLevel, { ar: string; en: string }> = {
  critical: { ar: 'حرج — تداخل وشيك', en: 'Critical Encroachment' },
  high: { ar: 'مرتفع — زحف متجه', en: 'High Exposure' },
  moderate: { ar: 'متوسط — نطاق مراقبة', en: 'Moderate Proximity' },
  low: { ar: 'منخفض — مسافة آمنة', en: 'Low Proximity' },
};

/**
 * Canonical corridor-risk evaluator shared identically by site tables/exports
 * (`assessInfrastructureRisk`) and interactive target proximity (`assessCustomHazardProximity`).
 */
export function evaluateCorridorRisk(params: {
  duneLat: number;
  duneLon: number;
  duneRateMYr: number;
  duneAzimuthDeg: number;
  duneUncertaintyM: number;
  rateUncertaintyMYr: number;
  targetLat: number;
  targetLon: number;
}): UnifiedCorridorRiskMetrics {
  const { distanceM: rawDistanceM, azimuthDeg: bearingToTargetDeg } = geodesicDistanceAndAzimuth(
    params.duneLat,
    params.duneLon,
    params.targetLat,
    params.targetLon
  );

  const distanceM = Math.round(rawDistanceM);
  const deltaAngle = angularDifferenceDeg(params.duneAzimuthDeg, bearingToTargetDeg);
  const relativeAngleDeg = Math.round(Math.abs(deltaAngle) * 10) / 10;
  const alignedWithDrift = relativeAngleDeg <= CORRIDOR_MAX_ALIGNED_ANGLE_DEG;
  const alignmentCos = Math.cos((relativeAngleDeg * Math.PI) / 180);

  const closingRateRaw = alignedWithDrift
    ? Math.max(0, params.duneRateMYr * alignmentCos)
    : 0;
  const closingRateUncertaintyRaw = alignedWithDrift
    ? Math.max(0, params.rateUncertaintyMYr * alignmentCos)
    : 0;

  const distanceUncertaintyM = Math.max(
    1,
    Math.round(params.duneUncertaintyM * 10) / 10
  );

  let estimatedYearsToImpact: number | null = null;
  let timeToImpactUncertaintyYr: number | null = null;

  if (alignedWithDrift && closingRateRaw > CORRIDOR_MIN_CLOSING_RATE_MYR) {
    const tti = distanceM / closingRateRaw;
    estimatedYearsToImpact = Math.round(tti * 10) / 10;
    const relD = distanceM > 1 ? distanceUncertaintyM / distanceM : 0.5;
    const relV = closingRateUncertaintyRaw / closingRateRaw;
    const sigmaT = tti * Math.sqrt(relD * relD + relV * relV);
    timeToImpactUncertaintyYr = Math.max(0.2, Math.round(sigmaT * 10) / 10);
  }

  let level: RiskLevel = 'low';
  if (
    distanceM <= 300 ||
    (alignedWithDrift && estimatedYearsToImpact !== null && estimatedYearsToImpact <= 15)
  ) {
    level = 'critical';
  } else if (
    distanceM <= 900 ||
    (alignedWithDrift && estimatedYearsToImpact !== null && estimatedYearsToImpact <= 45)
  ) {
    level = 'high';
  } else if (
    distanceM <= 2500 ||
    (alignedWithDrift && estimatedYearsToImpact !== null && estimatedYearsToImpact <= 120)
  ) {
    level = 'moderate';
  }

  return {
    level,
    labelAr: UNIFIED_RISK_LABELS[level].ar,
    labelEn: UNIFIED_RISK_LABELS[level].en,
    distanceM,
    distanceUncertaintyM,
    bearingToTargetDeg: Math.round(bearingToTargetDeg * 10) / 10,
    directionToTargetAr: azimuthToArabicDirection(bearingToTargetDeg),
    relativeAngleDeg,
    alignedWithDrift,
    alignmentCos: Math.round(alignmentCos * 1000) / 1000,
    closingRateMYr: Math.round(closingRateRaw * 100) / 100,
    closingRateUncertaintyMYr: Math.round(closingRateUncertaintyRaw * 100) / 100,
    estimatedYearsToImpact,
    timeToImpactUncertaintyYr,
  };
}

export function assessInfrastructureRisk(
  site: DuneSite,
  currentEpoch: DuneEpoch,
  annualRateMYr: number,
  driftAzimuthDeg: number,
  rateUncertaintyMYr = 0.5
): InfrastructureRiskAssessment {
  const evaluated = evaluateCorridorRisk({
    duneLat: currentEpoch.lat,
    duneLon: currentEpoch.lon,
    duneRateMYr: annualRateMYr,
    duneAzimuthDeg: driftAzimuthDeg,
    duneUncertaintyM: currentEpoch.uncertaintyM,
    rateUncertaintyMYr,
    targetLat: site.nearestInfra.lat,
    targetLon: site.nearestInfra.lon,
  });

  return {
    level: evaluated.level,
    labelAr: evaluated.labelAr,
    labelEn: evaluated.labelEn,
    distanceM: evaluated.distanceM,
    distanceUncertaintyM: evaluated.distanceUncertaintyM,
    bearingToInfraDeg: evaluated.bearingToTargetDeg,
    directionToInfraAr: evaluated.directionToTargetAr,
    relativeAngleDeg: evaluated.relativeAngleDeg,
    alignedWithDrift: evaluated.alignedWithDrift,
    alignmentCos: evaluated.alignmentCos,
    closingRateMYr: evaluated.closingRateMYr,
    closingRateUncertaintyMYr: evaluated.closingRateUncertaintyMYr,
    estimatedYearsToImpact: evaluated.estimatedYearsToImpact,
    timeToImpactUncertaintyYr: evaluated.timeToImpactUncertaintyYr,
  };
}

export function computeSiteAnalysis(
  site: DuneSite,
  baselineYear: number,
  targetYear: number
): SiteComputedAnalysis {
  const safeEpochs: DuneEpoch[] =
    Array.isArray(site.epochs) && site.epochs.length > 0
      ? site.epochs
      : [
          {
            year: 2024,
            lat: 25.45,
            lon: 30.55,
            crestHeightM: 12,
            morphologyProcess: 'migration',
            morphologyNoteAr: 'نقطة مرجعية احتياطية.',
            resolutionM: 10,
            sensorSource: 'Fallback Reference',
            uncertaintyM: 10,
            sourceTier: site.sourceTier ?? 'curated_seed',
          },
        ];
  const safeSite: DuneSite = {
    ...site,
    epochs: safeEpochs,
    nearestInfra: site.nearestInfra ?? {
      nameAr: 'معلم مرجعي',
      nameEn: 'Reference Asset',
      type: 'highway',
      lat: safeEpochs[0].lat,
      lon: safeEpochs[0].lon,
    },
  };

  const sorted = [...safeSite.epochs].sort((a, b) => a.year - b.year);
  const earliest = sorted[0];

  const resolvedBaseline = resolveEpochAtYear(sorted, baselineYear);
  const resolvedTarget = resolveEpochAtYear(sorted, targetYear);

  const baselineEpoch = resolvedBaseline.epoch;
  const targetEpoch = resolvedTarget.epoch;
  const isModeledProjection = resolvedTarget.isModeledProjection;

  const interval = computeIntervalMetrics(baselineEpoch, targetEpoch);
  const cumulativeFromEarliest = computeIntervalMetrics(earliest, targetEpoch);

  let directionalShiftDeg: number | null = null;
  if (baselineEpoch.year > earliest.year) {
    const prior = computeIntervalMetrics(earliest, baselineEpoch);
    if (prior.displacementM > 2 && interval.displacementM > 2) {
      directionalShiftDeg =
        Math.round(angularDifferenceDeg(prior.azimuthDeg, interval.azimuthDeg) * 10) / 10;
    }
  } else if (sorted.length >= 3) {
    const mid = sorted[Math.floor(sorted.length / 2)];
    const firstHalf = computeIntervalMetrics(earliest, mid);
    const secondHalf = computeIntervalMetrics(mid, sorted[sorted.length - 1]);
    if (firstHalf.displacementM > 2 && secondHalf.displacementM > 2) {
      directionalShiftDeg =
        Math.round(angularDifferenceDeg(firstHalf.azimuthDeg, secondHalf.azimuthDeg) * 10) / 10;
    }
  }

  const effectiveSourceTier: DataSourceTier = isModeledProjection
    ? 'modeled_projection'
    : site.sourceTier;

  const risk = assessInfrastructureRisk(
    safeSite,
    targetEpoch,
    interval.annualRateMYr,
    interval.azimuthDeg,
    interval.rateUncertaintyMYr
  );

  const geomMetrics = computeGeometryMetrics(safeSite.geometry);

  return {
    baselineEpoch,
    targetEpoch,
    isModeledProjection,
    effectiveSourceTier,
    interval,
    cumulativeFromEarliest,
    directionalShiftDeg,
    utmCurrent: latLonToUTM(targetEpoch.lat, targetEpoch.lon),
    utmBaseline: latLonToUTM(baselineEpoch.lat, baselineEpoch.lon),
    risk,
    computedAreaM2: safeSite.areaM2 ?? geomMetrics.areaM2,
    computedCrestLengthM: safeSite.crestLengthM ?? geomMetrics.crestLengthM,
  };
}

function normalizeRegion(val?: string): RegionId {
  const s = (val ?? '').toLowerCase();
  if (s.includes('sinai') || s.includes('سيناء')) return 'north_sinai';
  if (s.includes('oweinat') || s.includes('toshka') || s.includes('عوينات') || s.includes('توشكى'))
    return 'east_oweinat';
  if (s.includes('natrun') || s.includes('west_nile') || s.includes('نطرون') || s.includes('غرب النيل'))
    return 'west_nile_natrun';
  if (s.includes('siwa') || s.includes('سيوة')) return 'siwa';
  if (s.includes('farafra') || s.includes('فرافرة')) return 'farafra';
  if (s.includes('kharga') || s.includes('dakhla') || s.includes('خارجة') || s.includes('داخلة'))
    return 'kharga_dakhla';
  return 'great_sand_sea';
}

function normalizeMorphology(val?: string): DuneMorphology {
  const s = (val ?? '').toLowerCase();
  if (s.includes('linear') || s.includes('seif') || s.includes('طول') || s.includes('سيف'))
    return 'linear';
  if (s.includes('star') || s.includes('نجم')) return 'star';
  if (s.includes('transverse') || s.includes('مستعرض')) return 'transverse';
  if (s.includes('sheet') || s.includes('ripple') || s.includes('فرش') || s.includes('تموج'))
    return 'sand_sheet';
  return 'barchan';
}

function sanitizeRing(rawRing: unknown): [number, number][] {
  if (!Array.isArray(rawRing)) return [];
  return rawRing
    .filter((pt) => Array.isArray(pt) && pt.length >= 2)
    .map((pt) => [Number((pt as number[])[0]), Number((pt as number[])[1])] as [number, number])
    .filter(([lon, lat]) => !Number.isNaN(lon) && !Number.isNaN(lat));
}

function normalizeInfraType(
  val?: string
): 'highway' | 'oasis_wells' | 'agriculture' | 'railway' {
  const s = (val ?? '').toLowerCase();
  if (s.includes('rail') || s.includes('سكة')) return 'railway';
  if (s.includes('agri') || s.includes('farm') || s.includes('زراع') || s.includes('مزارع'))
    return 'agriculture';
  if (s.includes('well') || s.includes('oasis') || s.includes('بئر') || s.includes('واح'))
    return 'oasis_wells';
  return 'highway';
}

function normalizeImportedTier(val?: string): DataSourceTier {
  const s = (val ?? '').toLowerCase();
  if (s === 'gee_extraction' || s.includes('gee')) return 'gee_extraction';
  if (s === 'manual_threat' || s.includes('manual')) return 'manual_threat';
  if (s === 'literature_reference' || s.includes('literature')) return 'literature_reference';
  return 'verified_import';
}

function normalizePriority(val?: unknown): MonitoringPriority | undefined {
  const s = String(val ?? '').toLowerCase();
  if (s === 'critical') return 'critical';
  if (s === 'high') return 'high';
  if (s === 'normal') return 'normal';
  return undefined;
}

export function parseGeoJSONToDuneSites(rawText: string): {
  sites: DuneSite[];
  errors: string[];
} {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { sites: [], errors: ['ملف JSON غير صالح: تعذر تحليل البنية النحوية.'] };
  }

  const obj = parsed as { type?: string; features?: unknown[] };
  const features =
    obj?.type === 'FeatureCollection' && Array.isArray(obj.features)
      ? obj.features
      : obj?.type === 'Feature'
        ? [obj]
        : null;

  if (!features || features.length === 0) {
    return {
      sites: [],
      errors: ['يجب أن يحتوي GeoJSON على FeatureCollection أو Feature صالح مع إحداثيات.'],
    };
  }

  const sites: DuneSite[] = [];
  features.forEach((feat, idx) => {
    const f = feat as {
      geometry?: { type?: string; coordinates?: unknown };
      properties?: Record<string, unknown>;
    };
    const props = f.properties ?? {};
    const geom = f.geometry;
    if (!geom || !geom.coordinates) {
      errors.push(`العنصر رقم ${idx + 1}: يفتقد إلى Geometry أو Coordinates.`);
      return;
    }

    const resolvedTier = normalizeImportedTier(String(props.sourceTier ?? props.source_tier ?? ''));

    let lat: number | undefined;
    let lon: number | undefined;
    let prevLat: number | undefined;
    let prevLon: number | undefined;
    let parsedGeometry: DuneGeometry | undefined;

    if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      lon = Number(geom.coordinates[0]);
      lat = Number(geom.coordinates[1]);
    } else if (
      geom.type === 'LineString' &&
      Array.isArray(geom.coordinates) &&
      geom.coordinates.length >= 2
    ) {
      const lineCoords = sanitizeRing(geom.coordinates);
      if (lineCoords.length >= 2) {
        const isMigrationVec = props.featureRole === 'migration_vector';
        if (isMigrationVec) {
          prevLon = lineCoords[0][0];
          prevLat = lineCoords[0][1];
          lon = lineCoords[lineCoords.length - 1][0];
          lat = lineCoords[lineCoords.length - 1][1];
        } else {
          lon = lineCoords.reduce((acc, pt) => acc + pt[0], 0) / lineCoords.length;
          lat = lineCoords.reduce((acc, pt) => acc + pt[1], 0) / lineCoords.length;
          parsedGeometry = {
            type: 'LineString',
            coordinates: lineCoords,
            geometryTier: resolvedTier,
            geometryLabelAr: String(
              props.geometryLabelAr ?? 'خط قمة / حافة انزلاق مستورد (LineString)'
            ),
          };
        }
      }
    } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
      const rings = geom.coordinates
        .map((r) => sanitizeRing(r))
        .filter((r) => r.length >= 3);
      if (rings.length > 0) {
        const outer = rings[0];
        const uniquePts =
          outer.length > 3 &&
          outer[0][0] === outer[outer.length - 1][0] &&
          outer[0][1] === outer[outer.length - 1][1]
            ? outer.slice(0, -1)
            : outer;
        lon = uniquePts.reduce((acc, pt) => acc + pt[0], 0) / uniquePts.length;
        lat = uniquePts.reduce((acc, pt) => acc + pt[1], 0) / uniquePts.length;
        parsedGeometry = {
          type: 'Polygon',
          coordinates: rings,
          geometryTier: resolvedTier,
          geometryLabelAr: String(
            props.geometryLabelAr ?? 'مضلع جسم الكثيب المستورد (Polygon)'
          ),
        };
      }
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      const polys = (geom.coordinates as unknown[])
        .map((poly) =>
          Array.isArray(poly)
            ? poly.map((r) => sanitizeRing(r)).filter((r) => r.length >= 3)
            : []
        )
        .filter((poly) => poly.length > 0);
      if (polys.length > 0) {
        const allPts = polys.flatMap((poly) => poly[0]);
        lon = allPts.reduce((acc, pt) => acc + pt[0], 0) / allPts.length;
        lat = allPts.reduce((acc, pt) => acc + pt[1], 0) / allPts.length;
        parsedGeometry = {
          type: 'MultiPolygon',
          coordinates: polys,
          geometryTier: resolvedTier,
          geometryLabelAr: String(
            props.geometryLabelAr ?? 'مجمع مضلعات كثبان مستورد (MultiPolygon)'
          ),
        };
      }
    }

    if (
      lat === undefined ||
      lon === undefined ||
      Number.isNaN(lat) ||
      Number.isNaN(lon) ||
      lat < 20 ||
      lat > 33 ||
      lon < 23 ||
      lon > 37
    ) {
      errors.push(
        `العنصر رقم ${idx + 1}: الإحداثيات (${lat ?? '?'}, ${lon ?? '?'}) خارج النطاق الجغرافي لمصر أو غير صالحة.`
      );
      return;
    }

    const baseYear = Number(props.baselineYear ?? props.year_start ?? 2015);
    const currYear = Number(props.year ?? props.year_end ?? 2024);
    const rate = Number(props.annualRateMYr ?? props.rate_m_yr ?? 6.5);
    const azimuth = Number(props.azimuthDeg ?? props.azimuth ?? 155);
    const resolutionM = Number(props.resolutionM ?? props.resolution_m ?? 10);
    const uncertaintyM = Number(props.uncertaintyM ?? props.uncertainty_m ?? 4.5);

    if (prevLat === undefined || prevLon === undefined) {
      const spanYears = Math.max(1, currYear - baseYear);
      const back = projectPoint(lat, lon, rate * spanYears, (azimuth + 180) % 360);
      prevLat = Number(back.lat.toFixed(6));
      prevLon = Number(back.lon.toFixed(6));
    }

    const utm = latLonToUTM(lat, lon);
    const nameAr = String(props.nameAr ?? props.name ?? `موقع مستورد #${idx + 1}`);
    const nameEn = String(props.nameEn ?? props.name ?? `Imported Site #${idx + 1}`);
    const infraLat = Number(props.infraLat ?? lat + 0.004);
    const infraLon = Number(props.infraLon ?? lon + 0.004);
    const geomMetrics = computeGeometryMetrics(parsedGeometry);

    const parsedEpochs: DuneEpoch[] =
      Array.isArray(props.epochs) && props.epochs.length >= 2
        ? (props.epochs as DuneEpoch[]).map((ep) => ({
            ...ep,
            sourceTier: resolvedTier,
          }))
        : [
            {
              year: baseYear,
              lat: prevLat,
              lon: prevLon,
              crestHeightM: Number(props.crestHeightBaselineM ?? props.crestHeightM ?? 14),
              morphologyProcess: 'migration',
              morphologyNoteAr:
                resolvedTier === 'literature_reference'
                  ? 'نقطة خط أساس مرجعية معايرة بالأدبيات العلمية.'
                  : 'نقطة خط أساس مستوردة عبر GeoJSON.',
              resolutionM,
              sensorSource: String(props.sensorSource ?? 'GeoJSON Verified Import'),
              uncertaintyM: Number(props.baselineUncertaintyM ?? Math.max(uncertaintyM, 12)),
              sourceTier: resolvedTier,
            },
            {
              year: currYear,
              lat: Number(lat.toFixed(6)),
              lon: Number(lon.toFixed(6)),
              crestHeightM: Number(props.crestHeightM ?? 15.2),
              morphologyProcess: 'migration',
              morphologyNoteAr: String(
                props.notes ?? 'موقع مستورد موثق من بيانات GeoJSON المستخدم.'
              ),
              resolutionM,
              sensorSource: String(props.sensorSource ?? 'GeoJSON Verified Import'),
              uncertaintyM,
              sourceTier: resolvedTier,
            },
          ];

    const siteId =
      typeof props.id === 'string' && props.id.trim().length > 0
        ? props.id.trim()
        : `imp-geojson-${idx + 1}-${Date.now()}`;

    const priority =
      normalizePriority(props.priority) ??
      (resolvedTier === 'manual_threat' ? 'critical' : undefined);

    const geeMetadata =
      resolvedTier === 'gee_extraction' && Array.isArray(props.bbox) && props.bbox.length === 4
        ? {
            bbox: props.bbox.map(Number) as [number, number, number, number],
            startYear: baseYear,
            endYear: currYear,
            sensors: String(props.sensorSource ?? 'Google Earth Engine: Sentinel-2 SR + Copernicus DEM'),
            extractedAt: String(props.extractedAt ?? new Date().toISOString()),
          }
        : undefined;

    sites.push({
      id: siteId,
      nameAr,
      nameEn,
      region: normalizeRegion(String(props.region ?? '')),
      morphology: normalizeMorphology(String(props.morphology ?? props.duneType ?? '')),
      windRegimeAr: String(props.windRegimeAr ?? 'رياح سائدة حسب سجل الاستيراد'),
      windRegimeEn: String(props.windRegimeEn ?? 'Imported Wind Regime'),
      windwardSlopeDeg: Number(props.windwardSlopeDeg ?? 12),
      slipFaceDeg: Number(props.slipFaceDeg ?? 33),
      elevationBaseM: Number(props.elevationBaseM ?? 140),
      sourceTier: resolvedTier,
      crsContext: `WGS 84 (${utm.epsg} / UTM ${utm.zone}${utm.hemisphere})`,
      geometry: parsedGeometry,
      areaM2: geomMetrics.areaM2 ?? undefined,
      crestLengthM: geomMetrics.crestLengthM ?? undefined,
      priority,
      isManualThreat: resolvedTier === 'manual_threat' || Boolean(props.isManualThreat),
      geeMetadata,
      epochs: parsedEpochs,
      nearestInfra: {
        nameAr: String(props.infraNameAr ?? 'معلم بنية تحتية مرجعي (مستورد)'),
        nameEn: String(props.infraNameEn ?? 'Imported Reference Asset'),
        type: normalizeInfraType(String(props.infraType ?? 'highway')),
        lat: infraLat,
        lon: infraLon,
      },
      scientificNotesAr: String(
        props.notes ?? 'سجل مدمج من ملف GeoJSON محلي مع التحقق من النطاق الجغرافي لمصر.'
      ),
    });
  });

  return { sites, errors };
}

export function parseCSVToDuneSites(rawCsv: string): {
  sites: DuneSite[];
  errors: string[];
} {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      sites: [],
      errors: ['يجب أن يحتوي ملف CSV على صف عناوين (Header) وصف بيانات واحد على الأقل.'],
    };
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const latIdx = headers.findIndex((h) => h === 'lat' || h === 'latitude');
  const lonIdx = headers.findIndex((h) => h === 'lon' || h === 'lng' || h === 'longitude');

  if (latIdx === -1 || lonIdx === -1) {
    return {
      sites: [],
      errors: ['يجب أن يتضمن CSV عمودي الإحداثيات lat و lon على الأقل.'],
    };
  }

  const getCol = (cols: string[], names: string[], fallback = ''): string => {
    for (const n of names) {
      const idx = headers.indexOf(n);
      if (idx !== -1 && cols[idx] !== undefined && cols[idx] !== '') {
        return cols[idx].trim();
      }
    }
    return fallback;
  };

  const sites: DuneSite[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const lat = Number(cols[latIdx]);
    const lon = Number(cols[lonIdx]);

    if (Number.isNaN(lat) || Number.isNaN(lon) || lat < 20 || lat > 33 || lon < 23 || lon > 37) {
      errors.push(`الصف ${i + 1}: إحداثيات غير صالحة أو خارج حدود مصر (${cols[latIdx]}, ${cols[lonIdx]}).`);
      continue;
    }

    const baseYear = Number(getCol(cols, ['baseline_year', 'year_start'], '2015'));
    const currYear = Number(getCol(cols, ['year', 'year_end'], '2024'));
    const rate = Number(getCol(cols, ['rate_m_yr', 'annual_rate'], '7.2'));
    const azimuth = Number(getCol(cols, ['azimuth', 'azimuth_deg'], '152'));
    const resolutionM = Number(getCol(cols, ['resolution_m', 'resolution'], '10'));
    const uncertaintyM = Number(getCol(cols, ['uncertainty_m', 'uncertainty'], '5'));

    const prevLatRaw = getCol(cols, ['baseline_lat', 'lat_start']);
    const prevLonRaw = getCol(cols, ['baseline_lon', 'lon_start']);
    let prevLat = Number(prevLatRaw);
    let prevLon = Number(prevLonRaw);

    if (!prevLatRaw || !prevLonRaw || Number.isNaN(prevLat) || Number.isNaN(prevLon)) {
      const span = Math.max(1, currYear - baseYear);
      const back = projectPoint(lat, lon, rate * span, (azimuth + 180) % 360);
      prevLat = Number(back.lat.toFixed(6));
      prevLon = Number(back.lon.toFixed(6));
    }

    const utm = latLonToUTM(lat, lon);
    const nameAr = getCol(cols, ['name_ar', 'name'], `موقع CSV #${i}`);
    const nameEn = getCol(cols, ['name_en', 'name'], `CSV Site #${i}`);
    const resolvedTier = normalizeImportedTier(getCol(cols, ['source_tier', 'tier'], ''));
    const csvId = getCol(cols, ['id'], `imp-csv-${i}-${Date.now()}`);

    sites.push({
      id: csvId,
      nameAr,
      nameEn,
      region: normalizeRegion(getCol(cols, ['region'], 'kharga_dakhla')),
      morphology: normalizeMorphology(getCol(cols, ['morphology', 'dune_type', 'type'], 'barchan')),
      windRegimeAr: getCol(cols, ['wind_regime_ar'], 'سجل CSV مستورد'),
      windRegimeEn: getCol(cols, ['wind_regime_en'], 'CSV Imported Record'),
      windwardSlopeDeg: Number(getCol(cols, ['windward_deg'], '12')),
      slipFaceDeg: Number(getCol(cols, ['slip_face_deg'], '33')),
      elevationBaseM: Number(getCol(cols, ['elevation_m'], '125')),
      sourceTier: resolvedTier,
      crsContext: `WGS 84 (${utm.epsg} / UTM ${utm.zone}${utm.hemisphere})`,
      epochs: [
        {
          year: baseYear,
          lat: prevLat,
          lon: prevLon,
          crestHeightM: Number(getCol(cols, ['baseline_crest_height_m', 'crest_height_baseline_m', 'height_m'], '11')),
          morphologyProcess: 'migration',
          morphologyNoteAr:
            resolvedTier === 'literature_reference'
              ? 'خط أساس تاريخي مرجعي معاير بالأدبيات العلمية.'
              : 'خط أساس تاريخي مستورد عبر CSV.',
          resolutionM,
          sensorSource: getCol(cols, ['sensor', 'source'], 'CSV Verified Import'),
          uncertaintyM: Math.max(uncertaintyM, 12),
          sourceTier: resolvedTier,
        },
        {
          year: currYear,
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
          crestHeightM: Number(getCol(cols, ['crest_height_m', 'height_m'], '12.5')),
          morphologyProcess: 'migration',
          morphologyNoteAr: getCol(cols, ['notes'], 'قراءة حديثة مستوردة من ملف CSV.'),
          resolutionM,
          sensorSource: getCol(cols, ['sensor', 'source'], 'CSV Verified Import'),
          uncertaintyM,
          sourceTier: resolvedTier,
        },
      ],
      nearestInfra: {
        nameAr: getCol(cols, ['infra_name'], 'محور طريق/بئر مرجعي (CSV)'),
        nameEn: getCol(cols, ['infra_name_en'], 'Reference Infrastructure Asset'),
        type: normalizeInfraType(getCol(cols, ['infra_type'], 'highway')),
        lat: Number(getCol(cols, ['infra_lat'], String(lat - 0.005))),
        lon: Number(getCol(cols, ['infra_lon'], String(lon + 0.003))),
      },
      scientificNotesAr: getCol(cols, ['notes'], 'بيانات جدولية مستوردة عبر CSV ومفحوصة جغرافياً.'),
    });
  }

  return { sites, errors };
}

export function exportSitesToGeoJSON(
  sites: DuneSite[],
  baselineYear: number,
  targetYear: number
): string {
  const features = sites.flatMap((site) => {
    const analysis = computeSiteAnalysis(site, baselineYear, targetYear);
    const out: unknown[] = [
      {
        type: 'Feature',
        properties: {
          id: site.id,
          featureRole: 'dune_target_position',
          nameAr: site.nameAr,
          nameEn: site.nameEn,
          region: site.region,
          morphology: site.morphology,
          sourceTier: analysis.effectiveSourceTier,
          priority: site.priority ?? 'normal',
          isManualThreat: Boolean(site.isManualThreat),
          crsContext: site.crsContext,
          utm: analysis.utmCurrent.formatted,
          baselineYear: analysis.baselineEpoch.year,
          targetYear: analysis.targetEpoch.year,
          displacementM: analysis.interval.displacementM,
          annualRateMYr: analysis.interval.annualRateMYr,
          rateUncertaintyMYr: analysis.interval.rateUncertaintyMYr,
          azimuthDeg: analysis.interval.azimuthDeg,
          areaM2: analysis.computedAreaM2,
          crestLengthM: analysis.computedCrestLengthM,
          riskLevel: analysis.risk.level,
          distanceToInfraM: analysis.risk.distanceM,
        },
        geometry: {
          type: 'Point',
          coordinates: [analysis.targetEpoch.lon, analysis.targetEpoch.lat],
        },
      },
      {
        type: 'Feature',
        properties: {
          id: `${site.id}-vector`,
          featureRole: 'migration_vector',
          nameAr: site.nameAr,
          fromYear: analysis.baselineEpoch.year,
          toYear: analysis.targetEpoch.year,
          annualRateMYr: analysis.interval.annualRateMYr,
          azimuthDeg: analysis.interval.azimuthDeg,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [analysis.baselineEpoch.lon, analysis.baselineEpoch.lat],
            [analysis.targetEpoch.lon, analysis.targetEpoch.lat],
          ],
        },
      },
    ];

    const shiftedGeometry = resolveShiftedGeometryForEpoch(
      site,
      analysis.targetEpoch.lat,
      analysis.targetEpoch.lon
    );
    if (shiftedGeometry) {
      out.push({
        type: 'Feature',
        properties: {
          id: `${site.id}-morphology-geometry`,
          featureRole: 'dune_morphology_geometry',
          nameAr: site.nameAr,
          targetYear: analysis.targetEpoch.year,
          geometryTier: shiftedGeometry.geometryTier,
          geometryLabelAr: shiftedGeometry.geometryLabelAr,
          priority: site.priority ?? 'normal',
          areaM2: analysis.computedAreaM2,
          crestLengthM: analysis.computedCrestLengthM,
        },
        geometry: {
          type: shiftedGeometry.type,
          coordinates: shiftedGeometry.coordinates,
        },
      });
    }

    return out;
  });

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: 'Egypt_Sand_Dune_Migration_Observatory',
      crs: {
        type: 'name',
        properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' },
      },
      features,
    },
    null,
    2
  );
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportFilteredReportToCSV(
  sites: DuneSite[],
  baselineYear: number,
  targetYear: number
): string {
  const headers = [
    'id',
    'name_ar',
    'name_en',
    'region',
    'morphology',
    'source_tier',
    'priority',
    'baseline_year',
    'target_year',
    'target_lat',
    'target_lon',
    'utm',
    'displacement_m',
    'annual_rate_m_yr',
    'rate_uncertainty_m_yr',
    'azimuth_deg',
    'area_m2',
    'crest_or_perimeter_m',
    'nearest_infra_ar',
    'infra_type',
    'distance_to_infra_m',
    'distance_uncertainty_m',
    'bearing_to_infra_deg',
    'time_to_impact_yr',
    'time_to_impact_uncertainty_yr',
    'risk_level',
  ];

  const rows = sites.map((site) => {
    const a = computeSiteAnalysis(site, baselineYear, targetYear);
    return [
      site.id,
      site.nameAr,
      site.nameEn,
      site.region,
      site.morphology,
      a.effectiveSourceTier,
      site.priority ?? 'normal',
      a.baselineEpoch.year,
      a.targetEpoch.year,
      a.targetEpoch.lat,
      a.targetEpoch.lon,
      a.utmCurrent.formatted,
      a.interval.displacementM,
      a.interval.annualRateMYr,
      a.interval.rateUncertaintyMYr,
      a.interval.azimuthDeg,
      a.computedAreaM2 ?? '',
      a.computedCrestLengthM ?? '',
      site.nearestInfra.nameAr,
      site.nearestInfra.type,
      a.risk.distanceM,
      a.risk.distanceUncertaintyM,
      a.risk.bearingToInfraDeg,
      a.risk.estimatedYearsToImpact ?? '',
      a.risk.timeToImpactUncertaintyYr ?? '',
      a.risk.level,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

export function appendEpochReadingToSite(
  site: DuneSite,
  reading: {
    year: number;
    lat: number;
    lon: number;
    crestHeightM: number;
    uncertaintyM: number;
    resolutionM?: number;
    sensorSource: string;
    morphologyNoteAr: string;
  }
): DuneSite {
  const sortedPrev = [...site.epochs].sort((a, b) => a.year - b.year);
  const latestPrev = sortedPrev[sortedPrev.length - 1];
  const nextEpoch: DuneEpoch = {
    year: reading.year,
    lat: Number(reading.lat.toFixed(6)),
    lon: Number(reading.lon.toFixed(6)),
    crestHeightM: Number(reading.crestHeightM.toFixed(1)),
    hornWidthM: latestPrev?.hornWidthM,
    lengthM: latestPrev?.lengthM,
    morphologyProcess: 'migration',
    morphologyNoteAr: reading.morphologyNoteAr,
    resolutionM: reading.resolutionM ?? latestPrev?.resolutionM ?? 10,
    sensorSource: reading.sensorSource,
    uncertaintyM: Number(reading.uncertaintyM.toFixed(1)),
    sourceTier: site.sourceTier,
  };

  const withoutSameYear = sortedPrev.filter((ep) => ep.year !== reading.year);
  const updatedEpochs = [...withoutSameYear, nextEpoch].sort((a, b) => a.year - b.year);

  const updatedGeometry =
    site.geometry && latestPrev
      ? shiftDuneGeometry(
          site.geometry,
          nextEpoch.lat - latestPrev.lat,
          nextEpoch.lon - latestPrev.lon
        )
      : site.geometry;

  return {
    ...site,
    epochs: updatedEpochs,
    geometry: updatedGeometry,
  };
}

/**
 * Validates persisted DuneSite items loaded from browser storage so stale or
 * corrupted entries on any client device cannot crash React rendering.
 */
export function sanitizeMonitoredSites(raw: unknown): DuneSite[] {
  if (!Array.isArray(raw)) return [];
  const valid: DuneSite[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<DuneSite>;
    if (typeof candidate.id !== 'string' || !candidate.id.trim()) continue;
    if (typeof candidate.nameAr !== 'string') continue;
    if (!Array.isArray(candidate.epochs) || candidate.epochs.length === 0) continue;

    const cleanEpochs = candidate.epochs.filter(
      (ep) =>
        ep &&
        typeof ep === 'object' &&
        Number.isFinite(Number(ep.year)) &&
        Number.isFinite(Number(ep.lat)) &&
        Number.isFinite(Number(ep.lon)) &&
        Number.isFinite(Number(ep.crestHeightM))
    );
    if (cleanEpochs.length === 0) continue;

    const fallbackEpoch = cleanEpochs[cleanEpochs.length - 1];
    const infra =
      candidate.nearestInfra &&
      typeof candidate.nearestInfra === 'object' &&
      Number.isFinite(Number(candidate.nearestInfra.lat)) &&
      Number.isFinite(Number(candidate.nearestInfra.lon))
        ? candidate.nearestInfra
        : {
            nameAr: 'معلم مرجعي',
            nameEn: 'Reference Asset',
            type: 'highway' as const,
            lat: fallbackEpoch.lat,
            lon: fallbackEpoch.lon,
          };

    valid.push({
      ...(candidate as DuneSite),
      epochs: cleanEpochs,
      nearestInfra: infra,
    });
  }
  return valid;
}

function escapeXml(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatClosedKmlRingCoordinates(ring: [number, number][]): string {
  const clean = ring.filter(
    (pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
  );
  if (clean.length === 0) return '';
  const first = clean[0];
  const last = clean[clean.length - 1];
  const closed =
    first[0] === last[0] && first[1] === last[1] ? clean : [...clean, first];
  return closed.map(([lon, lat]) => `${lon},${lat},0`).join(' ');
}

function buildKmlPolygonXml(rings: [number, number][][]): string {
  if (rings.length === 0) return '';
  const outerCoords = formatClosedKmlRingCoordinates(rings[0]);
  if (!outerCoords) return '';
  const innerBlocks = rings
    .slice(1)
    .map((ring) => {
      const coords = formatClosedKmlRingCoordinates(ring);
      return coords
        ? `<innerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></innerBoundaryIs>`
        : '';
    })
    .filter(Boolean)
    .join('');

  return `<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${outerCoords}</coordinates></LinearRing></outerBoundaryIs>${innerBlocks}</Polygon>`;
}

const REGION_AR_LABELS: Record<RegionId, string> = {
  great_sand_sea: 'بحر الرمال الأعظم',
  farafra: 'بحر رمال الفرافرة',
  kharga_dakhla: 'ممرات الواحات الخارجة والداخلة',
  siwa: 'أطراف سيوة',
  north_sinai: 'أحزمة كثبان شمال سيناء',
  east_oweinat: 'شرق العوينات وتوشكى',
  west_nile_natrun: 'غرب النيل ووادي النطرون',
};

const SOURCE_TIER_AR_LABELS: Record<DataSourceTier, string> = {
  verified_import: 'بيانات مستوردة موثقة (Verified Import)',
  gee_extraction: 'استخراج فضائي آلي (GEE Satellite Extraction)',
  manual_threat: 'رسم يدوي حرج (Manual Threat Drawing)',
  literature_reference: 'مرجع معاير بالأدبيات (Literature-Calibrated Reference)',
  curated_seed: 'بيانات مرجعية تأسيسية (Curated Seed)',
  modeled_projection: 'تقدير تحليلي منمذج (Modeled Projection)',
};

export function exportSitesToKML(
  sites: DuneSite[],
  baselineYear: number,
  targetYear: number,
  documentName = 'مرصد الكثبان الرملية وحركتها في مصر — Egypt Sand Dune Observatory'
): string {
  const placemarks = sites
    .map((site) => {
      const a = computeSiteAnalysis(site, baselineYear, targetYear);
      const regionLabel = REGION_AR_LABELS[site.region] ?? site.region;
      const sourceLabel = SOURCE_TIER_AR_LABELS[a.effectiveSourceTier] ?? a.effectiveSourceTier;
      const priorityLabel =
        site.priority === 'critical'
          ? 'حرج — أولوية قصوى (Critical)'
          : site.priority === 'high'
            ? 'مرتفع (High)'
            : 'اعتيادي (Normal)';
      const areaText =
        a.computedAreaM2 !== null
          ? `${a.computedAreaM2.toLocaleString('en-US')} m² (${(a.computedAreaM2 / 10000).toFixed(2)} ha)`
          : 'غير متاح';
      const perimeterLabel =
        site.geometry?.type === 'LineString' ? 'طول خط القمة' : 'المحيط';
      const perimeterText =
        a.computedCrestLengthM !== null
          ? `${a.computedCrestLengthM.toLocaleString('en-US')} m`
          : 'غير متاح';

      const styleId =
        site.priority === 'critical' || site.sourceTier === 'manual_threat'
          ? 'style-critical-threat'
          : a.effectiveSourceTier === 'gee_extraction'
            ? 'style-gee-extraction'
            : a.effectiveSourceTier === 'verified_import'
              ? 'style-verified-import'
              : a.effectiveSourceTier === 'literature_reference'
                ? 'style-literature-ref'
                : 'style-curated-seed';

      const shiftedGeometry = resolveShiftedGeometryForEpoch(
        site,
        a.targetEpoch.lat,
        a.targetEpoch.lon
      );
      let geometryXml = `<Point><coordinates>${a.targetEpoch.lon},${a.targetEpoch.lat},0</coordinates></Point>`;
      if (shiftedGeometry?.type === 'Polygon') {
        const polyXml = buildKmlPolygonXml(shiftedGeometry.coordinates);
        if (polyXml) geometryXml = polyXml;
      } else if (shiftedGeometry?.type === 'MultiPolygon') {
        const polys = shiftedGeometry.coordinates
          .map((poly) => buildKmlPolygonXml(poly))
          .filter(Boolean)
          .join('');
        if (polys) geometryXml = `<MultiGeometry>${polys}</MultiGeometry>`;
      } else if (shiftedGeometry?.type === 'LineString') {
        const lineCoords = shiftedGeometry.coordinates
          .filter(
            (pt) =>
              Array.isArray(pt) &&
              pt.length >= 2 &&
              Number.isFinite(pt[0]) &&
              Number.isFinite(pt[1])
          )
          .map(([lon, lat]) => `${lon},${lat},0`)
          .join(' ');
        if (lineCoords) {
          geometryXml = `<LineString><tessellate>1</tessellate><coordinates>${lineCoords}</coordinates></LineString>`;
        }
      }

      const descriptionLines = [
        `الاسم: ${site.nameAr} (${site.nameEn})`,
        `الإقليم الرملي: ${regionLabel}`,
        `المصدر: ${sourceLabel}`,
        `الأولوية ومستوى الخطر: ${priorityLabel} · ${a.risk.labelAr}`,
        `المساحة: ${areaText}`,
        `${perimeterLabel}: ${perimeterText}`,
        `معدل الزحف (${a.baselineEpoch.year}–${a.targetEpoch.year}): ${a.interval.annualRateMYr.toFixed(2)} ± ${a.interval.rateUncertaintyMYr.toFixed(2)} m/yr (السمت ${a.interval.azimuthDeg.toFixed(1)}°)`,
        `إسقاط UTM: ${a.utmCurrent.formatted}`,
        `المعلم القريب: ${site.nearestInfra.nameAr} (${a.risk.distanceM} ± ${a.risk.distanceUncertaintyM} m)`,
      ].join('\n');

      const extendedDataItems = [
        { name: 'id', value: site.id },
        { name: 'name_ar', value: site.nameAr },
        { name: 'name_en', value: site.nameEn },
        { name: 'region', value: site.region },
        { name: 'region_ar', value: regionLabel },
        { name: 'morphology', value: site.morphology },
        { name: 'source_tier', value: a.effectiveSourceTier },
        { name: 'priority', value: site.priority ?? 'normal' },
        { name: 'area_m2', value: a.computedAreaM2 ?? '' },
        { name: 'perimeter_or_crest_m', value: a.computedCrestLengthM ?? '' },
        { name: 'annual_rate_m_yr', value: a.interval.annualRateMYr },
        { name: 'azimuth_deg', value: a.interval.azimuthDeg },
        { name: 'displacement_m', value: a.interval.displacementM },
        { name: 'risk_level', value: a.risk.level },
        { name: 'nearest_infra_ar', value: site.nearestInfra.nameAr },
        { name: 'distance_to_infra_m', value: a.risk.distanceM },
        { name: 'utm', value: a.utmCurrent.formatted },
      ]
        .map(
          (d) =>
            `<Data name="${escapeXml(d.name)}"><value>${escapeXml(d.value)}</value></Data>`
        )
        .join('');

      return `    <Placemark>
      <name>${escapeXml(site.nameAr)}</name>
      <description>${escapeXml(descriptionLines)}</description>
      <styleUrl>#${styleId}</styleUrl>
      <ExtendedData>${extendedDataItems}</ExtendedData>
      ${geometryXml}
    </Placemark>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(documentName)}</name>
    <description>${escapeXml(`الفترة الزمنية: ${baselineYear}–${targetYear} · عدد المعالم: ${sites.length} · نظام الإحداثيات WGS84`)}</description>
    <Style id="style-critical-threat">
      <LineStyle><color>ff8571fb</color><width>2.6</width></LineStyle>
      <PolyStyle><color>558571fb</color></PolyStyle>
    </Style>
    <Style id="style-gee-extraction">
      <LineStyle><color>fff8bd38</color><width>2.2</width></LineStyle>
      <PolyStyle><color>44f8bd38</color></PolyStyle>
    </Style>
    <Style id="style-verified-import">
      <LineStyle><color>ff99d334</color><width>2.2</width></LineStyle>
      <PolyStyle><color>4499d334</color></PolyStyle>
    </Style>
    <Style id="style-literature-ref">
      <LineStyle><color>fffa8ba7</color><width>2.2</width></LineStyle>
      <PolyStyle><color>44fa8ba7</color></PolyStyle>
    </Style>
    <Style id="style-curated-seed">
      <LineStyle><color>ff0b9ef5</color><width>2.0</width></LineStyle>
      <PolyStyle><color>440b9ef5</color></PolyStyle>
    </Style>
${placemarks}
  </Document>
</kml>
`;
}

export interface StoragePersistResult {
  ok: boolean;
  isQuotaExceeded: boolean;
  warningMessageAr: string | null;
}

/**
 * Persists monitored DuneSite records to browser localStorage and reports quota/write failures
 * cleanly so the UI can warn the user to export GeoJSON/KML or prune older GEE extractions.
 */
export function persistMonitoredSitesToStorage(
  storageKey: string,
  sites: DuneSite[],
  storage?: Pick<Storage, 'setItem'> | null
): StoragePersistResult {
  const targetStorage =
    storage ??
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (!targetStorage) {
    return { ok: true, isQuotaExceeded: false, warningMessageAr: null };
  }
  try {
    targetStorage.setItem(storageKey, JSON.stringify(sites));
    return { ok: true, isQuotaExceeded: false, warningMessageAr: null };
  } catch (err: unknown) {
    const errName = err instanceof Error ? err.name : '';
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? Number((err as { code?: unknown }).code)
        : NaN;
    const isQuotaExceeded =
      errName === 'QuotaExceededError' ||
      errName === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      errCode === 22 ||
      errCode === 1014;
    return {
      ok: false,
      isQuotaExceeded,
      warningMessageAr: isQuotaExceeded
        ? 'امتلأت سعة التخزين المحلية في المتصفح (localStorage) وقد لا تُحفظ المستخرجات الجديدة بعد تحديث الصفحة. يُرجى تصدير بياناتك بصيغة GeoJSON أو KML أو حذف مستخرجات GEE القديمة.'
        : 'تعذر حفظ مواقع المراقبة في التخزين المحلي للمتصفح؛ يُنصح بتصدير نسخة احتياطية بصيغة GeoJSON أو KML أو حذف المستخرجات القديمة.',
    };
  }
}
