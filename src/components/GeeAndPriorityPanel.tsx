import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DuneSite,
  MonitoringPriority,
  SiteComputedAnalysis,
} from '../types/dune';
import { RegionalWindSnapshot } from '../types/wind';
import { computeWindDriftSupport } from '../utils/wind';
import { resolveWindPointForHorizon, WindTimeMode } from '../hooks/useWindTelemetry';
import {
  exportFilteredReportToCSV,
  exportSitesToGeoJSON,
  exportSitesToKML,
  parseGeoJSONToDuneSites,
} from '../utils/geomorphology';
import { PriorityBadge, RiskLevelLabel, SourceTierLabel } from './DataTierText';
import { MapBoundsBox } from './EgyptDuneMap';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  DEFAULT_GEE_DRAFT,
  type GeePanelDraftState,
} from '../utils/sessionPersistence';
import {
  AlertCircle,
  CalendarPlus,
  Download,
  FileSpreadsheet,
  Flag,
  Globe,
  Loader2,
  MapPin,
  PenTool,
  RotateCcw,
  Satellite,
  Trash2,
  Wind,
} from 'lucide-react';

interface GeeStatusResponse {
  configured: boolean;
  authMode: 'service_account_env' | 'adc_file' | 'unconfigured';
  projectId: string | null;
  missingVars: string[];
  messageAr: string;
  messageEn: string;
}

interface SiteWithAnalysis {
  site: DuneSite;
  analysis: SiteComputedAnalysis;
}

interface GeeAndPriorityPanelProps {
  monitoredItems: SiteWithAnalysis[];
  baselineYear: number;
  targetYear: number;
  mapBounds: MapBoundsBox | null;
  regionalWinds?: RegionalWindSnapshot[];
  windTimeMode?: WindTimeMode;
  windSlotIndex?: number;
  onAddGeeSites: (sites: DuneSite[]) => void;
  onClearGeeSites: () => void;
  onUpdateEpochReading: (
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
  onTogglePriority: (siteId: string) => void;
  onRemoveMonitoredSite: (siteId: string) => void;
  onInspectOnMap: (siteId: string) => void;
  onStartDrawOnMap: (mode: 'polygon' | 'linestring') => void;
  draftState?: GeePanelDraftState;
  onChangeDraftState?: (next: GeePanelDraftState) => void;
}

const EGYPT_BBOX_PRESETS: Array<{
  id: string;
  labelAr: string;
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}> = [
  {
    id: 'kharga',
    labelAr: 'ممر الخارجة (جناح / باريس)',
    minLon: 30.42,
    minLat: 25.12,
    maxLon: 30.68,
    maxLat: 25.55,
  },
  {
    id: 'dakhla',
    labelAr: 'ممر الداخلة (موط / القصر)',
    minLon: 28.82,
    minLat: 25.42,
    maxLon: 29.18,
    maxLat: 25.75,
  },
  {
    id: 'farafra',
    labelAr: 'بحر رمال الفرافرة',
    minLon: 27.85,
    minLat: 26.95,
    maxLon: 28.25,
    maxLat: 27.32,
  },
  {
    id: 'siwa',
    labelAr: 'أطراف واحة سيوة',
    minLon: 25.35,
    minLat: 29.05,
    maxLon: 25.75,
    maxLat: 29.32,
  },
  {
    id: 'east_oweinat',
    labelAr: 'شرق العوينات وتوشكى',
    minLon: 28.32,
    minLat: 22.45,
    maxLon: 28.68,
    maxLat: 22.75,
  },
  {
    id: 'west_nile_natrun',
    labelAr: 'وادي النطرون وغرب النيل',
    minLon: 30.0,
    minLat: 30.22,
    maxLon: 30.35,
    maxLat: 30.48,
  },
];

export const GeeAndPriorityPanel: React.FC<GeeAndPriorityPanelProps> = ({
  monitoredItems,
  baselineYear,
  targetYear,
  mapBounds,
  regionalWinds = [],
  windTimeMode = 'current',
  windSlotIndex = 0,
  onAddGeeSites,
  onClearGeeSites,
  onUpdateEpochReading,
  onTogglePriority,
  onRemoveMonitoredSite,
  onInspectOnMap,
  onStartDrawOnMap,
  draftState,
  onChangeDraftState,
}) => {
  const [geeStatus, setGeeStatus] = useState<GeeStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const statusAbortRef = useRef<AbortController | null>(null);

  const [internalDraft, setInternalDraft] = useState<GeePanelDraftState>(DEFAULT_GEE_DRAFT);
  const draft = draftState ?? internalDraft;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const updateDraft = useCallback(
    (patch: Partial<GeePanelDraftState>) => {
      const next = { ...draftRef.current, ...patch };
      if (onChangeDraftState) {
        onChangeDraftState(next);
      } else {
        setInternalDraft(next);
      }
    },
    [onChangeDraftState]
  );

  const minLon = draft.minLon;
  const minLat = draft.minLat;
  const maxLon = draft.maxLon;
  const maxLat = draft.maxLat;
  const startYear = draft.startYear;
  const endYear = draft.endYear;
  const extractMessage = draft.extractMessage;

  const setMinLon = (val: number) => updateDraft({ minLon: val });
  const setMinLat = (val: number) => updateDraft({ minLat: val });
  const setMaxLon = (val: number) => updateDraft({ maxLon: val });
  const setMaxLat = (val: number) => updateDraft({ maxLat: val });
  const setStartYear = (val: number) => updateDraft({ startYear: val });
  const setEndYear = (val: number) => updateDraft({ endYear: val });
  const setExtractMessage = useCallback(
    (
      updater:
        | GeePanelDraftState['extractMessage']
        | ((prev: GeePanelDraftState['extractMessage']) => GeePanelDraftState['extractMessage'])
    ) => {
      const nextVal =
        typeof updater === 'function' ? updater(draftRef.current.extractMessage) : updater;
      updateDraft({ extractMessage: nextVal });
    },
    [updateDraft]
  );

  const [extracting, setExtracting] = useState(false);

  // Temporal Reading Update Modal/Row State
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [readingYear, setReadingYear] = useState<number>(2025);
  const [readingLat, setReadingLat] = useState<number>(25.44);
  const [readingLon, setReadingLon] = useState<number>(30.55);
  const [readingHeight, setReadingHeight] = useState<number>(14.2);
  const [readingUncertainty, setReadingUncertainty] = useState<number>(4);
  const [readingSensor, setReadingSensor] = useState<string>('Sentinel-2 L2A / Field Verification');
  const [readingNote, setReadingNote] = useState<string>('تحديث قراءة زمنية ميدانية/فضائية لمتابعة التقدم.');

  const checkGeeStatus = useCallback(async () => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;
    setStatusLoading(true);
    setStatusError(null);
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch('/api/gee/status', { signal: controller.signal });
      const parsed = await parseApiJsonResponse<GeeStatusResponse>(resp, '/api/gee/status');
      if (controller.signal.aborted) return;
      if (parsed.ok && parsed.data) {
        setGeeStatus(parsed.data);
        setStatusError(null);
        setExtractMessage((prev) => (prev?.type === 'error' ? null : prev));
      } else {
        const msg =
          parsed.errorMessage ||
          'تعذر فحص جاهزية مسار /api/gee/status على الخادم.';
        setStatusError(msg);
        setExtractMessage({ type: 'error', text: msg });
      }
    } catch (err: unknown) {
      if (controller.signal.aborted && statusAbortRef.current !== controller) {
        return;
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = isAbort
        ? 'انتهت مهلة فحص اتصال /api/gee/status. اضغط «إعادة فحص اتصال GEE» للمحاولة مجدداً.'
        : err instanceof Error
          ? `تعذر الاتصال بـ /api/gee/status: ${err.message}`
          : 'تعذر الاتصال بمسار /api/gee/status.';
      setStatusError(msg);
      setExtractMessage({ type: 'error', text: msg });
    } finally {
      window.clearTimeout(timer);
      if (statusAbortRef.current === controller) {
        setStatusLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void checkGeeStatus();
    return () => {
      statusAbortRef.current?.abort();
    };
  }, [checkGeeStatus]);

  const handleApplyMapBounds = () => {
    if (!mapBounds) return;
    // Clamp span <= 0.44° around center to satisfy the 0.45° GEE 10m resolution limit
    const cLon = (mapBounds.minLon + mapBounds.maxLon) / 2;
    const cLat = (mapBounds.minLat + mapBounds.maxLat) / 2;
    const halfLon = Math.min(0.22, (mapBounds.maxLon - mapBounds.minLon) / 2);
    const halfLat = Math.min(0.22, (mapBounds.maxLat - mapBounds.minLat) / 2);
    updateDraft({
      minLon: Number(Math.max(23.1, cLon - halfLon).toFixed(4)),
      maxLon: Number(Math.min(36.9, cLon + halfLon).toFixed(4)),
      minLat: Number(Math.max(20.1, cLat - halfLat).toFixed(4)),
      maxLat: Number(Math.min(32.9, cLat + halfLat).toFixed(4)),
    });
  };

  const handleRunGeeExtraction = async () => {
    setExtracting(true);
    setExtractMessage(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 95000);
    try {
      const resp = await fetch('/api/gee/extract-dunes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minLon, minLat, maxLon, maxLat, startYear, endYear }),
        signal: controller.signal,
      });
      const parsedResp = await parseApiJsonResponse<{
        configured?: boolean;
        status?: GeeStatusResponse;
        error?: string;
        features?: unknown[];
      }>(resp, '/api/gee/extract-dunes');

      const data = parsedResp.data;

      if (resp.status === 503 || data?.configured === false) {
        if (data?.status) setGeeStatus(data.status);
        setExtractMessage({
          type: 'unconfigured',
          text:
            data?.error ||
            'اتصال Google Earth Engine API غير مهيأ حالياً في بيئة الخادم. لم يتم توليد أي بيانات فضائية وهمية.',
          missingVars: data?.status?.missingVars ?? geeStatus?.missingVars,
        });
        return;
      }

      if (!parsedResp.ok || !data) {
        setExtractMessage({
          type: 'error',
          text:
            parsedResp.errorMessage ||
            `تعذر إتمام الاستخراج الآلي (HTTP ${resp.status}).`,
        });
        return;
      }

      const parsed = parseGeoJSONToDuneSites(JSON.stringify(data));
      if (parsed.sites.length === 0) {
        setExtractMessage({
          type: 'error',
          text: 'اتصل الخادم بـ Google Earth Engine لكن لم يتم رصد مضلعات كثبان نشطة مطابقة للعتبة الطيفية في هذا النطاق.',
        });
        return;
      }

      onAddGeeSites(parsed.sites);
      setExtractMessage({
        type: 'success',
        text: `تم استخراج ${parsed.sites.length} مضلع كثبان من Google Earth Engine (${startYear}–${endYear}) وإدراجها بعلامة GEE Satellite Extraction.`,
      });
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      setExtractMessage({
        type: 'error',
        text: isAbort
          ? 'انتهت مهلة اتصال Google Earth Engine (95 ثانية). يمكنك إعادة المحاولة أو تقليص النطاق الجغرافي.'
          : err instanceof Error
            ? err.message
            : 'تعذر الاتصال بمسار /api/gee/extract-dunes.',
      });
    } finally {
      window.clearTimeout(timer);
      setExtracting(false);
    }
  };

  const openEpochEditor = (item: SiteWithAnalysis) => {
    const latest = item.analysis.targetEpoch;
    setEditingSiteId(item.site.id);
    setReadingYear(Math.max(latest.year + 1, 2025));
    setReadingLat(Number((latest.lat - 0.00012).toFixed(6)));
    setReadingLon(Number((latest.lon + 0.00004).toFixed(6)));
    setReadingHeight(latest.crestHeightM);
    setReadingUncertainty(Math.min(latest.uncertaintyM, 5));
    setReadingSensor(
      item.site.sourceTier === 'gee_extraction'
        ? 'Sentinel-2 SR Update'
        : 'Field DGPS / High-Res Satellite Verification'
    );
    setReadingNote('تحديث قراءة زمنية جديدة لقياس التقدم التراكمي نحو الهدف.');
  };

  const handleSaveEpochUpdate = (siteId: string) => {
    onUpdateEpochReading(siteId, {
      year: readingYear,
      lat: readingLat,
      lon: readingLon,
      crestHeightM: readingHeight,
      uncertaintyM: readingUncertainty,
      sensorSource: readingSensor,
      morphologyNoteAr: readingNote,
    });
    setEditingSiteId(null);
  };

  const sortedMonitored = [...monitoredItems].sort((a, b) => {
    const rank = (p?: MonitoringPriority, tier?: string) =>
      p === 'critical' || tier === 'manual_threat' ? 0 : p === 'high' ? 1 : 2;
    const diff =
      rank(a.site.priority, a.site.sourceTier) - rank(b.site.priority, b.site.sourceTier);
    if (diff !== 0) return diff;
    return a.analysis.risk.distanceM - b.analysis.risk.distanceM;
  });

  const criticalCount = monitoredItems.filter(
    (i) => i.site.priority === 'critical' || i.site.sourceTier === 'manual_threat'
  ).length;
  const geeCount = monitoredItems.filter(
    (i) => i.site.sourceTier === 'gee_extraction'
  ).length;

  const handleResetGeeOnly = () => {
    if (geeCount === 0) return;
    const removedCount = geeCount;
    onClearGeeSites();
    setExtractMessage({
      type: 'success',
      text: `تم مسح ${removedCount} مضلعاً مستخرجاً من GEE من القائمة والخريطة مع الإبقاء الكامل على الكثبان الحرجة المرسومة يدوياً (Priority Watch).`,
    });
  };

  const corridorWind = useMemo(() => {
    if (regionalWinds.length === 0) return null;
    const cLat = (minLat + maxLat) / 2;
    const cLon = (minLon + maxLon) / 2;
    let best: RegionalWindSnapshot | null = null;
    let bestD = Infinity;
    for (const r of regionalWinds) {
      const d = (r.lat - cLat) ** 2 + (r.lon - cLon) ** 2;
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    if (!best) return null;
    const point = resolveWindPointForHorizon(best.forecast, windTimeMode, windSlotIndex);
    return { region: best, point };
  }, [regionalWinds, minLat, maxLat, minLon, maxLon, windTimeMode, windSlotIndex]);

  const handleExportUnifiedGeoJSON = () => {
    const geo = exportSitesToGeoJSON(
      sortedMonitored.map((m) => m.site),
      baselineYear,
      targetYear
    );
    const blob = new Blob([geo], { type: 'application/geo+json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egypt-unified-monitoring-gee-priority-${baselineYear}-${targetYear}.geojson`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportUnifiedKML = () => {
    const kml = exportSitesToKML(
      sortedMonitored.map((m) => m.site),
      baselineYear,
      targetYear,
      'لوحة المراقبة الموحدة — مستخرجات GEE والكثبان الحرجة'
    );
    const blob = new Blob([kml], {
      type: 'application/vnd.google-earth.kml+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egypt-unified-monitoring-gee-priority-${baselineYear}-${targetYear}.kml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportUnifiedCSV = () => {
    const csv = exportFilteredReportToCSV(
      sortedMonitored.map((m) => m.site),
      baselineYear,
      targetYear
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egypt-unified-monitoring-gee-priority-${baselineYear}-${targetYear}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-6">
      {/* 1. Google Earth Engine Automated Extraction Panel */}
      <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#252F42] pb-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Satellite className="w-4 h-4 text-sky-400" />
              <span>المراقبة الفضائية الآلية عبر Google Earth Engine API</span>
            </h2>
            <p className="text-xs text-slate-400">
              استخراج مضلعات الكثبان النشطة عبر دمج أطياف Sentinel-2 L2A مع نموذج الارتفاع والانحدار Copernicus DEM GLO-30 ضمن نطاق جغرافي داخل مصر.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {statusLoading ? (
              <span className="text-slate-400">فحص حالة اتصال GEE...</span>
            ) : statusError && !geeStatus ? (
              <span data-testid="gee-connection-status" className="text-rose-400">
                ✕ تعذر فحص حالة اتصال GEE
              </span>
            ) : geeStatus?.configured ? (
              <span data-testid="gee-connection-status" className="text-emerald-400">
                ● متصل (<span dir="ltr" className="font-mono">{geeStatus.projectId}</span>)
              </span>
            ) : (
              <span data-testid="gee-connection-status" className="text-amber-400">
                ▲ غير مفعّل (يتطلب بيانات اعتماد GEE في الخادم)
              </span>
            )}
            {!statusLoading && statusError && (
              <button
                type="button"
                data-testid="retry-gee-status-btn"
                onClick={() => void checkGeeStatus()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#181F2D] border border-amber-500/40 rounded text-amber-200 hover:border-amber-400 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>إعادة فحص اتصال GEE</span>
              </button>
            )}
          </div>
        </div>

        {/* Honest GEE Readiness & Missing Env Vars Notice */}
        {!statusLoading && geeStatus && !geeStatus.configured && (
          <div
            data-testid="gee-unconfigured-banner"
            className="p-3.5 bg-[#0B0E14] border border-amber-500/40 rounded text-xs space-y-2"
          >
            <div className="font-semibold text-amber-300">
              حالة الربط بـ Google Earth Engine: غير مهيأ بعد (لا يتم توليد بيانات وهمية)
            </div>
            <p className="text-slate-300 leading-relaxed">{geeStatus.messageAr}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-cyan-300">
              <span className="text-slate-400">المتغيرات المطلوبة في بيئة الخادم (Secrets / .env):</span>
              {geeStatus.missingVars.map((v) => (
                <span key={v} dir="ltr" className="font-mono">
                  {v}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Presets & BBox Controls */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400">نطاقات سريعة داخل مصر:</span>
          {EGYPT_BBOX_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                updateDraft({
                  minLon: p.minLon,
                  minLat: p.minLat,
                  maxLon: p.maxLon,
                  maxLat: p.maxLat,
                });
              }}
              className="px-2.5 py-1 bg-[#181F2D] border border-[#2A364C] rounded text-slate-300 hover:border-sky-400/50 transition-colors"
            >
              {p.labelAr}
            </button>
          ))}
          {mapBounds && (
            <button
              type="button"
              onClick={handleApplyMapBounds}
              className="px-2.5 py-1 bg-[#181F2D] border border-cyan-500/40 rounded text-cyan-300 hover:border-cyan-400 transition-colors"
            >
              استخدام حدود الخريطة الحالية
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end text-xs">
          <div className="space-y-1">
            <label htmlFor="gee-min-lon" className="block text-[11px] text-slate-400">
              أدنى طول (minLon)
            </label>
            <input
              id="gee-min-lon"
              type="number"
              step="0.01"
              value={minLon}
              onChange={(e) => setMinLon(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded font-mono text-slate-200"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="gee-min-lat" className="block text-[11px] text-slate-400">
              أدنى عرض (minLat)
            </label>
            <input
              id="gee-min-lat"
              type="number"
              step="0.01"
              value={minLat}
              onChange={(e) => setMinLat(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded font-mono text-slate-200"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="gee-max-lon" className="block text-[11px] text-slate-400">
              أقصى طول (maxLon)
            </label>
            <input
              id="gee-max-lon"
              type="number"
              step="0.01"
              value={maxLon}
              onChange={(e) => setMaxLon(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded font-mono text-slate-200"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="gee-max-lat" className="block text-[11px] text-slate-400">
              أقصى عرض (maxLat)
            </label>
            <input
              id="gee-max-lat"
              type="number"
              step="0.01"
              value={maxLat}
              onChange={(e) => setMaxLat(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded font-mono text-slate-200"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="gee-start-year" className="block text-[11px] text-slate-400">
              سنة البداية
            </label>
            <input
              id="gee-start-year"
              type="number"
              min="2015"
              max="2025"
              value={startYear}
              onChange={(e) => setStartYear(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded font-mono text-amber-300"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="gee-end-year" className="block text-[11px] text-slate-400">
              سنة النهاية
            </label>
            <input
              id="gee-end-year"
              type="number"
              min="2016"
              max="2026"
              value={endYear}
              onChange={(e) => setEndYear(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded font-mono text-amber-300"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleRunGeeExtraction}
              disabled={extracting}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold bg-sky-500 text-slate-950 rounded hover:bg-sky-400 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {extracting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Satellite className="w-3.5 h-3.5" />
              )}
              <span>{extracting ? 'استخراج...' : 'استخراج من GEE'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetGeeOnly}
              disabled={geeCount === 0 || extracting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-300 bg-[#181F2D] border border-rose-500/35 rounded hover:border-rose-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>مسح مستخرجات GEE ({geeCount})</span>
            </button>
          </div>
          <span className="text-[11px] text-slate-400">
            يُدمج كل استخراج جديد مع النتائج السابقة لتجميع أقاليم متعددة (مثل الخارجة + الداخلة + الفرافرة) دون مسح تلقائي.
          </span>
        </div>

        {/* Supporting Regional Wind Context (Subordinate to GEE Extraction) */}
        {corridorWind && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E2738] text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <Wind className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span className="text-slate-300">
                الرياح الداعمة في نطاق {corridorWind.region.regionNameAr}:
              </span>
              {corridorWind.point ? (
                <span className="text-teal-300">
                  <span dir="ltr" className="font-mono tabular-nums">
                    {corridorWind.point.speedMs.toFixed(1)} m/s
                  </span>{' '}
                  · قادم من{' '}
                  <span dir="ltr" className="font-mono tabular-nums">
                    {Math.round(corridorWind.point.fromDeg)}°
                  </span>{' '}
                  ({corridorWind.point.fromCompassAr}) ← متجه إلى{' '}
                  <span dir="ltr" className="font-mono tabular-nums">
                    {Math.round(corridorWind.point.towardDeg)}°
                  </span>{' '}
                  ({corridorWind.point.towardCompassAr})
                </span>
              ) : (
                <span className="text-amber-300">
                  {corridorWind.region.forecast.errorAr || 'بيانات الرياح الحية غير متاحة حالياً'}
                </span>
              )}
            </div>
            {corridorWind.point && (
              <span className="text-[10px] text-slate-500">
                {corridorWind.point.labelAr} · مؤشر جوي داعم
              </span>
            )}
          </div>
        )}

        {extractMessage && (
          <div
            data-testid="gee-extract-feedback"
            className={`flex items-start gap-2 p-3 rounded border text-xs ${
              extractMessage.type === 'success'
                ? 'bg-sky-500/10 border-sky-500/40 text-sky-300'
                : extractMessage.type === 'unconfigured'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                  : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div>{extractMessage.text}</div>
              {extractMessage.missingVars && extractMessage.missingVars.length > 0 && (
                <div className="text-[11px] text-slate-300">
                  المطلوب:{' '}
                  <span dir="ltr" className="font-mono">
                    {extractMessage.missingVars.join(' · ')}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 2. Unified Operations Board: GEE Extracted + Critical Threat Watch */}
      <div className="bg-[#121722] border border-[#252F42] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#252F42] flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              لوحة المراقبة الموحدة: الكثبان الحرجة (Priority Watch) + مستخرجات GEE
            </h2>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
              <span className="text-rose-300">
                كثبان حرجة بأولوية قصوى:{' '}
                <span dir="ltr" className="font-mono tabular-nums">{criticalCount}</span>
              </span>
              <span>·</span>
              <span className="text-sky-300">
                مستخرجات GEE الفضائية:{' '}
                <span dir="ltr" className="font-mono tabular-nums">{geeCount}</span>
              </span>
              <span>·</span>
              <span>
                إجمالي سجل المراقبة الموحد:{' '}
                <span dir="ltr" className="font-mono tabular-nums">{sortedMonitored.length}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onStartDrawOnMap('polygon')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-rose-500 text-white rounded hover:bg-rose-400 transition-colors whitespace-nowrap"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>رسم كثيب مهدِّد على الخريطة</span>
            </button>
            <button
              type="button"
              onClick={handleExportUnifiedGeoJSON}
              disabled={sortedMonitored.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-300 bg-[#181F2D] border border-amber-500/40 rounded hover:border-amber-400 disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير الكل GeoJSON</span>
            </button>
            <button
              type="button"
              onClick={handleExportUnifiedKML}
              disabled={sortedMonitored.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-[#181F2D] border border-emerald-500/40 rounded hover:border-emerald-400 disabled:opacity-40 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>تصدير KML</span>
            </button>
            <button
              type="button"
              onClick={handleExportUnifiedCSV}
              disabled={sortedMonitored.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-300 bg-[#181F2D] border border-[#2A364C] rounded hover:border-cyan-400/50 disabled:opacity-40 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>تصدير الكل CSV</span>
            </button>
          </div>
        </div>

        {sortedMonitored.length === 0 ? (
          <div className="p-8 text-center space-y-3 text-xs text-slate-400">
            <div>
              لا توجد حالياً كثبان مهدِّدة مرسومة يدوياً أو مستخرجات فضائية من GEE في سجل المراقبة الموحد.
            </div>
            <div>
              يمكنك رسم كثيب مهدِّد مباشرة فوق صورة القمر الصناعي أو تشغيل استخراج Google Earth Engine أعلاه.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#0B0E14] text-slate-400 border-b border-[#252F42]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">الكثيب والمصدر والأولوية</th>
                  <th className="py-2.5 px-3 font-medium">الزحف والسمت</th>
                  <th className="py-2.5 px-3 font-medium">الهدف المهدَّد والمسافة</th>
                  <th className="py-2.5 px-3 font-medium">وقت التداخل المتوقع</th>
                  <th className="py-2.5 px-4 font-medium">إجراءات المتابعة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2535]">
                {sortedMonitored.map((item) => {
                  const { site, analysis } = item;
                  const isCritical = site.priority === 'critical';
                  const isEditing = editingSiteId === site.id;
                  return (
                    <React.Fragment key={site.id}>
                      <tr className={isCritical ? 'bg-rose-500/5 hover:bg-rose-500/10' : 'hover:bg-[#171E2C]'}>
                        <td className="py-3 px-4 space-y-1">
                          <div className="font-semibold text-slate-100">{site.nameAr}</div>
                          <div className="flex flex-wrap items-center gap-2">
                            <PriorityBadge priority={site.priority} />
                            <SourceTierLabel tier={analysis.effectiveSourceTier} />
                          </div>
                          <div className="text-[11px] text-slate-500">
                            آخر رصد:{' '}
                            <span dir="ltr" className="font-mono tabular-nums">
                              {analysis.targetEpoch.year}
                            </span>{' '}
                            ·{' '}
                            <span dir="ltr" className="font-mono tabular-nums">
                              {site.epochs.length}
                            </span>{' '}
                            حقب زمنية
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div dir="ltr" className="font-mono text-amber-300 text-right tabular-nums">
                            {analysis.interval.annualRateMYr.toFixed(2)} ±{' '}
                            {analysis.interval.rateUncertaintyMYr.toFixed(2)} m/yr
                          </div>
                          <div dir="ltr" className="font-mono text-cyan-300 text-right tabular-nums text-[11px]">
                            {analysis.interval.azimuthDeg.toFixed(1)}° · Δ{analysis.interval.displacementM.toFixed(1)} m
                          </div>
                          {(() => {
                            const regSnap =
                              regionalWinds.find((rw) => rw.regionId === site.region) ??
                              regionalWinds[0];
                            const regPt = resolveWindPointForHorizon(
                              regSnap?.forecast,
                              windTimeMode,
                              windSlotIndex
                            );
                            if (!regPt) return null;
                            const sup = computeWindDriftSupport(
                              regPt.speedMs,
                              regPt.fromDeg,
                              analysis.interval.azimuthDeg,
                              regPt.gustsMs
                            );
                            return (
                              <div className="text-[10px] text-teal-300/90 mt-0.5">
                                دعم الرياح:{' '}
                                <span dir="ltr" className="font-mono tabular-nums">
                                  {sup.driftSupportScore}%
                                </span>{' '}
                                · متجه إلى{' '}
                                <span dir="ltr" className="font-mono tabular-nums">
                                  {Math.round(sup.windTowardDeg)}°
                                </span>{' '}
                                (
                                <span dir="ltr" className="font-mono tabular-nums">
                                  Δθ {sup.alignmentDeltaDeg}°
                                </span>
                                )
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-3 px-3 space-y-0.5">
                          <div className="text-slate-200 font-medium">{site.nearestInfra.nameAr}</div>
                          <div dir="ltr" className="font-mono text-slate-300 text-right tabular-nums">
                            {analysis.risk.distanceM} ± {analysis.risk.distanceUncertaintyM} m ·{' '}
                            {analysis.risk.bearingToInfraDeg}°
                          </div>
                        </td>
                        <td className="py-3 px-3 space-y-0.5 whitespace-nowrap">
                          <RiskLevelLabel level={analysis.risk.level} labelAr={analysis.risk.labelAr} />
                          <div dir="ltr" className="font-mono text-amber-300 text-right tabular-nums">
                            {analysis.risk.estimatedYearsToImpact !== null
                              ? `~${analysis.risk.estimatedYearsToImpact} ± ${analysis.risk.timeToImpactUncertaintyYr} yr`
                              : 'خارج مسار الاصطدام'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInspectOnMap(site.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 bg-[#181F2D] border border-[#2A364C] rounded text-cyan-300 hover:border-cyan-400"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>على الخريطة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isEditing ? setEditingSiteId(null) : openEpochEditor(item)
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 bg-[#181F2D] border border-amber-500/40 rounded text-amber-300 hover:border-amber-400"
                            >
                              <CalendarPlus className="w-3 h-3" />
                              <span>تحديث القراءة الزمنية</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onTogglePriority(site.id)}
                              className={`inline-flex items-center gap-1 px-2 py-1 bg-[#181F2D] border rounded ${
                                isCritical
                                  ? 'border-rose-500/50 text-rose-300'
                                  : 'border-[#2A364C] text-slate-300'
                              }`}
                            >
                              <Flag className="w-3 h-3" />
                              <span>{isCritical ? 'إلغاء الحرج' : 'تثبيت كحرج'}</span>
                            </button>
                            {site.sourceTier !== 'curated_seed' &&
                              site.sourceTier !== 'literature_reference' && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveMonitoredSite(site.id)}
                                  aria-label={`حذف ${site.nameAr}`}
                                  className="p-1.5 bg-[#181F2D] border border-[#2A364C] rounded text-rose-400 hover:border-rose-400"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>

                      {isEditing && (
                        <tr className="bg-[#0B0E14]">
                          <td colSpan={5} className="p-4 border-t border-amber-500/30">
                            <div className="space-y-3">
                              <div className="text-xs font-semibold text-amber-300">
                                إضافة/تحديث قراءة زمنية جديدة للموقع: {site.nameAr}
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
                                <div className="space-y-1">
                                  <label className="block text-[11px] text-slate-400">السنة</label>
                                  <input
                                    type="number"
                                    value={readingYear}
                                    onChange={(e) => setReadingYear(Number(e.target.value))}
                                    className="w-full px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-amber-300"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-[11px] text-slate-400">خط العرض (Lat)</label>
                                  <input
                                    type="number"
                                    step="0.00001"
                                    value={readingLat}
                                    onChange={(e) => setReadingLat(Number(e.target.value))}
                                    className="w-full px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-slate-200"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-[11px] text-slate-400">خط الطول (Lon)</label>
                                  <input
                                    type="number"
                                    step="0.00001"
                                    value={readingLon}
                                    onChange={(e) => setReadingLon(Number(e.target.value))}
                                    className="w-full px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-slate-200"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-[11px] text-slate-400">ارتفاع القمة (m)</label>
                                  <input
                                    type="number"
                                    step="0.1"
                                    value={readingHeight}
                                    onChange={(e) => setReadingHeight(Number(e.target.value))}
                                    className="w-full px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-slate-200"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-[11px] text-slate-400">هامش الخطأ (±m)</label>
                                  <input
                                    type="number"
                                    step="0.5"
                                    value={readingUncertainty}
                                    onChange={(e) => setReadingUncertainty(Number(e.target.value))}
                                    className="w-full px-2 py-1 bg-[#121722] border border-[#252F42] rounded font-mono text-slate-200"
                                  />
                                </div>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSaveEpochUpdate(site.id)}
                                    className="flex-1 px-2.5 py-1 font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400"
                                  >
                                    حفظ القراءة
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingSiteId(null)}
                                    className="px-2 py-1 bg-[#181F2D] text-slate-300 border border-[#2A364C] rounded"
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <input
                                  type="text"
                                  value={readingSensor}
                                  onChange={(e) => setReadingSensor(e.target.value)}
                                  placeholder="مصدر القراءة / المستشعر"
                                  className="w-full px-2.5 py-1 bg-[#121722] border border-[#252F42] rounded text-slate-300"
                                />
                                <input
                                  type="text"
                                  value={readingNote}
                                  onChange={(e) => setReadingNote(e.target.value)}
                                  placeholder="ملاحظة التغير المورفولوجي"
                                  className="w-full px-2.5 py-1 bg-[#121722] border border-[#252F42] rounded text-slate-300"
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
