import type {
  DuneSite,
  RiskLevel,
  SiteComputedAnalysis,
} from '../types/dune.ts';
import type {
  LocationWindForecast,
  WindDriftSupportAssessment,
} from '../types/wind.ts';
import {
  CORRIDOR_MAX_ALIGNED_ANGLE_DEG,
  angularDifferenceDeg,
  evaluateCorridorRisk,
  geodesicDistanceAndAzimuth,
} from './geomorphology.ts';
import {
  SAND_SALTATION_THRESHOLD_MS,
  formatCompassDirectionAr,
  normalizeAzimuthDeg,
  windFromToTowardDeg,
} from './wind.ts';

export type HazardTargetType = 'highway' | 'oasis_wells' | 'agriculture' | 'railway' | 'custom';

export interface HazardTargetAsset {
  id: string;
  nameAr: string;
  nameEn: string;
  type: HazardTargetType;
  lat: number;
  lon: number;
  source: 'preset' | 'map_click' | 'site_nearest';
}

export interface CustomHazardProximityResult {
  targetNameAr: string;
  targetType: HazardTargetType;
  targetLat: number;
  targetLon: number;
  distanceM: number;
  distanceUncertaintyM: number;
  bearingToTargetDeg: number;
  directionToTargetAr: string;
  relativeAngleDeg: number;
  alignedWithDrift: boolean;
  alignmentCos: number;
  closingRateMYr: number;
  closingRateUncertaintyMYr: number;
  etaYearsTotal: number | null;
  etaWholeYears: number | null;
  etaWholeMonths: number | null;
  etaTextAr: string;
  riskLevel: RiskLevel;
  riskLabelAr: string;
  windContextAr: string;
}

export interface HazardModeState {
  hazardToolActive: boolean;
  hazardTarget: HazardTargetAsset | null;
}

export type HazardModeAction =
  | { type: 'toggle_tool' }
  | { type: 'start_pick' }
  | { type: 'pick_target'; target: HazardTargetAsset }
  | { type: 'select_preset'; target: HazardTargetAsset | null }
  | { type: 'cancel_picking_only' }
  | { type: 'cancel_or_clear' }
  | { type: 'quick_reset' };

/**
 * Pure state machine for interactive Hazard & Infrastructure Proximity mode.
 * Guarantees that toggling off an active tool or target, cancelling selection,
 * or resetting the map always clears active listeners and returns cleanly to the map,
 * while explicit repicking uses 'start_pick'.
 */
export function transitionHazardModeState(
  state: HazardModeState,
  action: HazardModeAction
): HazardModeState {
  switch (action.type) {
    case 'toggle_tool':
      if (state.hazardToolActive || state.hazardTarget !== null) {
        return { hazardToolActive: false, hazardTarget: null };
      }
      return { hazardToolActive: true, hazardTarget: null };
    case 'start_pick':
      return { hazardToolActive: true, hazardTarget: state.hazardTarget };
    case 'pick_target':
      return { hazardToolActive: false, hazardTarget: action.target };
    case 'select_preset':
      return { hazardToolActive: false, hazardTarget: action.target };
    case 'cancel_picking_only':
      return { hazardToolActive: false, hazardTarget: state.hazardTarget };
    case 'cancel_or_clear':
    case 'quick_reset':
      return { hazardToolActive: false, hazardTarget: null };
    default:
      return state;
  }
}

export function formatYearsAndMonthsAr(totalYears: number): {
  years: number;
  months: number;
  labelAr: string;
} {
  if (!Number.isFinite(totalYears) || totalYears < 0) {
    return { years: 0, months: 0, labelAr: 'غير محدد' };
  }
  let years = Math.floor(totalYears);
  let months = Math.round((totalYears - years) * 12);
  if (months >= 12) {
    years += 1;
    months = 0;
  }

  if (years === 0 && months === 0) {
    return { years: 0, months: 0, labelAr: 'أقل من شهر واحد' };
  }

  const yearsPart =
    years === 0
      ? ''
      : years === 1
        ? 'سنة واحدة'
        : years === 2
          ? 'سنتان'
          : years <= 10
            ? `${years} سنوات`
            : `${years} سنة`;

  const monthsPart =
    months === 0
      ? ''
      : months === 1
        ? 'شهر واحد'
        : months === 2
          ? 'شهران'
          : months <= 10
            ? `${months} أشهر`
            : `${months} شهراً`;

  const labelAr =
    yearsPart && monthsPart
      ? `${yearsPart} و${monthsPart}`
      : yearsPart || monthsPart;

  return { years, months, labelAr };
}

/**
 * Assesses hazard exposure between a dune's measured GEE/observed drift vector
 * and any user-picked map point or infrastructure preset.
 *
 * Strictly preserves the measured dune drift speed/azimuth and integrates live wind
 * strictly as contextual supporting commentary.
 */
export function assessCustomHazardProximity(params: {
  duneLat: number;
  duneLon: number;
  duneRateMYr: number;
  duneAzimuthDeg: number;
  duneUncertaintyM: number;
  duneRateUncertaintyMYr?: number;
  targetLat: number;
  targetLon: number;
  targetNameAr: string;
  targetType: HazardTargetType;
  windSupport?: WindDriftSupportAssessment | null;
}): CustomHazardProximityResult {
  const {
    duneLat,
    duneLon,
    duneRateMYr,
    duneAzimuthDeg,
    duneUncertaintyM,
    duneRateUncertaintyMYr = Math.max(0.2, Number((duneUncertaintyM * 0.08).toFixed(2))),
    targetLat,
    targetLon,
    targetNameAr,
    targetType,
    windSupport = null,
  } = params;

  const evaluated = evaluateCorridorRisk({
    duneLat,
    duneLon,
    duneRateMYr,
    duneAzimuthDeg,
    duneUncertaintyM,
    rateUncertaintyMYr: duneRateUncertaintyMYr,
    targetLat,
    targetLon,
  });

  const etaYearsTotal = evaluated.estimatedYearsToImpact;
  let etaWholeYears: number | null = null;
  let etaWholeMonths: number | null = null;
  let etaTextAr = `الهدف خارج ممر الزحف المباشر (زاوية الانحراف > ${CORRIDOR_MAX_ALIGNED_ANGLE_DEG}°)`;

  if (etaYearsTotal !== null) {
    const formatted = formatYearsAndMonthsAr(etaYearsTotal);
    etaWholeYears = formatted.years;
    etaWholeMonths = formatted.months;
    etaTextAr = `${formatted.labelAr} (${etaYearsTotal.toFixed(1)} سنة)`;
  } else if (evaluated.alignedWithDrift && evaluated.distanceM > 0) {
    etaTextAr = 'معدل التقارب المقاس دون عتبة الزحف الفعلي (≤ 0.25 م/سنة)';
  }

  let windContextAr =
    'لم تتوفر قراءة رياح حية حالية للمقارنة؛ التقدير يعتمد على معدل الزحف المقاس من GEE/الرصد فقط.';
  if (windSupport) {
    if (windSupport.supportLevel === 'strong') {
      windContextAr = `السياق الريحي الحالي: دعم قوي (${windSupport.driftSupportScore}%، سرعة فعّالة ${windSupport.effectiveSpeedMs.toFixed(1)} m/s فوق عتبة النقل) يطابق ممر الزحف دون تعديل قيمة GEE المقاسة.`;
    } else if (windSupport.supportLevel === 'moderate') {
      windContextAr = `السياق الريحي الحالي: دعم متوسط (${windSupport.driftSupportScore}%، انحراف ${windSupport.alignmentDeltaDeg}°) قد ينشّط النقل السطحي مرحلياً دون تغيير معدل GEE السنوي.`;
    } else if (windSupport.supportLevel === 'weak') {
      windContextAr = `السياق الريحي الحالي: الرياح الآن (${windSupport.effectiveSpeedMs.toFixed(1)} m/s) دون عتبة القفز الرملي (${SAND_SALTATION_THRESHOLD_MS} m/s)؛ الحساب الزمني يستند حصراً إلى متوسط الزحف المقاس.`;
    } else {
      windContextAr = `السياق الريحي الحالي: اتجاه الرياح الآن ينحرف بزاوية ${windSupport.alignmentDeltaDeg}° عن مسار الزحف طويل الأمد المقاس.`;
    }
  }

  return {
    targetNameAr,
    targetType,
    targetLat: Number(targetLat.toFixed(6)),
    targetLon: Number(targetLon.toFixed(6)),
    distanceM: evaluated.distanceM,
    distanceUncertaintyM: evaluated.distanceUncertaintyM,
    bearingToTargetDeg: evaluated.bearingToTargetDeg,
    directionToTargetAr: evaluated.directionToTargetAr,
    relativeAngleDeg: evaluated.relativeAngleDeg,
    alignedWithDrift: evaluated.alignedWithDrift,
    alignmentCos: evaluated.alignmentCos,
    closingRateMYr: evaluated.closingRateMYr,
    closingRateUncertaintyMYr: evaluated.closingRateUncertaintyMYr,
    etaYearsTotal,
    etaWholeYears,
    etaWholeMonths,
    etaTextAr,
    riskLevel: evaluated.level,
    riskLabelAr: evaluated.labelAr,
    windContextAr,
  };
}

/**
 * Finds the nearest oasis & highway preset points to a selected dune.
 */
export function findNearbyTargetPresets(
  duneLat: number,
  duneLon: number,
  oases: Array<{ nameAr: string; nameEn: string; lat: number; lon: number }>,
  highways: Array<{ nameAr: string; coords: [number, number][] }>,
  limit = 5
): HazardTargetAsset[] {
  const candidates: Array<HazardTargetAsset & { distM: number }> = [];

  oases.forEach((oasis, idx) => {
    const { distanceM } = geodesicDistanceAndAzimuth(duneLat, duneLon, oasis.lat, oasis.lon);
    candidates.push({
      id: `oasis-${idx}`,
      nameAr: oasis.nameAr,
      nameEn: oasis.nameEn,
      type: 'oasis_wells',
      lat: oasis.lat,
      lon: oasis.lon,
      source: 'preset',
      distM: distanceM,
    });
  });

  highways.forEach((road, rIdx) => {
    if (road.coords.length === 0) return;
    let bestPt = road.coords[0];
    let bestDist = Infinity;
    for (let i = 0; i < road.coords.length; i += 1) {
      const [lon, lat] = road.coords[i];
      const { distanceM } = geodesicDistanceAndAzimuth(duneLat, duneLon, lat, lon);
      if (distanceM < bestDist) {
        bestDist = distanceM;
        bestPt = road.coords[i];
      }
      if (i + 1 < road.coords.length) {
        const [lon2, lat2] = road.coords[i + 1];
        const midLon = (lon + lon2) / 2;
        const midLat = (lat + lat2) / 2;
        const { distanceM: midDist } = geodesicDistanceAndAzimuth(
          duneLat,
          duneLon,
          midLat,
          midLon
        );
        if (midDist < bestDist) {
          bestDist = midDist;
          bestPt = [midLon, midLat];
        }
      }
    }
    candidates.push({
      id: `road-${rIdx}`,
      nameAr: road.nameAr,
      nameEn: road.nameAr,
      type: 'highway',
      lat: Number(bestPt[1].toFixed(5)),
      lon: Number(bestPt[0].toFixed(5)),
      source: 'preset',
      distM: bestDist,
    });
  });

  return candidates
    .sort((a, b) => a.distM - b.distM)
    .slice(0, limit)
    .map(({ distM: _d, ...rest }) => rest);
}

export interface TemporalDuneComparison {
  baselineYear: number;
  targetYear: number;
  spanYears: number;
  displacementM: number;
  annualRateMYr: number;
  azimuthDeg: number;
  directionLabelAr: string;
  baselineHeightM: number;
  targetHeightM: number;
  heightChangePct: number | null;
  baselineAreaM2: number | null;
  targetAreaM2: number | null;
  areaChangePct: number | null;
  areaComparisonMode: 'measured_footprint' | 'morphometric_horn_width' | 'single_snapshot_or_point';
  trendStatus: 'expanding' | 'shrinking' | 'stable' | 'migrating_only';
  trendLabelAr: string;
  honestyNoteAr: string;
}

export function computeTemporalDuneComparison(
  site: DuneSite,
  analysis: SiteComputedAnalysis
): TemporalDuneComparison {
  const baseH = analysis.baselineEpoch.crestHeightM;
  const targetH = analysis.targetEpoch.crestHeightM;
  const heightChangePct =
    baseH > 0 ? Number((((targetH - baseH) / baseH) * 100).toFixed(1)) : null;

  const targetMeasuredArea = analysis.computedAreaM2 ?? site.areaM2 ?? null;
  const baseW = analysis.baselineEpoch.hornWidthM;
  const targetW = analysis.targetEpoch.hornWidthM;

  let baselineAreaM2: number | null = null;
  let targetAreaM2: number | null = targetMeasuredArea;
  let areaChangePct: number | null = null;
  let areaComparisonMode: TemporalDuneComparison['areaComparisonMode'] =
    'single_snapshot_or_point';
  let honestyNoteAr =
    'تُعرض مساحة المضلع المقاسة للحقبة الحالية مع إزاحة المركز المقاسة بين الحقبتين دون اصطناع مساحة تاريخية غير مقاسة.';

  if (
    typeof baseW === 'number' &&
    baseW > 0 &&
    typeof targetW === 'number' &&
    targetW > 0 &&
    baseW !== targetW
  ) {
    // Barchan / crescent footprint scales proportionally with horn width & crest dimensions
    areaComparisonMode = 'morphometric_horn_width';
    const ratioSq = Math.pow(targetW / baseW, 2);
    if (targetMeasuredArea !== null && targetMeasuredArea > 0) {
      baselineAreaM2 = Math.round(targetMeasuredArea / ratioSq);
      targetAreaM2 = targetMeasuredArea;
    } else {
      baselineAreaM2 = Math.round(baseW * baseW * 0.42);
      targetAreaM2 = Math.round(targetW * targetW * 0.42);
    }
    areaChangePct = Number(((ratioSq - 1) * 100).toFixed(1));
    honestyNoteAr = `تقدير تغير البصمة المورفومترية مشتق من تطور عرض القرون (${baseW}م ← ${targetW}م) المسجل في الحقبتين.`;
  } else if (targetMeasuredArea !== null && targetMeasuredArea > 0) {
    areaComparisonMode = 'measured_footprint';
    honestyNoteAr =
      site.sourceTier === 'gee_extraction'
        ? 'المساحة مقاسة مباشرة من مضلع GEE لحقبة الهدف، والإزاحة مأخوذة من مقارنة مركزي الحقبتين.'
        : 'المساحة محسوبة من الهندسة المتجهية النشطة، مع مقارنة الارتفاع والإزاحة بين الحقبتين.';
  }

  let trendStatus: TemporalDuneComparison['trendStatus'] = 'migrating_only';
  let trendLabelAr = 'زحف انتقالي مع استقرار الشكل';

  if (areaChangePct !== null) {
    if (areaChangePct >= 3) {
      trendStatus = 'expanding';
      trendLabelAr = `تمدد وتراكم (+${areaChangePct}%)`;
    } else if (areaChangePct <= -3) {
      trendStatus = 'shrinking';
      trendLabelAr = `انكماش أو تآكل (${areaChangePct}%)`;
    } else {
      trendStatus = 'stable';
      trendLabelAr = `ثبات مساحي نسبي (${areaChangePct >= 0 ? `+${areaChangePct}` : areaChangePct}%)`;
    }
  } else if (heightChangePct !== null && Math.abs(heightChangePct) >= 3) {
    if (heightChangePct > 0) {
      trendStatus = 'expanding';
      trendLabelAr = `نمو رأسي وتراكم رملي (+${heightChangePct}% ارتفاعاً)`;
    } else {
      trendStatus = 'shrinking';
      trendLabelAr = `تراجع رأسي وانجراف (${heightChangePct}% ارتفاعاً)`;
    }
  } else if (analysis.interval.displacementM < 1) {
    trendStatus = 'stable';
    trendLabelAr = 'شبه مستقر موضعياً';
  }

  return {
    baselineYear: analysis.baselineEpoch.year,
    targetYear: analysis.targetEpoch.year,
    spanYears: analysis.interval.years,
    displacementM: analysis.interval.displacementM,
    annualRateMYr: analysis.interval.annualRateMYr,
    azimuthDeg: analysis.interval.azimuthDeg,
    directionLabelAr: analysis.interval.directionLabelAr,
    baselineHeightM: baseH,
    targetHeightM: targetH,
    heightChangePct,
    baselineAreaM2,
    targetAreaM2,
    areaChangePct,
    areaComparisonMode,
    trendStatus,
    trendLabelAr,
    honestyNoteAr,
  };
}

export interface WindActivitySummary {
  available: boolean;
  thresholdMs: number;
  totalHourlyCount: number;
  activeHourlyCount: number;
  activeHourlyPct: number;
  totalDailyCount: number;
  activeDailyCount: number;
  activeDailyPct: number;
  maxSpeedMs: number;
  meanSpeedMs: number;
  dominantTowardDeg: number | null;
  dominantTowardCompassAr: string | null;
  classification: 'active' | 'intermittent' | 'calm' | 'unavailable';
  classificationLabelAr: string;
  summaryAr: string;
}

/**
 * Computes circular mean azimuth weighted by wind speed so wind vectors around 350° and 10°
 * average properly to 0° (North) rather than 180°.
 */
function weightedCircularMeanDeg(samples: Array<{ deg: number; weight: number }>): number | null {
  if (samples.length === 0) return null;
  let sinSum = 0;
  let cosSum = 0;
  for (const s of samples) {
    const rad = (normalizeAzimuthDeg(s.deg) * Math.PI) / 180;
    const w = Math.max(0.1, s.weight);
    sinSum += Math.sin(rad) * w;
    cosSum += Math.cos(rad) * w;
  }
  if (Math.hypot(sinSum, cosSum) < 1e-6) return null;
  const meanRad = Math.atan2(sinSum, cosSum);
  return Number(normalizeAzimuthDeg((meanRad * 180) / Math.PI).toFixed(1));
}

export function summarizeWindActivity(
  forecast: LocationWindForecast | null | undefined,
  duneAzimuthDeg?: number
): WindActivitySummary {
  const thresholdMs = SAND_SALTATION_THRESHOLD_MS;
  if (!forecast || !forecast.available) {
    return {
      available: false,
      thresholdMs,
      totalHourlyCount: 0,
      activeHourlyCount: 0,
      activeHourlyPct: 0,
      totalDailyCount: 0,
      activeDailyCount: 0,
      activeDailyPct: 0,
      maxSpeedMs: 0,
      meanSpeedMs: 0,
      dominantTowardDeg: null,
      dominantTowardCompassAr: null,
      classification: 'unavailable',
      classificationLabelAr: 'بيانات النشاط الريحي غير متاحة',
      summaryAr: 'تعذر حساب ملخص النشاط الريحي في غياب استجابة الأرصاد الحية.',
    };
  }

  const hourly = forecast.hourly ?? [];
  const daily = forecast.daily ?? [];

  const totalHourlyCount = hourly.length;
  const activeHourlyCount = hourly.filter((h) => h.speedMs >= thresholdMs).length;
  const activeHourlyPct =
    totalHourlyCount > 0 ? Math.round((activeHourlyCount / totalHourlyCount) * 100) : 0;

  const totalDailyCount = daily.length;
  const activeDailyCount = daily.filter((d) => d.maxSpeedMs >= thresholdMs).length;
  const activeDailyPct =
    totalDailyCount > 0 ? Math.round((activeDailyCount / totalDailyCount) * 100) : 0;

  const allSpeeds =
    hourly.length > 0
      ? hourly.map((h) => h.speedMs)
      : daily.length > 0
        ? daily.map((d) => d.maxSpeedMs)
        : forecast.current
          ? [forecast.current.speedMs]
          : [];

  const maxSpeedMs = allSpeeds.length > 0 ? Number(Math.max(...allSpeeds).toFixed(1)) : 0;
  const meanSpeedMs =
    allSpeeds.length > 0
      ? Number((allSpeeds.reduce((s, v) => s + v, 0) / allSpeeds.length).toFixed(1))
      : 0;

  const vectorSamples =
    hourly.length > 0
      ? hourly.map((h) => ({ deg: h.towardDeg, weight: h.speedMs }))
      : daily.length > 0
        ? daily.map((d) => ({ deg: d.dominantTowardDeg, weight: d.maxSpeedMs }))
        : forecast.current
          ? [{ deg: windFromToTowardDeg(forecast.current.fromDeg), weight: forecast.current.speedMs }]
          : [];

  const dominantTowardDeg = weightedCircularMeanDeg(vectorSamples);
  const dominantTowardCompassAr =
    dominantTowardDeg !== null ? formatCompassDirectionAr(dominantTowardDeg) : null;

  let classification: WindActivitySummary['classification'] = 'calm';
  let classificationLabelAr = 'فترة هدوء نسبي (دون عتبة تحريك الرمال)';

  if (activeHourlyPct >= 45 || (totalHourlyCount === 0 && activeDailyPct >= 60)) {
    classification = 'active';
    classificationLabelAr = 'نشاط ريحي نشِط لنقل الرمال (فوق العتبة)';
  } else if (activeHourlyCount > 0 || activeDailyCount > 0) {
    classification = 'intermittent';
    classificationLabelAr = 'نشاط ريحي متقطع (ساعات/أيام ذروة فوق العتبة)';
  }

  const alignSnippet =
    dominantTowardDeg !== null && typeof duneAzimuthDeg === 'number'
      ? ` — انحراف الاتجاه السائد عن محور الزحف ${Math.round(Math.abs(angularDifferenceDeg(dominantTowardDeg, duneAzimuthDeg)))}°`
      : '';

  const summaryAr =
    totalHourlyCount > 0
      ? `تجاوزت سرعة الرياح عتبة تحريك الرمال (${thresholdMs} m/s) في ${activeHourlyCount} من أصل ${totalHourlyCount} ساعة (${activeHourlyPct}%) و${activeDailyCount} من أصل ${totalDailyCount} أيام متوقعة، باتجاه سائد متجه إلى ${dominantTowardDeg !== null ? `${Math.round(dominantTowardDeg)}° (${dominantTowardCompassAr})` : 'غير محدد'}${alignSnippet}.`
      : `تجاوزت الذروة اليومية عتبة التحريك (${thresholdMs} m/s) في ${activeDailyCount} من ${totalDailyCount} أيام بمتوسط ${meanSpeedMs} m/s.`;

  return {
    available: true,
    thresholdMs,
    totalHourlyCount,
    activeHourlyCount,
    activeHourlyPct,
    totalDailyCount,
    activeDailyCount,
    activeDailyPct,
    maxSpeedMs,
    meanSpeedMs,
    dominantTowardDeg,
    dominantTowardCompassAr,
    classification,
    classificationLabelAr,
    summaryAr,
  };
}
