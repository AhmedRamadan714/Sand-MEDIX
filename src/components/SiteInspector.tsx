import React, { useMemo, useState } from 'react';
import { MORPHOLOGY_TYPES, REGIONS } from '../data/egyptDunes';
import { DuneSite, SiteComputedAnalysis } from '../types/dune';
import { LocationWindForecast, WindReadingPoint } from '../types/wind';
import { WindTimeMode } from '../hooks/useWindTelemetry';
import { computeWindDriftSupport } from '../utils/wind';
import {
  HazardTargetAsset,
  assessCustomHazardProximity,
  computeTemporalDuneComparison,
} from '../utils/observatoryAnalytics';
import { PriorityBadge, RiskLevelLabel, SourceTierLabel } from './DataTierText';
import { WindTelemetryCard } from './WindTelemetryCard';
import { ArrowLeftRight, CalendarPlus, Crosshair, Flag, Target, X } from 'lucide-react';

interface SiteInspectorProps {
  site: DuneSite;
  analysis: SiteComputedAnalysis;
  windForecast?: LocationWindForecast | null;
  activeWindPoint?: WindReadingPoint | null;
  windLoading?: boolean;
  windTimeMode?: WindTimeMode;
  windSlotIndex?: number;
  onChangeWindTimeMode?: (mode: WindTimeMode) => void;
  onChangeWindSlotIndex?: (idx: number) => void;
  onRefreshWind?: () => void;
  onTogglePriority?: (siteId: string) => void;
  onUpdateEpochReading?: (
    siteId: string,
    reading: {
      year: number;
      lat: number;
      lon: number;
      crestHeightM: number;
      uncertaintyM: number;
      sensorSource: string;
      morphologyNoteAr: string;
    }
  ) => void;
  hazardTarget?: HazardTargetAsset | null;
  hazardToolActive?: boolean;
  nearbyTargetPresets?: HazardTargetAsset[];
  onToggleHazardTool?: () => void;
  onStartHazardPick?: () => void;
  onCancelHazardMode?: () => void;
  onSelectHazardTarget?: (target: HazardTargetAsset | null) => void;
}

export const SiteInspector: React.FC<SiteInspectorProps> = ({
  site,
  analysis,
  windForecast = null,
  activeWindPoint = null,
  windLoading = false,
  windTimeMode = 'current',
  windSlotIndex = 0,
  onChangeWindTimeMode,
  onChangeWindSlotIndex,
  onRefreshWind,
  onTogglePriority,
  onUpdateEpochReading,
  hazardTarget = null,
  hazardToolActive = false,
  nearbyTargetPresets = [],
  onToggleHazardTool,
  onStartHazardPick,
  onCancelHazardMode,
  onSelectHazardTarget,
}) => {
  const [epochFormOpen, setEpochFormOpen] = useState(false);
  const [epYear, setEpYear] = useState<number>(Math.max(analysis.targetEpoch.year + 1, 2025));
  const [epLat, setEpLat] = useState<number>(Number((analysis.targetEpoch.lat - 0.0001).toFixed(6)));
  const [epLon, setEpLon] = useState<number>(Number((analysis.targetEpoch.lon + 0.00003).toFixed(6)));
  const [epHeight, setEpHeight] = useState<number>(analysis.targetEpoch.crestHeightM);
  const [epUncertainty, setEpUncertainty] = useState<number>(Math.min(analysis.targetEpoch.uncertaintyM, 5));
  const [epSensor, setEpSensor] = useState<string>('Sentinel-2 L2A / Field Verification');
  const [epNote, setEpNote] = useState<string>('قراءة زمنية محدثة لتتبع الزحف الفعلي.');
  const regionMeta = REGIONS.find((r) => r.id === site.region);
  const morphMeta = MORPHOLOGY_TYPES.find((m) => m.id === site.morphology);

  const dEasting = Math.round(analysis.utmCurrent.easting - analysis.utmBaseline.easting);
  const dNorthing = Math.round(analysis.utmCurrent.northing - analysis.utmBaseline.northing);
  const maxOffset = Math.max(40, Math.abs(dEasting), Math.abs(dNorthing)) * 1.45;

  const toLocalX = (de: number) => 110 + (de / maxOffset) * 80;
  const toLocalY = (dn: number) => 95 - (dn / maxOffset) * 70;

  const baseX = toLocalX(0);
  const baseY = toLocalY(0);
  const currX = toLocalX(dEasting);
  const currY = toLocalY(dNorthing);

  // Aeolian cross-section profile calculation
  const crestH = analysis.targetEpoch.crestHeightM;
  const heightDelta =
    Math.round((analysis.targetEpoch.crestHeightM - analysis.baselineEpoch.crestHeightM) * 10) /
    10;

  const temporalComparison = useMemo(
    () => computeTemporalDuneComparison(site, analysis),
    [site, analysis]
  );

  const activeWindSupport = useMemo(() => {
    if (!activeWindPoint) return null;
    return computeWindDriftSupport(
      activeWindPoint.speedMs,
      activeWindPoint.fromDeg,
      analysis.interval.azimuthDeg,
      activeWindPoint.gustsMs
    );
  }, [activeWindPoint, analysis.interval.azimuthDeg]);

  const effectiveHazardTarget = hazardTarget ?? {
    id: `nearest-${site.id}`,
    nameAr: site.nearestInfra.nameAr,
    nameEn: site.nearestInfra.nameEn,
    type: site.nearestInfra.type,
    lat: site.nearestInfra.lat,
    lon: site.nearestInfra.lon,
    source: 'site_nearest' as const,
  };

  const hazardAssessment = useMemo(
    () =>
      assessCustomHazardProximity({
        duneLat: analysis.targetEpoch.lat,
        duneLon: analysis.targetEpoch.lon,
        duneRateMYr: analysis.interval.annualRateMYr,
        duneAzimuthDeg: analysis.interval.azimuthDeg,
        duneUncertaintyM: analysis.targetEpoch.uncertaintyM,
        duneRateUncertaintyMYr: analysis.interval.rateUncertaintyMYr,
        targetLat: effectiveHazardTarget.lat,
        targetLon: effectiveHazardTarget.lon,
        targetNameAr: effectiveHazardTarget.nameAr,
        targetType: effectiveHazardTarget.type,
        windSupport: activeWindSupport,
      }),
    [
      analysis.targetEpoch.lat,
      analysis.targetEpoch.lon,
      analysis.targetEpoch.uncertaintyM,
      analysis.interval.annualRateMYr,
      analysis.interval.azimuthDeg,
      analysis.interval.rateUncertaintyMYr,
      effectiveHazardTarget.lat,
      effectiveHazardTarget.lon,
      effectiveHazardTarget.nameAr,
      effectiveHazardTarget.type,
      activeWindSupport,
    ]
  );

  return (
    <aside
      data-testid="site-inspector"
      data-selected-site-id={site.id}
      className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-5"
    >
      {/* Header & Zero-Pill Metadata */}
      <div className="space-y-2 border-b border-[#252F42] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <SourceTierLabel tier={analysis.effectiveSourceTier} />
            <PriorityBadge priority={site.priority} />
          </div>
          <RiskLevelLabel level={analysis.risk.level} labelAr={analysis.risk.labelAr} />
        </div>
        <h2 className="text-lg font-semibold text-slate-100 leading-snug">{site.nameAr}</h2>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>{site.nameEn}</span>
            <span aria-hidden="true">·</span>
            <span>{regionMeta?.nameAr}</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-300">
              {morphMeta?.nameAr} ({morphMeta?.nameEn})
            </span>
          </div>
          {(onTogglePriority || onUpdateEpochReading) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {onTogglePriority && (
                <button
                  type="button"
                  onClick={() => onTogglePriority(site.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border transition-colors ${
                    site.priority === 'critical'
                      ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                      : 'bg-[#181F2D] border-[#2A364C] text-slate-300 hover:border-rose-400/50'
                  }`}
                >
                  <Flag className="w-3 h-3" />
                  <span>{site.priority === 'critical' ? 'إلغاء الأولوية الحرجة' : 'إدراج بالمراقبة الحرجة'}</span>
                </button>
              )}
              {onUpdateEpochReading && (
                <button
                  type="button"
                  onClick={() => {
                    setEpYear(Math.max(analysis.targetEpoch.year + 1, 2025));
                    setEpLat(Number((analysis.targetEpoch.lat - 0.0001).toFixed(6)));
                    setEpLon(Number((analysis.targetEpoch.lon + 0.00003).toFixed(6)));
                    setEpHeight(analysis.targetEpoch.crestHeightM);
                    setEpochFormOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border bg-[#181F2D] border-amber-500/40 text-amber-300 hover:border-amber-400"
                >
                  <CalendarPlus className="w-3 h-3" />
                  <span>تحديث القراءة الزمنية</span>
                </button>
              )}
            </div>
          )}
        </div>

        {epochFormOpen && onUpdateEpochReading && (
          <div className="mt-2 p-3 bg-[#0B0E14] border border-amber-500/35 rounded space-y-2 text-xs">
            <div className="font-semibold text-amber-300">إضافة قراءة زمنية جديدة للكثيب</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <input
                type="number"
                aria-label="سنة القراءة الجديدة"
                value={epYear}
                onChange={(e) => setEpYear(Number(e.target.value))}
                className="px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-amber-300"
              />
              <input
                type="number"
                step="0.00001"
                aria-label="خط عرض القراءة الجديدة"
                value={epLat}
                onChange={(e) => setEpLat(Number(e.target.value))}
                className="px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-slate-200"
              />
              <input
                type="number"
                step="0.00001"
                aria-label="خط طول القراءة الجديدة"
                value={epLon}
                onChange={(e) => setEpLon(Number(e.target.value))}
                className="px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-slate-200"
              />
              <input
                type="number"
                step="0.1"
                aria-label="ارتفاع القمة بالمتر"
                value={epHeight}
                onChange={(e) => setEpHeight(Number(e.target.value))}
                className="px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-slate-200"
              />
              <button
                type="button"
                onClick={() => {
                  onUpdateEpochReading(site.id, {
                    year: epYear,
                    lat: epLat,
                    lon: epLon,
                    crestHeightM: epHeight,
                    uncertaintyM: epUncertainty,
                    sensorSource: epSensor,
                    morphologyNoteAr: epNote,
                  });
                  setEpochFormOpen(false);
                }}
                className="px-2.5 py-1 font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400"
              >
                حفظ القراءة
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={epSensor}
                onChange={(e) => setEpSensor(e.target.value)}
                className="px-2 py-1 bg-[#121722] border border-[#252F42] rounded text-slate-300"
              />
              <input
                type="text"
                value={epNote}
                onChange={(e) => setEpNote(e.target.value)}
                className="px-2 py-1 bg-[#121722] border border-[#252F42] rounded text-slate-300"
              />
            </div>
          </div>
        )}
      </div>

      {/* Primary Migration Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b border-[#252F42] pb-4">
        <div>
          <div className="text-[11px] text-slate-400">معدل الزحف السنوي (Annual Rate)</div>
          <div dir="ltr" className="text-xl font-mono font-semibold text-amber-400 tabular-nums mt-0.5 text-right">
            {analysis.interval.annualRateMYr.toFixed(2)}{' '}
            <span className="text-xs font-normal text-slate-400">m/yr</span>
          </div>
          <div dir="ltr" className="text-[11px] font-mono text-slate-500 tabular-nums text-right">
            ±{analysis.interval.rateUncertaintyMYr.toFixed(2)} m/yr
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">الإزاحة الكلية للفترة (Displacement)</div>
          <div dir="ltr" className="text-xl font-mono font-semibold text-slate-100 tabular-nums mt-0.5 text-right">
            {analysis.interval.displacementM.toFixed(1)}{' '}
            <span className="text-xs font-normal text-slate-400">m</span>
          </div>
          <div dir="ltr" className="text-[11px] font-mono text-slate-500 tabular-nums text-right">
            {analysis.baselineEpoch.year}–{analysis.targetEpoch.year} ({analysis.interval.years}y)
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">السمت والاتجاه (Azimuth)</div>
          <div dir="ltr" className="text-xl font-mono font-semibold text-cyan-400 tabular-nums mt-0.5 text-right">
            {analysis.interval.azimuthDeg.toFixed(1)}°
          </div>
          <div className="text-[11px] text-slate-400">{analysis.interval.directionLabelAr}</div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">ارتفاع القمة (Crest Height)</div>
          <div dir="ltr" className="text-xl font-mono font-semibold text-slate-100 tabular-nums mt-0.5 text-right">
            {crestH.toFixed(1)} <span className="text-xs font-normal text-slate-400">m</span>
          </div>
          <div className="text-[11px] text-slate-400">
            <span dir="ltr" className="inline-block font-mono tabular-nums">
              {heightDelta >= 0 ? `+${heightDelta}` : heightDelta} m
            </span>{' '}
            عن{' '}
            <span dir="ltr" className="font-mono tabular-nums">
              {analysis.baselineEpoch.year}
            </span>
          </div>
        </div>
      </div>

      {/* Temporal Change Comparison Card (Baseline vs Target Epoch) */}
      <div
        data-testid="temporal-comparison-card"
        className="bg-[#0B0E14] border border-[#20293A] rounded p-3.5 space-y-2.5 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-slate-200">
            <ArrowLeftRight className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              مقارنة التغير الزمني السريعة ({temporalComparison.baselineYear} ← {temporalComparison.targetYear})
            </span>
          </div>
          <span
            className={`text-[11px] font-medium ${
              temporalComparison.trendStatus === 'expanding'
                ? 'text-amber-300'
                : temporalComparison.trendStatus === 'shrinking'
                  ? 'text-cyan-300'
                  : 'text-emerald-300'
            }`}
          >
            {temporalComparison.trendLabelAr}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-[#111622] border border-[#1E2738] rounded p-2">
            <div className="text-[10px] text-slate-400">
              {temporalComparison.baselineAreaM2 !== null
                ? `مساحة الأساس (${temporalComparison.baselineYear})`
                : 'الارتفاع بالأساس'}
            </div>
            <div dir="ltr" className="font-mono font-semibold text-slate-200 tabular-nums text-right mt-0.5">
              {temporalComparison.baselineAreaM2 !== null
                ? `${temporalComparison.baselineAreaM2.toLocaleString('en-US')} m²`
                : `${temporalComparison.baselineHeightM.toFixed(1)} m`}
            </div>
          </div>

          <div className="bg-[#111622] border border-[#1E2738] rounded p-2">
            <div className="text-[10px] text-slate-400">
              {temporalComparison.targetAreaM2 !== null
                ? `مساحة الهدف (${temporalComparison.targetYear})`
                : `الارتفاع (${temporalComparison.targetYear})`}
            </div>
            <div dir="ltr" className="font-mono font-semibold text-amber-300 tabular-nums text-right mt-0.5">
              {temporalComparison.targetAreaM2 !== null
                ? `${temporalComparison.targetAreaM2.toLocaleString('en-US')} m²`
                : `${temporalComparison.targetHeightM.toFixed(1)} m`}
            </div>
            {temporalComparison.targetAreaM2 !== null && (
              <div dir="ltr" className="text-[10px] font-mono text-slate-400 text-right">
                {(temporalComparison.targetAreaM2 / 10000).toFixed(2)} ha
              </div>
            )}
          </div>

          <div className="bg-[#111622] border border-[#1E2738] rounded p-2">
            <div className="text-[10px] text-slate-400">
              {temporalComparison.areaChangePct !== null ? 'نسبة تغيّر البصمة' : 'تغيّر الارتفاع'}
            </div>
            <div dir="ltr" className="font-mono font-semibold text-cyan-300 tabular-nums text-right mt-0.5">
              {temporalComparison.areaChangePct !== null
                ? `${temporalComparison.areaChangePct >= 0 ? '+' : ''}${temporalComparison.areaChangePct}%`
                : temporalComparison.heightChangePct !== null
                  ? `${temporalComparison.heightChangePct >= 0 ? '+' : ''}${temporalComparison.heightChangePct}%`
                  : '—'}
            </div>
          </div>

          <div className="bg-[#111622] border border-[#1E2738] rounded p-2">
            <div className="text-[10px] text-slate-400">الإزاحة والسمت المقاس</div>
            <div dir="ltr" className="font-mono font-semibold text-slate-100 tabular-nums text-right mt-0.5">
              {temporalComparison.displacementM.toFixed(1)} m · {temporalComparison.azimuthDeg.toFixed(1)}°
            </div>
            <div className="text-[10px] text-slate-400">{temporalComparison.directionLabelAr}</div>
          </div>
        </div>

        <p className="text-[10px] text-slate-400 leading-relaxed">{temporalComparison.honestyNoteAr}</p>
      </div>

      {/* Dual Scientific Micro-Visualizations: Meter-Scale UTM Trajectory & Cross-Section Profile */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-b border-[#252F42] pb-4">
        {/* 1. Local Meter-Scale UTM Displacement Plot */}
        <div className="bg-[#0B0E14] border border-[#20293A] rounded p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <span className="font-medium text-slate-200">
              المسار المتري الدقيق (UTM)
            </span>
            <span dir="ltr" className="font-mono text-slate-400 tabular-nums whitespace-nowrap">
              ΔE {dEasting >= 0 ? `+${dEasting}` : dEasting}m · ΔN{' '}
              {dNorthing >= 0 ? `+${dNorthing}` : dNorthing}m
            </span>
          </div>
          <svg style={{ direction: 'ltr' }} viewBox="0 0 220 185" className="w-full h-40">
            {/* Axis crosshairs */}
            <line x1={110} y1={12} x2={110} y2={172} stroke="#1E293B" strokeWidth={1} />
            <line x1={16} y1={95} x2={204} y2={95} stroke="#1E293B" strokeWidth={1} />
            <text x={115} y={20} fill="#64748B" fontSize={9} fontFamily="IBM Plex Mono">
              N (0°)
            </text>

            {/* Uncertainty cone around current point */}
            <circle
              cx={currX}
              cy={currY}
              r={Math.max(5, Math.min(26, (analysis.targetEpoch.uncertaintyM / maxOffset) * 80))}
              fill={analysis.isModeledProjection ? '#38BDF8' : '#F59E0B'}
              fillOpacity={0.14}
              stroke={analysis.isModeledProjection ? '#38BDF8' : '#F59E0B'}
              strokeWidth={0.8}
              strokeDasharray="2 2"
            />

            {/* Displacement Vector */}
            <line
              x1={baseX}
              y1={baseY}
              x2={currX}
              y2={currY}
              stroke="#F59E0B"
              strokeWidth={1.8}
              strokeDasharray={analysis.isModeledProjection ? '3 2' : undefined}
            />

            {/* Baseline Point */}
            <circle cx={baseX} cy={baseY} r={4} fill="#0B0E14" stroke="#06B6D4" strokeWidth={1.8} />
            <text
              x={baseX + 7}
              y={baseY - 5}
              fill="#22D3EE"
              fontSize={9}
              fontFamily="IBM Plex Mono"
            >
              {analysis.baselineEpoch.year}
            </text>

            {/* Target Point */}
            <circle
              cx={currX}
              cy={currY}
              r={4.5}
              fill={analysis.isModeledProjection ? '#38BDF8' : '#F59E0B'}
            />
            <text
              x={currX + 7}
              y={currY + 11}
              fill="#FBBF24"
              fontSize={9}
              fontFamily="IBM Plex Mono"
            >
              {analysis.targetEpoch.year}
            </text>
          </svg>
        </div>

        {/* 2. Aeolian Geomorphology Cross-Section Profile */}
        <div className="bg-[#0B0E14] border border-[#20293A] rounded p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <span className="font-medium text-slate-200">
              المقطع العرضي (Dune Profile)
            </span>
            <span dir="ltr" className="font-mono text-slate-400 tabular-nums whitespace-nowrap">
              {site.windwardSlopeDeg}° / {site.slipFaceDeg}°
            </span>
          </div>
          <svg style={{ direction: 'ltr' }} viewBox="0 0 220 185" className="w-full h-40">
            {/* Baseline ground */}
            <line x1={14} y1={148} x2={206} y2={148} stroke="#334155" strokeWidth={1} />
            {/* Wind direction arrow */}
            <line x1={20} y1={42} x2={72} y2={42} stroke="#22D3EE" strokeWidth={1.3} />
            <polygon points="72,38 80,42 72,46" fill="#22D3EE" />
            <text x={20} y={30} textAnchor="start" fill="#22D3EE" fontSize={9.5}>
              اتجاه الريح السائد
            </text>

            {/* Dune profile shape: gentle windward -> crest -> steep slip-face */}
            <path
              d={
                site.morphology === 'sand_sheet'
                  ? 'M 18,148 Q 70,136 120,134 Q 165,137 200,148 Z'
                  : site.morphology === 'star'
                    ? 'M 22,148 L 88,68 L 114,50 L 144,74 L 198,148 Z'
                    : 'M 20,148 Q 88,108 138,56 L 176,148 Z'
              }
              fill="#F59E0B"
              fillOpacity={0.22}
              stroke="#F59E0B"
              strokeWidth={1.8}
            />

            {/* Crest height annotation */}
            <line
              x1={138}
              y1={56}
              x2={138}
              y2={148}
              stroke="#94A3B8"
              strokeWidth={0.9}
              strokeDasharray="3 2"
            />
            <text x={133} y={102} textAnchor="end" fill="#E2E8F0" fontSize={9.5} fontFamily="IBM Plex Mono">
              H={crestH}m
            </text>
            <text x={36} y={138} fill="#94A3B8" fontSize={8.5}>
              Windward {site.windwardSlopeDeg}°
            </text>
            <text x={156} y={108} fill="#FBBF24" fontSize={8.5}>
              Slip {site.slipFaceDeg}°
            </text>
          </svg>
        </div>
      </div>

      {/* Live Meteorological Wind & Supporting Drift Forecast */}
      {onChangeWindTimeMode && onChangeWindSlotIndex && onRefreshWind && (
        <WindTelemetryCard
          forecast={windForecast}
          activePoint={activeWindPoint}
          loading={windLoading}
          duneAzimuthDeg={analysis.interval.azimuthDeg}
          timeMode={windTimeMode}
          slotIndex={windSlotIndex}
          onChangeTimeMode={onChangeWindTimeMode}
          onChangeSlotIndex={onChangeWindSlotIndex}
          onRefresh={onRefreshWind}
        />
      )}

      {/* Coordinate & Precision Audit Block */}
      <div className="space-y-2.5 text-xs border-b border-[#252F42] pb-4">
        <div className="font-semibold text-slate-200">تدقيق الدقة الجيومكانية ومصدر البيانات</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">الإحداثيات الحالية (WGS84):</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {analysis.targetEpoch.lat.toFixed(5)}°N, {analysis.targetEpoch.lon.toFixed(5)}°E
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">إسقاط UTM:</span>
            <span className="font-mono text-cyan-300 tabular-nums">{analysis.utmCurrent.formatted}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">الدقة المكانية والمستشعر:</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {analysis.targetEpoch.resolutionM}m · {analysis.targetEpoch.sensorSource}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">هامش عدم اليقين الموضعي:</span>
            <span className="font-mono text-amber-300 tabular-nums">
              ±{analysis.targetEpoch.uncertaintyM} m
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">انحراف السمت بين الفترات:</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {analysis.directionalShiftDeg !== null
                ? `${analysis.directionalShiftDeg > 0 ? '+' : ''}${analysis.directionalShiftDeg}°`
                : 'غير متاح (مرجع مفرد)'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">نظام الرياح:</span>
            <span className="text-slate-200">{site.windRegimeAr}</span>
          </div>
          {site.geometry && (
            <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-[#1D2535]">
              <span className="text-slate-400">الشكل الهندسي (Geometry):</span>
              <span
                className={
                  site.geometry.geometryTier === 'manual_threat'
                    ? 'text-rose-300 font-medium'
                    : site.geometry.geometryTier === 'gee_extraction'
                      ? 'text-sky-300 font-medium'
                      : site.geometry.geometryTier === 'verified_import'
                        ? 'text-emerald-300 font-medium'
                        : site.geometry.geometryTier === 'literature_reference'
                          ? 'text-violet-300 font-medium'
                          : 'text-amber-300 font-medium'
                }
              >
                {site.geometry.type} · {site.geometry.geometryLabelAr}
              </span>
            </div>
          )}
          {analysis.computedAreaM2 !== null && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">مساحة الكثيب المحسوبة (Area):</span>
              <span dir="ltr" className="font-mono text-amber-300 tabular-nums">
                {analysis.computedAreaM2.toLocaleString('en-US')} m² (
                {(analysis.computedAreaM2 / 10000).toFixed(2)} ha)
              </span>
            </div>
          )}
          {analysis.computedCrestLengthM !== null && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">
                {site.geometry?.type === 'LineString'
                  ? 'طول خط القمة المحسوب (Crest Length):'
                  : 'محيط الكثيب المحسوب (Perimeter):'}
              </span>
              <span dir="ltr" className="font-mono text-cyan-300 tabular-nums">
                {analysis.computedCrestLengthM.toLocaleString('en-US')} m
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Hazard & Infrastructure Proximity Assessment Panel */}
      <div
        data-testid="hazard-proximity-panel"
        className="space-y-2.5 text-xs border-b border-[#252F42] pb-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-200">
            تقييم تهديد البنية التحتية وممر الزحف (Hazard &amp; Infrastructure Proximity)
          </span>
          <RiskLevelLabel level={hazardAssessment.riskLevel} labelAr={hazardAssessment.riskLabelAr} />
        </div>

        {/* Interactive Target Selector: Pick on Map or Choose Nearby Preset */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(onStartHazardPick || onToggleHazardTool || onCancelHazardMode) && (
            <button
              type="button"
              onClick={() => {
                if (hazardToolActive) {
                  (onCancelHazardMode ?? onToggleHazardTool)?.();
                } else {
                  (onStartHazardPick ?? onToggleHazardTool)?.();
                }
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors ${
                hazardToolActive
                  ? 'bg-rose-500 text-white border-rose-400'
                  : 'bg-[#181F2D] text-amber-300 border-amber-500/40 hover:border-amber-400'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>
                {hazardToolActive
                  ? 'انقر فوق الهدف على الخريطة (إلغاء)'
                  : hazardTarget
                    ? 'تغيير الهدف على الخريطة'
                    : 'تحديد نقطة / منشأة على الخريطة'}
              </span>
            </button>
          )}

          {onSelectHazardTarget &&
            nearbyTargetPresets.slice(0, 3).map((preset) => {
              const isPicked = hazardTarget?.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectHazardTarget(isPicked ? null : preset)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors ${
                    isPicked
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-medium'
                      : 'bg-[#0B0E14] border-[#252F42] text-slate-300 hover:border-cyan-500/50'
                  }`}
                >
                  <Target className="w-3 h-3 text-cyan-400" />
                  <span>{preset.nameAr}</span>
                </button>
              );
            })}

          {hazardTarget && (onCancelHazardMode || onSelectHazardTarget) && (
            <button
              type="button"
              onClick={() => {
                if (onCancelHazardMode) {
                  onCancelHazardMode();
                } else {
                  onSelectHazardTarget?.(null);
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#2A364C] bg-[#181F2D] text-[11px] text-slate-300 hover:text-white"
            >
              <X className="w-3 h-3" />
              <span>مسح الهدف المخصص</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#0B0E14] border border-[#20293A] rounded p-3">
          <div className="space-y-1">
            <div className="text-slate-400 text-[11px]">
              {hazardTarget ? 'الهدف المختار للتقييم' : 'المعلم الأقرب الافتراضي'} (
              {hazardAssessment.targetType === 'highway'
                ? 'طريق أسفلتي'
                : hazardAssessment.targetType === 'agriculture'
                  ? 'منطقة زراعية / استصلاح'
                  : hazardAssessment.targetType === 'oasis_wells'
                    ? 'آبار / واحة'
                    : hazardAssessment.targetType === 'railway'
                      ? 'خط سكة حديد'
                      : 'نقطة مخصصة'}
              )
            </div>
            <div className="text-slate-100 font-medium leading-snug">
              {hazardAssessment.targetNameAr}
            </div>
            <div dir="ltr" className="font-mono text-[10px] text-slate-500 tabular-nums text-right">
              {hazardAssessment.targetLat.toFixed(4)}°N, {hazardAssessment.targetLon.toFixed(4)}°E
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-slate-400 text-[11px]">المسافة الجيوديسية ومحور الزحف (±)</div>
            <div dir="ltr" className="font-mono text-slate-100 font-semibold tabular-nums text-right">
              {hazardAssessment.distanceM.toLocaleString('en-US')} ±{' '}
              {hazardAssessment.distanceUncertaintyM} m
            </div>
            <div className="text-[11px] text-cyan-300">
              {hazardAssessment.bearingToTargetDeg}° · {hazardAssessment.directionToTargetAr}
            </div>
            <div className="text-[10px] text-slate-500">
              انحراف عن ممر الزحف:{' '}
              <span dir="ltr" className="font-mono tabular-nums">
                Δθ = {hazardAssessment.relativeAngleDeg}°
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-slate-400 text-[11px]">الزمن المتوقع للوصول (Time to Impact)</div>
            {hazardAssessment.etaYearsTotal !== null ? (
              <>
                <div className="text-amber-300 font-semibold">
                  {hazardAssessment.etaTextAr}
                </div>
                <div className="text-[11px] text-slate-300">
                  سرعة التقارب على المحور:{' '}
                  <span dir="ltr" className="font-mono inline-block">
                    {hazardAssessment.closingRateMYr.toFixed(2)} ±{' '}
                    {hazardAssessment.closingRateUncertaintyMYr.toFixed(2)} m/yr
                  </span>
                </div>
                <div className="text-[10px] text-slate-500">
                  تقدير خطي وفق معدل الزحف المقاس من GEE/الرصد
                </div>
              </>
            ) : (
              <>
                <div className="text-slate-300 font-medium">غير متجه مباشرة نحو الهدف</div>
                <div className="text-[10px] text-slate-500">{hazardAssessment.etaTextAr}</div>
              </>
            )}
          </div>
        </div>

        <div className="px-2.5 py-2 bg-[#0B0E14] border border-[#1E2738] rounded text-[11px] text-teal-200/90 leading-relaxed">
          {hazardAssessment.windContextAr}
        </div>
      </div>

      {/* Morphological Evolution & Historical Epochs Table */}
      <div className="space-y-2.5">
        <div className="text-xs font-semibold text-slate-200">
          السجل التاريخي للتطور المورفولوجي ({site.epochs.length} حقب مرجعية)
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">{site.scientificNotesAr}</p>
        <div className="overflow-x-auto border border-[#20293A] rounded">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#0B0E14] text-slate-400 border-b border-[#20293A]">
              <tr>
                <th className="py-2 px-3 font-medium">السنة</th>
                <th className="py-2 px-3 font-medium">الارتفاع</th>
                <th className="py-2 px-3 font-medium">الدقة (±م)</th>
                <th className="py-2 px-3 font-medium">التغير المورفولوجي والمصدر</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2535]">
              {site.epochs.map((ep) => (
                <tr key={ep.year} className="hover:bg-[#171E2C]">
                  <td className="py-2 px-3 font-mono text-amber-300 tabular-nums whitespace-nowrap">
                    {ep.year}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-200 tabular-nums whitespace-nowrap">
                    {ep.crestHeightM} m
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                    {ep.resolutionM}m (±{ep.uncertaintyM}m)
                  </td>
                  <td className="py-2 px-3 text-slate-300">
                    <div>{ep.morphologyNoteAr}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {ep.sensorSource}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </aside>
  );
};
