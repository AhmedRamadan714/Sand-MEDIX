export type WindProviderId = 'open-meteo' | 'openweather' | 'unavailable';

export interface WindReadingPoint {
  timestampIso: string;
  labelAr: string;
  speedMs: number;
  gustsMs: number | null;
  /** Meteorological wind direction: angle (0..360 deg) the wind is COMING FROM */
  fromDeg: number;
  /** Geomorphological downwind transport direction: angle (0..360 deg) the wind is BLOWING TOWARD */
  towardDeg: number;
  fromCompassAr: string;
  towardCompassAr: string;
}

export interface DailyWindSummary {
  dateIso: string;
  labelAr: string;
  maxSpeedMs: number;
  meanSpeedMs: number;
  maxGustsMs: number | null;
  /** Dominant meteorological wind direction (COMING FROM) */
  dominantFromDeg: number;
  /** Dominant downwind transport direction (BLOWING TOWARD) */
  dominantTowardDeg: number;
  dominantFromCompassAr: string;
  dominantTowardCompassAr: string;
}

export interface LocationWindForecast {
  available: boolean;
  provider: WindProviderId;
  providerLabelAr: string;
  lat: number;
  lon: number;
  elevationM?: number | null;
  timezone: string;
  fetchedAtIso: string;
  current: WindReadingPoint | null;
  hourly: WindReadingPoint[];
  daily: DailyWindSummary[];
  errorAr?: string;
}

export interface RegionalWindSnapshot {
  regionId: string;
  regionNameAr: string;
  lat: number;
  lon: number;
  forecast: LocationWindForecast;
}

export type WindDriftSupportLevel = 'strong' | 'moderate' | 'weak' | 'opposing';

export interface WindDriftSupportAssessment {
  speedMs: number;
  gustsMs: number | null;
  effectiveSpeedMs: number;
  windFromDeg: number;
  windTowardDeg: number;
  fromTextAr: string;
  towardTextAr: string;
  alignmentDeltaDeg: number;
  alignmentCos: number;
  aboveSaltationThreshold: boolean;
  driftSupportScore: number; // 0..100 supporting probability index
  supportLevel: WindDriftSupportLevel;
  supportLabelAr: string;
  detailAr: string;
}
