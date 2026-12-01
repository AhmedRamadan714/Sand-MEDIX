import React, { useMemo } from 'react';
import { LocationWindForecast, WindReadingPoint } from '../types/wind';
import { computeWindDriftSupport } from '../utils/wind';
import { summarizeWindActivity } from '../utils/observatoryAnalytics';
import { WindTimeMode } from '../hooks/useWindTelemetry';
import { Activity, AlertCircle, Compass, RefreshCw, Wind } from 'lucide-react';

interface WindTelemetryCardProps {
  forecast: LocationWindForecast | null;
  activePoint: WindReadingPoint | null;
  loading: boolean;
  duneAzimuthDeg: number;
  timeMode: WindTimeMode;
  slotIndex: number;
  onChangeTimeMode: (mode: WindTimeMode) => void;
  onChangeSlotIndex: (idx: number) => void;
  onRefresh: () => void;
}

const HOURLY_STEP_INDICES = [0, 3, 6, 9, 12, 18, 24, 36, 47];

export const WindTelemetryCard: React.FC<WindTelemetryCardProps> = ({
  forecast,
  activePoint,
  loading,
  duneAzimuthDeg,
  timeMode,
  slotIndex,
  onChangeTimeMode,
  onChangeSlotIndex,
  onRefresh,
}) => {
  const driftSupport = useMemo(() => {
    if (!activePoint) return null;
    return computeWindDriftSupport(
      activePoint.speedMs,
      activePoint.fromDeg,
      duneAzimuthDeg,
      activePoint.gustsMs
    );
  }, [activePoint, duneAzimuthDeg]);

  const windSummary = useMemo(
    () => summarizeWindActivity(forecast, duneAzimuthDeg),
    [forecast, duneAzimuthDeg]
  );

  const sampledHourlyIndices = useMemo(() => {
    if (!forecast?.hourly.length) return [];
    const maxIdx = forecast.hourly.length - 1;
    const set = new Set<number>();
    HOURLY_STEP_INDICES.forEach((i) => {
      if (i <= maxIdx) set.add(i);
    });
    if (set.size === 0) set.add(0);
    return Array.from(set);
  }, [forecast]);

  const supportColorClass =
    driftSupport?.supportLevel === 'strong'
      ? 'text-emerald-400'
      : driftSupport?.supportLevel === 'moderate'
        ? 'text-teal-300'
        : driftSupport?.supportLevel === 'weak'
          ? 'text-amber-300'
          : 'text-slate-400';

  const supportGlyph =
    driftSupport?.supportLevel === 'strong'
      ? '●'
      : driftSupport?.supportLevel === 'moderate'
        ? '◆'
        : '▲';

  return (
    <div
      data-testid="wind-telemetry-card"
      className="space-y-3 text-xs border-b border-[#252F42] pb-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-slate-200">
          <Wind className="w-3.5 h-3.5 text-teal-400 shrink-0" />
          <span>الرياح الحية والتوقعات الداعمة لمسار الزحف</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <span className={forecast?.available ? 'font-mono' : undefined}>
            {loading
              ? 'جاري التحديث...'
              : forecast?.available
                ? forecast.providerLabelAr
                : 'غير متصل بالأرصاد'}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="تحديث بيانات الرياح الحية"
            title="تحديث بيانات الرياح الحية"
            className="p-1 bg-[#0B0E14] border border-[#252F42] rounded text-slate-300 hover:border-teal-400/50 disabled:opacity-40"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Time Horizon Selector: Current / Hourly / 5-Day Forecast */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="الأفق الزمني لبيانات الرياح"
          className="inline-flex items-center gap-1 p-0.5 bg-[#0B0E14] border border-[#252F42] rounded"
        >
          <button
            type="button"
            role="tab"
            aria-selected={timeMode === 'current'}
            onClick={() => onChangeTimeMode('current')}
            className={`px-2.5 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
              timeMode === 'current'
                ? 'bg-teal-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            الآن
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={timeMode === 'hourly'}
            onClick={() => onChangeTimeMode('hourly')}
            className={`px-2.5 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
              timeMode === 'hourly'
                ? 'bg-teal-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            التغير الساعي (48h)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={timeMode === 'daily'}
            onClick={() => onChangeTimeMode('daily')}
            className={`px-2.5 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
              timeMode === 'daily'
                ? 'bg-teal-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            التوقعات اليومية (5 أيام)
          </button>
        </div>

        {activePoint && (
          <span className="text-[11px] text-teal-300">
            {activePoint.labelAr}
          </span>
        )}
      </div>

      {/* Hourly / Daily Slot Selector Strip */}
      {forecast?.available && timeMode === 'hourly' && sampledHourlyIndices.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="اختيار الساعة المتوقعة">
          {sampledHourlyIndices.map((idx) => {
            const pt = forecast.hourly[idx];
            const isSel = slotIndex === idx || (slotIndex >= forecast.hourly.length && idx === 0);
            return (
              <button
                key={pt.timestampIso}
                type="button"
                onClick={() => onChangeSlotIndex(idx)}
                className={`px-2 py-1 rounded border text-[10px] font-mono tabular-nums transition-colors ${
                  isSel
                    ? 'bg-teal-500/20 border-teal-400 text-teal-200 font-semibold'
                    : 'bg-[#0B0E14] border-[#20293A] text-slate-400 hover:text-slate-200'
                }`}
              >
                {idx === 0 ? '+0h' : `+${idx}h`} · {pt.speedMs.toFixed(1)}m/s
              </button>
            );
          })}
        </div>
      )}

      {forecast?.available && timeMode === 'daily' && forecast.daily.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5" aria-label="توقعات الأيام القادمة">
          {forecast.daily.map((d, idx) => {
            const isSel = slotIndex === idx;
            return (
              <button
                key={d.dateIso}
                type="button"
                onClick={() => onChangeSlotIndex(idx)}
                className={`px-2 py-1.5 rounded border text-right transition-colors ${
                  isSel
                    ? 'bg-teal-500/20 border-teal-400 text-slate-100'
                    : 'bg-[#0B0E14] border-[#20293A] text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[10px] font-medium truncate">{d.labelAr}</div>
                <div dir="ltr" className="text-[11px] font-mono text-teal-300 tabular-nums text-right">
                  {d.maxSpeedMs.toFixed(1)} m/s
                </div>
                <div className="text-[10px] text-slate-400 text-right">
                  متجه إلى{' '}
                  <span dir="ltr" className="font-mono tabular-nums">
                    {Math.round(d.dominantTowardDeg)}°
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Live Wind & Drift Support Display OR Honest Unavailable Notice */}
      {!loading && forecast && !forecast.available ? (
        <div
          data-testid="wind-unavailable-notice"
          className="flex flex-wrap items-start justify-between gap-2 p-3 bg-[#0B0E14] border border-amber-500/35 rounded text-xs text-amber-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div>{forecast.errorAr || 'بيانات الرياح الحية غير متاحة حالياً.'}</div>
              <div className="text-[11px] text-slate-400">
                يستمر عرض أرصاد الكثيب التاريخية ومستخرجات GEE بشكل مستقل دون تعطيل.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="px-2.5 py-1 text-[11px] font-medium bg-[#181F2D] border border-amber-500/40 text-amber-300 rounded hover:border-amber-400"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : activePoint && driftSupport ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-[#0B0E14] border border-[#20293A] rounded p-3 items-center">
            {/* Compass Vector Diagram: Wind Coming From vs Blowing Toward + Dune Migration Axis */}
            <div className="sm:col-span-4 flex flex-col items-center justify-center border-b sm:border-b-0 sm:border-l border-[#1E2738] pb-3 sm:pb-0 sm:pl-3">
              <svg
                style={{ direction: 'ltr' }}
                viewBox="0 0 110 110"
                className="w-24 h-24"
                aria-label={`بوصلة الرياح: قادم من ${Math.round(driftSupport.windFromDeg)}° ومتجه إلى ${Math.round(driftSupport.windTowardDeg)}°`}
              >
                <circle cx="55" cy="55" r="42" fill="none" stroke="#1E293B" strokeWidth="1" />
                <circle cx="55" cy="55" r="24" fill="none" stroke="#1E293B" strokeWidth="0.7" strokeDasharray="2 2" />
                <text x="55" y="10" textAnchor="middle" fill="#64748B" fontSize="8" fontFamily="IBM Plex Mono">
                  N 0°
                </text>
                <text x="55" y="106" textAnchor="middle" fill="#64748B" fontSize="8" fontFamily="IBM Plex Mono">
                  S 180°
                </text>
                <text x="103" y="58" textAnchor="end" fill="#64748B" fontSize="8" fontFamily="IBM Plex Mono">
                  E
                </text>
                <text x="7" y="58" textAnchor="start" fill="#64748B" fontSize="8" fontFamily="IBM Plex Mono">
                  W
                </text>

                {/* Dune Migration Axis (Amber dashed line pointing downwind along dune azimuth) */}
                <g transform={`rotate(${duneAzimuthDeg} 55 55)`}>
                  <line
                    x1="55"
                    y1="55"
                    x2="55"
                    y2="20"
                    stroke="#F59E0B"
                    strokeWidth="1.5"
                    strokeDasharray="3 2"
                    opacity="0.8"
                  />
                  <circle cx="55" cy="18" r="2.2" fill="#F59E0B" />
                </g>

                {/* Wind Vector Arrow (Teal: Origin tail at windFromDeg -> Arrowhead at windTowardDeg) */}
                <g transform={`rotate(${driftSupport.windTowardDeg} 55 55)`}>
                  <line x1="55" y1="86" x2="55" y2="23" stroke="#2DD4BF" strokeWidth="2.2" />
                  <polygon points="55,16 50.5,25 59.5,25" fill="#2DD4BF" />
                  <circle cx="55" cy="86" r="2.6" fill="#0B0E14" stroke="#2DD4BF" strokeWidth="1.5" />
                </g>
              </svg>
              <div className="flex items-center gap-3 text-[10px] text-slate-400 mt-1">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2.5 h-0.5 bg-teal-400" />
                  <span>اتجاه هبوب الرياح</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2.5 h-0.5 bg-amber-400" />
                  <span>مسار الكثيب</span>
                </span>
              </div>
            </div>

            {/* Numeric Wind Details + Explicit FROM / TOWARD + Supporting Drift Indicator */}
            <div className="sm:col-span-8 space-y-2.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-[10px] text-slate-400">سرعة الرياح على ارتفاع 10م</div>
                  <div dir="ltr" className="text-lg font-mono font-semibold text-teal-300 tabular-nums text-right">
                    {activePoint.speedMs.toFixed(1)}{' '}
                    <span className="text-[11px] font-normal text-slate-400">m/s</span>
                  </div>
                  {activePoint.gustsMs !== null && (
                    <div dir="ltr" className="text-[10px] font-mono text-slate-400 tabular-nums text-right">
                      هبات: {activePoint.gustsMs.toFixed(1)} m/s
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Compass className="w-3 h-3 text-teal-400" />
                    <span>التوجه الدقيق للريح</span>
                  </div>
                  <div className="text-[11px] text-slate-200">
                    <span className="text-slate-400">قادم من:</span>{' '}
                    <span className="text-teal-200">
                      <bdi dir="ltr" className="font-mono tabular-nums">
                        {Math.round(driftSupport.windFromDeg)}°
                      </bdi>{' '}
                      ({activePoint.fromCompassAr})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-200">
                    <span className="text-slate-400">متجه إلى:</span>{' '}
                    <span className="text-cyan-300 font-semibold">
                      <bdi dir="ltr" className="font-mono tabular-nums">
                        {Math.round(driftSupport.windTowardDeg)}°
                      </bdi>{' '}
                      ({activePoint.towardCompassAr})
                    </span>
                  </div>
                </div>
              </div>

              {/* Supporting Drift Indicator (Subordinate to GEE) */}
              <div className="pt-2 border-t border-[#1D2535] space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`font-medium ${supportColorClass}`}>
                    {supportGlyph} مؤشر دعم مسار الزحف: {driftSupport.supportLabelAr}
                  </span>
                  <span dir="ltr" className="font-mono text-teal-300 tabular-nums font-semibold">
                    {driftSupport.driftSupportScore}% · Δθ {driftSupport.alignmentDeltaDeg}°
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">{driftSupport.detailAr}</p>
                <div className="text-[10px] text-slate-500">
                  طبقة أرصاد جوية داعمة للمسار الفضائي (لا تستبدل أو تغيّر قياسات الزحف من GEE).
                </div>
              </div>
            </div>
          </div>

          {/* Smart Wind Activity Summary (Hours/Days >= 4.5 m/s saltation threshold) */}
          {windSummary.available && (
            <div
              data-testid="wind-activity-summary"
              className="bg-[#0B0E14] border border-[#20293A] rounded p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium text-slate-200">
                  <Activity className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                  <span>ملخص النشاط الريحي ونقل الرمال (≥ {windSummary.thresholdMs} m/s)</span>
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    windSummary.classification === 'active'
                      ? 'text-emerald-400'
                      : windSummary.classification === 'intermittent'
                        ? 'text-amber-300'
                        : 'text-slate-400'
                  }`}
                >
                  {windSummary.classificationLabelAr}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div className="bg-[#111622] border border-[#1E2738] rounded px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-400">ساعات النقل الفعّال</div>
                  <div dir="ltr" className="font-mono font-semibold text-teal-300 tabular-nums text-right mt-0.5">
                    {windSummary.activeHourlyCount}/{windSummary.totalHourlyCount}h ({windSummary.activeHourlyPct}%)
                  </div>
                </div>
                <div className="bg-[#111622] border border-[#1E2738] rounded px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-400">أيام الذروة النشطة</div>
                  <div dir="ltr" className="font-mono font-semibold text-amber-300 tabular-nums text-right mt-0.5">
                    {windSummary.activeDailyCount}/{windSummary.totalDailyCount}d ({windSummary.activeDailyPct}%)
                  </div>
                </div>
                <div className="bg-[#111622] border border-[#1E2738] rounded px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-400">الاتجاه السائد (إلى)</div>
                  <div dir="ltr" className="font-mono font-semibold text-cyan-300 tabular-nums text-right mt-0.5">
                    {windSummary.dominantTowardDeg !== null
                      ? `${Math.round(windSummary.dominantTowardDeg)}°`
                      : '—'}{' '}
                    · max {windSummary.maxSpeedMs} m/s
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">{windSummary.summaryAr}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="p-3 bg-[#0B0E14] border border-[#20293A] rounded text-[11px] text-slate-400">
          جاري جلب بيانات الرياح الحية للموقع...
        </div>
      )}
    </div>
  );
};
