export type RegionId =
  | 'great_sand_sea'
  | 'farafra'
  | 'kharga_dakhla'
  | 'siwa'
  | 'north_sinai'
  | 'east_oweinat'
  | 'west_nile_natrun';

export type DuneMorphology =
  | 'barchan'
  | 'linear'
  | 'star'
  | 'transverse'
  | 'sand_sheet';

export type DataSourceTier =
  | 'verified_import'
  | 'gee_extraction'
  | 'manual_threat'
  | 'literature_reference'
  | 'curated_seed'
  | 'modeled_projection';

export type MonitoringPriority = 'critical' | 'high' | 'normal';

export type MorphologyProcess =
  | 'elongation'
  | 'horn_shift'
  | 'coalescence'
  | 'deflation'
  | 'accretion'
  | 'migration';

export type RiskLevel = 'critical' | 'high' | 'moderate' | 'low';

export type DuneGeometry =
  | {
      type: 'Polygon';
      coordinates: [number, number][][]; // [lon, lat] rings
      geometryTier: DataSourceTier;
      geometryLabelAr: string;
    }
  | {
      type: 'MultiPolygon';
      coordinates: [number, number][][][];
      geometryTier: DataSourceTier;
      geometryLabelAr: string;
    }
  | {
      type: 'LineString';
      coordinates: [number, number][]; // [lon, lat] vertices
      geometryTier: DataSourceTier;
      geometryLabelAr: string;
    };

export interface DuneEpoch {
  year: number;
  lat: number;
  lon: number;
  crestHeightM: number;
  hornWidthM?: number;
  lengthM?: number;
  morphologyProcess: MorphologyProcess;
  morphologyNoteAr: string;
  resolutionM: number;
  sensorSource: string;
  uncertaintyM: number;
  sourceTier: DataSourceTier;
}

export interface InfrastructureAsset {
  nameAr: string;
  nameEn: string;
  type: 'highway' | 'oasis_wells' | 'agriculture' | 'railway';
  lat: number;
  lon: number;
}

export interface DuneSite {
  id: string;
  nameAr: string;
  nameEn: string;
  region: RegionId;
  morphology: DuneMorphology;
  windRegimeAr: string;
  windRegimeEn: string;
  windwardSlopeDeg: number;
  slipFaceDeg: number;
  elevationBaseM: number;
  sourceTier: DataSourceTier;
  crsContext: string;
  epochs: DuneEpoch[];
  nearestInfra: InfrastructureAsset;
  scientificNotesAr: string;
  geometry?: DuneGeometry;
  areaM2?: number;
  crestLengthM?: number;
  priority?: MonitoringPriority;
  isManualThreat?: boolean;
  geeMetadata?: {
    bbox: [number, number, number, number];
    startYear: number;
    endYear: number;
    sensors: string;
    extractedAt: string;
  };
}

export interface UTMCoordinates {
  zone: number;
  hemisphere: 'N' | 'S';
  epsg: string;
  easting: number;
  northing: number;
  formatted: string;
}

export interface IntervalMigrationMetrics {
  fromYear: number;
  toYear: number;
  years: number;
  displacementM: number;
  annualRateMYr: number;
  azimuthDeg: number;
  directionLabelAr: string;
  rateUncertaintyMYr: number;
  positionalUncertaintyM: number;
}

export interface InfrastructureRiskAssessment {
  level: RiskLevel;
  labelAr: string;
  labelEn: string;
  distanceM: number;
  distanceUncertaintyM: number;
  bearingToInfraDeg: number;
  directionToInfraAr: string;
  relativeAngleDeg: number;
  alignedWithDrift: boolean;
  alignmentCos: number;
  closingRateMYr: number;
  closingRateUncertaintyMYr: number;
  estimatedYearsToImpact: number | null;
  timeToImpactUncertaintyYr: number | null;
}

export interface SiteComputedAnalysis {
  baselineEpoch: DuneEpoch;
  targetEpoch: DuneEpoch;
  isModeledProjection: boolean;
  effectiveSourceTier: DataSourceTier;
  interval: IntervalMigrationMetrics;
  cumulativeFromEarliest: IntervalMigrationMetrics;
  directionalShiftDeg: number | null;
  utmCurrent: UTMCoordinates;
  utmBaseline: UTMCoordinates;
  risk: InfrastructureRiskAssessment;
  computedAreaM2: number | null;
  computedCrestLengthM: number | null;
}
