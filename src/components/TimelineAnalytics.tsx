import React, { useMemo } from 'react';
import { MORPHOLOGY_TYPES, REGIONS } from '../data/egyptDunes';
import { DuneSite, SiteComputedAnalysis } from '../types/dune';
import { computeIntervalMetrics } from '../utils/geomorphology';
import { SourceTierLabel } from './DataTierText';

interface SiteWithAnalysis {
  site: DuneSite;
  analysis: SiteComputedAnalysis;
}

interface TimelineAnalyticsProps {
  items: SiteWithAnalysis[];
  selectedSiteId: string;
  onSelectSite: (id: string) => void;
  baselineYear: number;
  targetYear: number;
  onChangeBaselineYear: (y: number) => void;
  onChangeTargetYear: (y: number) => void;
}

export const TimelineAnalytics: React.FC<TimelineAnalyticsProps> = ({
  items,
  selectedSiteId,
  onSelectSite,
  baselineYear,
  targetYear,
  onChangeBaselineYear,
  onChangeTargetYear,
}) => {
  const selected = items.find((i) => i.site.id === selectedSiteId) ?? items[0];

  const maxRate = useMemo(() => {
    return Math.max(
      10,
      ...items.map((i) => i.analysis.interval.annualRateMYr + i.analysis.interval.rateUncertaintyMYr)
    );
  }, [items]);

  // Period-over-period intervals for selected site
  const periodRows = useMemo(() => {
    if (!selected) return [];
    const sorted = [...selected.site.epochs].sort((a, b) => a.year - b.year);
    const rows = [];
    let prevAzimuth: number | null = null;
    for (let i = 0; i < sorted.length - 1; i++) {
      const from = sorted[i];
      const to = sorted[i + 1];
      const metrics = computeIntervalMetrics(from, to);
      let shiftDeg: number | null = null;
      if (prevAzimuth !== null) {
        let diff = ((metrics.azimuthDeg - prevAzimuth + 540) % 360) - 180;
        if (diff < -180) diff += 360;
        shiftDeg = Math.round(diff * 10) / 10;
      }
      prevAzimuth = metrics.azimuthDeg;
      rows.push({
        from,
        to,
        metrics,
        shiftDeg,
        heightDeltaM: Math.round((to.crestHeightM - from.crestHeightM) * 10) / 10,
      });
    }
    return rows;
  }, [selected]);

  return (
    <section className="space-y-6">
      {/* Timeline Control Header */}
      <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              التحليل الزمني ومعدلات الانزياح السنوي (Historical Timeline & Migration Rates)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              مقارنة خط الأساس التاريخي مقابل الحقبة المستهدفة، مع تمييز صريح للإسقاطات النمذجية بعد 2024.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onChangeBaselineYear(1984);
                onChangeTargetYear(2024);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                baselineYear === 1984 && targetYear === 2024
                  ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                  : 'bg-[#181F2D] border-[#2A364C] text-slate-300 hover:border-slate-500'
              }`}
            >
              40 سنة (1984 → 2024)
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeBaselineYear(2005);
                onChangeTargetYear(2024);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                baselineYear === 2005 && targetYear === 2024
                  ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                  : 'bg-[#181F2D] border-[#2A364C] text-slate-300 hover:border-slate-500'
              }`}
            >
              حديث (2005 → 2024)
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeBaselineYear(2015);
                onChangeTargetYear(2024);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                baselineYear === 2015 && targetYear === 2024
                  ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                  : 'bg-[#181F2D] border-[#2A364C] text-slate-300 hover:border-slate-500'
              }`}
            >
              سنتينل-2 (2015 → 2024)
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeBaselineYear(2015);
                onChangeTargetYear(2035);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                targetYear > 2024
                  ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-300'
                  : 'bg-[#181F2D] border-[#2A364C] text-slate-300 hover:border-slate-500'
              }`}
            >
              إسقاط منمذج (2015 → 2035)
            </button>
          </div>
        </div>

        {/* Dual Year Sliders */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-[#20293A]">
          <label className="block space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">سنة خط الأساس التاريخي (Baseline Epoch)</span>
              <span className="font-mono text-cyan-400 font-semibold tabular-nums">
                {baselineYear}
              </span>
            </div>
            <input
              type="range"
              min={1984}
              max={2020}
              step={1}
              value={baselineYear}
              onChange={(e) => {
                const v = Number(e.target.value);
                onChangeBaselineYear(v);
                if (targetYear <= v) onChangeTargetYear(Math.min(2035, v + 5));
              }}
              className="w-full accent-cyan-400"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">السنة المستهدفة للرصد / الإسقاط (Target Epoch)</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  targetYear > 2024 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {targetYear} {targetYear > 2024 ? '(إسقاط تحليلي منمذج)' : '(مرصود)'}
              </span>
            </div>
            <input
              type="range"
              min={1990}
              max={2035}
              step={1}
              value={targetYear}
              onChange={(e) => {
                const v = Number(e.target.value);
                onChangeTargetYear(Math.max(baselineYear + 1, v));
              }}
              className="w-full accent-amber-400"
            />
          </label>
        </div>

        {targetYear > 2024 && (
          <div className="px-3 py-2 bg-amber-500/10 border border-amber-500/30 rounded text-xs text-amber-200">
            تنبيه علمي: القيم بعد عام 2024 تمثل «تقديراً تحليلياً منمذجاً (Modeled Projection)» مبنياً على استقراء خطي لاتجاه الفترة المرصودة الأخيرة مع توسيع نطاق عدم اليقين (±m)، وليست رصداً فضائياً فعلياً.
          </div>
        )}
      </div>

      {/* Charts Row: Migration Rate Chart + Azimuthal Rose */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Horizontal Bar Chart with Uncertainty Error Bars */}
        <div className="lg:col-span-2 bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              مقارنة معدلات الزحف السنوي مع هامش الخطأ (m/yr ± uncertainty)
            </h3>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {baselineYear} → {targetYear}
            </span>
          </div>

          <div className="space-y-2.5 pt-1">
            {items.map(({ site, analysis }) => {
              const rate = analysis.interval.annualRateMYr;
              const err = analysis.interval.rateUncertaintyMYr;
              const pct = Math.min(100, (rate / maxRate) * 100);
              const errPct = Math.min(100 - pct, (err / maxRate) * 100);
              const isSelected = site.id === selected?.site.id;

              return (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => onSelectSite(site.id)}
                  className={`w-full text-right p-2 rounded border transition-colors ${
                    isSelected
                      ? 'bg-[#182030] border-amber-500/60'
                      : 'bg-[#0E131D] border-[#20293A] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-slate-200 truncate">{site.nameAr}</span>
                    <span dir="ltr" className="font-mono text-amber-300 tabular-nums shrink-0 mr-3">
                      {rate.toFixed(2)} ± {err.toFixed(2)} m/yr
                    </span>
                  </div>
                  <div className="relative h-2 bg-[#090D14] rounded overflow-hidden">
                    <div
                      className={`h-full rounded ${
                        analysis.isModeledProjection ? 'bg-cyan-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.max(1.5, pct)}%` }}
                    />
                    <div
                      className="absolute top-0 h-full bg-slate-300/50"
                      style={{
                        right: `${Math.max(0, 100 - pct - errPct)}%`,
                        width: `${Math.max(0.5, errPct * 2)}%`,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Azimuthal Directional Rose SVG */}
        <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 flex flex-col justify-between space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              وردة اتجاهات الزحف السمتية (Azimuth Rose)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              توزيع متجهات الحركة (0°–360° من الشمال) للمواقع النشطة.
            </p>
          </div>

          <svg style={{ direction: 'ltr' }} viewBox="0 0 240 240" className="w-full max-w-[250px] mx-auto">
            {[40, 70, 100].map((r) => (
              <circle
                key={r}
                cx={120}
                cy={120}
                r={r}
                fill="none"
                stroke="#252F42"
                strokeWidth={1}
                strokeDasharray={r === 70 ? '3 3' : undefined}
              />
            ))}
            <line x1={120} y1={12} x2={120} y2={228} stroke="#252F42" strokeWidth={1} />
            <line x1={12} y1={120} x2={228} y2={120} stroke="#252F42" strokeWidth={1} />
            <text x={120} y={11} textAnchor="middle" fill="#94A3B8" fontSize={10} fontFamily="IBM Plex Mono">
              N 0°
            </text>
            <text x={229} y={124} textAnchor="end" fill="#94A3B8" fontSize={10} fontFamily="IBM Plex Mono">
              E 90°
            </text>
            <text x={120} y={237} textAnchor="middle" fill="#94A3B8" fontSize={10} fontFamily="IBM Plex Mono">
              S 180°
            </text>
            <text x={11} y={124} textAnchor="start" fill="#94A3B8" fontSize={10} fontFamily="IBM Plex Mono">
              W 270°
            </text>

            {items.map(({ site, analysis }) => {
              const rad = ((analysis.interval.azimuthDeg - 90) * Math.PI) / 180;
              const len = Math.min(98, Math.max(22, (analysis.interval.annualRateMYr / maxRate) * 95));
              const x2 = 120 + Math.cos(rad) * len;
              const y2 = 120 + Math.sin(rad) * len;
              const isSelected = site.id === selected?.site.id;

              return (
                <g key={site.id}>
                  <line
                    x1={120}
                    y1={120}
                    x2={x2}
                    y2={y2}
                    stroke={isSelected ? '#F59E0B' : '#38BDF8'}
                    strokeWidth={isSelected ? 2.4 : 1.3}
                    strokeOpacity={isSelected ? 1 : 0.65}
                  />
                  <circle
                    cx={x2}
                    cy={y2}
                    r={isSelected ? 4 : 2.5}
                    fill={isSelected ? '#F59E0B' : '#38BDF8'}
                  />
                </g>
              );
            })}
          </svg>

          {selected && (
            <div className="text-xs text-slate-300 border-t border-[#20293A] pt-2.5 flex justify-between">
              <span className="truncate">{selected.site.nameAr}</span>
              <span className="font-mono text-amber-400 tabular-nums shrink-0 mr-2">
                {selected.analysis.interval.azimuthDeg}°
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Period-over-Period Comparison Table for Selected Site */}
      {selected && (
        <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                جدول المقارنة المرحلية للحقب الزمنية: {selected.site.nameAr}
              </h3>
              <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                <span>{REGIONS.find((r) => r.id === selected.site.region)?.nameAr}</span>
                <span aria-hidden="true">·</span>
                <span>{MORPHOLOGY_TYPES.find((m) => m.id === selected.site.morphology)?.nameAr}</span>
                <span aria-hidden="true">·</span>
                <SourceTierLabel tier={selected.site.sourceTier} />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#20293A] rounded">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#0B0E14] text-slate-400 border-b border-[#20293A]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">الفترة الزمنية</th>
                  <th className="py-2.5 px-3 font-medium">الإزاحة (m)</th>
                  <th className="py-2.5 px-3 font-medium">المعدل السنوي (m/yr)</th>
                  <th className="py-2.5 px-3 font-medium">السمت (°)</th>
                  <th className="py-2.5 px-3 font-medium">الانحراف الاتجاهي (Δ°)</th>
                  <th className="py-2.5 px-3 font-medium">تغير الارتفاع (ΔH)</th>
                  <th className="py-2.5 px-3 font-medium">الملاحظات المورفولوجية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2535]">
                {periodRows.map((row) => (
                  <tr key={`${row.from.year}-${row.to.year}`} className="hover:bg-[#171E2C]">
                    <td dir="ltr" className="py-2.5 px-3 font-mono text-slate-200 tabular-nums whitespace-nowrap text-right">
                      {row.from.year} → {row.to.year} ({row.metrics.years}y)
                    </td>
                    <td dir="ltr" className="py-2.5 px-3 font-mono text-slate-100 tabular-nums whitespace-nowrap text-right">
                      {row.metrics.displacementM.toFixed(1)} m
                    </td>
                    <td dir="ltr" className="py-2.5 px-3 font-mono text-amber-300 tabular-nums whitespace-nowrap text-right">
                      {row.metrics.annualRateMYr.toFixed(2)} ± {row.metrics.rateUncertaintyMYr.toFixed(2)}
                    </td>
                    <td dir="ltr" className="py-2.5 px-3 font-mono text-cyan-300 tabular-nums whitespace-nowrap text-right">
                      {row.metrics.azimuthDeg.toFixed(1)}°
                    </td>
                    <td dir="ltr" className="py-2.5 px-3 font-mono text-slate-300 tabular-nums whitespace-nowrap text-right">
                      {row.shiftDeg !== null
                        ? `${row.shiftDeg > 0 ? '+' : ''}${row.shiftDeg}°`
                        : 'خط الأساس'}
                    </td>
                    <td dir="ltr" className="py-2.5 px-3 font-mono text-slate-300 tabular-nums whitespace-nowrap text-right">
                      {row.heightDeltaM >= 0 ? `+${row.heightDeltaM}` : row.heightDeltaM} m
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{row.to.morphologyNoteAr}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
