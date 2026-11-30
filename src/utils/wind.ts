import { angularDifferenceDeg } from './geomorphology.ts';
import type {
  DailyWindSummary,
  WindDriftSupportAssessment,
  WindDriftSupportLevel,
  WindReadingPoint,
} from '../types/wind.ts';

const COMPASS_16_AR: Array<{ code: string; nameAr: string }> = [
  { code: 'N', nameAr: 'شمال' },
  { code: 'NNE', nameAr: 'شمال شمال شرق' },
  { code: 'NE', nameAr: 'شمال شرق' },
  { code: 'ENE', nameAr: 'شرق شمال شرق' },
  { code: 'E', nameAr: 'شرق' },
  { code: 'ESE', nameAr: 'شرق جنوب شرق' },
  { code: 'SE', nameAr: 'جنوب شرق' },
  { code: 'SSE', nameAr: 'جنوب جنوب شرق' },
  { code: 'S', nameAr: 'جنوب' },
  { code: 'SSW', nameAr: 'جنوب جنوب غرب' },
  { code: 'SW', nameAr: 'جنوب غرب' },
  { code: 'WSW', nameAr: 'غرب جنوب غرب' },
  { code: 'W', nameAr: 'غرب' },
  { code: 'WNW', nameAr: 'غرب شمال غرب' },
  { code: 'NW', nameAr: 'شمال غرب' },
  { code: 'NNW', nameAr: 'شمال شمال غرب' },
];

/** Dry quartz sand saltation initiation threshold at 10m reference height (m/s). */
export const SAND_SALTATION_THRESHOLD_MS = 4.5;

export function normalizeAzimuthDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

/**
 * Converts standard meteorological wind direction (where wind is COMING FROM)
 * into the geomorphological downwind sand-transport vector (where wind is BLOWING TOWARD).
 */
export function windFromToTowardDeg(fromDeg: number): number {
  return normalizeAzimuthDeg(fromDeg + 180);
}

export function formatCompassDirectionAr(deg: number): string {
  const norm = normalizeAzimuthDeg(deg);
  const idx = Math.round(norm / 22.5) % 16;
  const sector = COMPASS_16_AR[idx];
  return `${sector.nameAr} (${sector.code})`;
}

export function buildWindReadingPoint(params: {
  timestampIso: string;
  labelAr: string;
  speedMs: number;
  gustsMs?: number | null;
  fromDeg: number;
}): WindReadingPoint {
  const fromDeg = Number(normalizeAzimuthDeg(params.fromDeg).toFixed(1));
  const towardDeg = Number(windFromToTowardDeg(fromDeg).toFixed(1));
  return {
    timestampIso: params.timestampIso,
    labelAr: params.labelAr,
    speedMs: Number(Math.max(0, params.speedMs).toFixed(2)),
    gustsMs:
      params.gustsMs !== undefined && params.gustsMs !== null && Number.isFinite(params.gustsMs)
        ? Number(Math.max(0, params.gustsMs).toFixed(2))
        : null,
    fromDeg,
    towardDeg,
    fromCompassAr: formatCompassDirectionAr(fromDeg),
    towardCompassAr: formatCompassDirectionAr(towardDeg),
  };
}

export function buildDailyWindSummary(params: {
  dateIso: string;
  labelAr: string;
  maxSpeedMs: number;
  meanSpeedMs: number;
  maxGustsMs?: number | null;
  dominantFromDeg: number;
}): DailyWindSummary {
  const dominantFromDeg = Number(normalizeAzimuthDeg(params.dominantFromDeg).toFixed(1));
  const dominantTowardDeg = Number(windFromToTowardDeg(dominantFromDeg).toFixed(1));
  return {
    dateIso: params.dateIso,
    labelAr: params.labelAr,
    maxSpeedMs: Number(Math.max(0, params.maxSpeedMs).toFixed(2)),
    meanSpeedMs: Number(Math.max(0, params.meanSpeedMs).toFixed(2)),
    maxGustsMs:
      params.maxGustsMs !== undefined &&
      params.maxGustsMs !== null &&
      Number.isFinite(params.maxGustsMs)
        ? Number(Math.max(0, params.maxGustsMs).toFixed(2))
        : null,
    dominantFromDeg,
    dominantTowardDeg,
    dominantFromCompassAr: formatCompassDirectionAr(dominantFromDeg),
    dominantTowardCompassAr: formatCompassDirectionAr(dominantTowardDeg),
  };
}

/**
 * Evaluates how strongly the selected meteorological wind observation/forecast supports
 * aeolian sand drift along the dune's measured migration azimuth.
 *
 * Explicitly compares the wind's DOWNWIND vector ("متجه إلى") against the dune's azimuth.
 */
export function computeWindDriftSupport(
  windSpeedMs: number,
  windFromDeg: number,
  duneMigrationAzimuthDeg: number,
  gustsMs: number | null = null
): WindDriftSupportAssessment {
  const normFrom = normalizeAzimuthDeg(windFromDeg);
  const windTowardDeg = windFromToTowardDeg(normFrom);
  const normDuneAz = normalizeAzimuthDeg(duneMigrationAzimuthDeg);

  const alignmentDeltaDeg = Number(
    Math.abs(angularDifferenceDeg(windTowardDeg, normDuneAz)).toFixed(1)
  );
  const alignmentCos = Number(Math.cos((alignmentDeltaDeg * Math.PI) / 180).toFixed(3));

  const safeSpeed = Math.max(0, windSpeedMs);
  const safeGusts = gustsMs !== null && Number.isFinite(gustsMs) ? Math.max(safeSpeed, gustsMs) : null;
  const effectiveSpeedMs = Number(
    (safeGusts !== null ? safeSpeed * 0.75 + safeGusts * 0.25 : safeSpeed).toFixed(2)
  );

  const aboveSaltationThreshold = effectiveSpeedMs >= SAND_SALTATION_THRESHOLD_MS;

  // Normalized aeolian energy factor above saltation threshold (0..1)
  const energyFactor = Math.min(1, Math.max(0, (effectiveSpeedMs - 3.2) / 6.8));
  const directionalFactor = Math.max(0, alignmentCos);
  const driftSupportScore = Math.round(energyFactor * directionalFactor * 100);

  let supportLevel: WindDriftSupportLevel;
  let supportLabelAr: string;
  let detailAr: string;

  if (alignmentDeltaDeg > 75) {
    supportLevel = 'opposing';
    supportLabelAr = 'تعاكس أو انحراف عالي عن المسار';
    detailAr = `اتجاه هبوب الرياح (متجه إلى ${Math.round(windTowardDeg)}°) ينحرف بمقدار ${alignmentDeltaDeg}° عن سمت زحف الكثيب (${Math.round(normDuneAz)}°).`;
  } else if (!aboveSaltationThreshold) {
    supportLevel = 'weak';
    supportLabelAr = 'دون عتبة تحريك الرمال الفعلي';
    detailAr = `السرعة الفعّالة (${effectiveSpeedMs.toFixed(1)} m/s) أقل من عتبة القفز الرملي (~${SAND_SALTATION_THRESHOLD_MS} m/s) رغم توافق الاتجاه (${alignmentDeltaDeg}°).`;
  } else if (alignmentDeltaDeg <= 35 && effectiveSpeedMs >= 6.0) {
    supportLevel = 'strong';
    supportLabelAr = 'دعم ريحي قوي لمسار الزحف';
    detailAr = `الرياح متجهة نحو ${Math.round(windTowardDeg)}° بتطابق ${alignmentDeltaDeg}° مع مسار الكثيب وسرعة فعّالة ${effectiveSpeedMs.toFixed(1)} m/s فوق عتبة النقل.`;
  } else {
    supportLevel = 'moderate';
    supportLabelAr = 'دعم ريحي متوسط / مائل للمسار';
    detailAr = `الرياح متجهة نحو ${Math.round(windTowardDeg)}° (انحراف ${alignmentDeltaDeg}°) بسرعة فعّالة ${effectiveSpeedMs.toFixed(1)} m/s، تساهم جزئياً في تحريك الحبيبات.`;
  }

  return {
    speedMs: Number(safeSpeed.toFixed(2)),
    gustsMs: safeGusts !== null ? Number(safeGusts.toFixed(2)) : null,
    effectiveSpeedMs,
    windFromDeg: Number(normFrom.toFixed(1)),
    windTowardDeg: Number(windTowardDeg.toFixed(1)),
    fromTextAr: `قادم من ${Math.round(normFrom)}° (${formatCompassDirectionAr(normFrom)})`,
    towardTextAr: `متجه إلى ${Math.round(windTowardDeg)}° (${formatCompassDirectionAr(windTowardDeg)})`,
    alignmentDeltaDeg,
    alignmentCos,
    aboveSaltationThreshold,
    driftSupportScore,
    supportLevel,
    supportLabelAr,
    detailAr,
  };
}
