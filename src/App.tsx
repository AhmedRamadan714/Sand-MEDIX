import React, { Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  DESERT_HIGHWAYS,
  EGYPT_DUNE_SITES,
  EGYPT_OASES,
  MORPHOLOGY_TYPES,
  REGIONS,
} from './data/egyptDunes';
import { DuneMorphology, DuneSite, MonitoringPriority, RegionId, RiskLevel } from './types/dune';
import {
  appendEpochReadingToSite,
  computeSiteAnalysis,
  exportFilteredReportToCSV,
  exportSitesToGeoJSON,
  exportSitesToKML,
  persistMonitoredSitesToStorage,
  sanitizeMonitoredSites,
} from './utils/geomorphology';
import {
  HazardTargetAsset,
  HazardTargetType,
  findNearbyTargetPresets,
  transitionHazardModeState,
} from './utils/observatoryAnalytics';
import {
  BasemapMode,
  ObservatoryTab,
  parseObservatoryUrlState,
  serializeObservatoryUrlState,
} from './utils/urlState';
import {
  AnalystPersistedState,
  GeePanelDraftState,
  LoaderDraftState,
  MapLayerPrefs,
  getSafeLocalStorage,
  loadImportedSitesFromSession,
  loadWorkspaceSession,
  saveImportedSitesToSession,
  saveWorkspaceSession,
} from './utils/sessionPersistence';
import { lazyWithRetry } from './utils/lazyWithRetry';
import type { MapBoundsBox } from './components/EgyptDuneMap';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { SiteInspector } from './components/SiteInspector';
import { PriorityBadge, RiskLevelLabel, SourceTierLabel } from './components/DataTierText';
import { useWindTelemetry } from './hooks/useWindTelemetry';
import { AlertTriangle, Download, FileSpreadsheet, FileText, Globe, Loader2, X } from 'lucide-react';

const EgyptDuneMap = lazyWithRetry(() =>
  import('./components/EgyptDuneMap').then((m) => ({ default: m.EgyptDuneMap }))
);
const TimelineAnalytics = lazyWithRetry(() =>
  import('./components/TimelineAnalytics').then((m) => ({ default: m.TimelineAnalytics }))
);
const DatasetLoader = lazyWithRetry(() =>
  import('./components/DatasetLoader').then((m) => ({ default: m.DatasetLoader }))
);
const GeminiAnalyst = lazyWithRetry(() =>
  import('./components/GeminiAnalyst').then((m) => ({ default: m.GeminiAnalyst }))
);
const GeeAndPriorityPanel = lazyWithRetry(() =>
  import('./components/GeeAndPriorityPanel').then((m) => ({ default: m.GeeAndPriorityPanel }))
);

function LazyViewFallback({
  labelAr,
  heightClass = 'h-64',
}: {
  labelAr: string;
  heightClass?: string;
}) {
  const [slowLoad, setSlowLoad] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlowLoad(true), 7000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      className={`${heightClass} bg-[#121722] border border-[#252F42] rounded-lg flex flex-col items-center justify-center gap-3 p-4 text-xs text-slate-300 text-center`}
    >
      <div className="flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
        <span>{labelAr}</span>
      </div>
      {slowLoad && (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-400">
            استغرق تحميل هذه الوحدة وقتاً أطول من المعتاد.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-3 py-1.5 text-[11px] font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400 transition-colors"
          >
            إعادة تحميل الصفحة
          </button>
        </div>
      )}
    </div>
  );
}

type ActiveTab = ObservatoryTab;

const MONITORED_STORAGE_KEY = 'egypt-dune-monitored-sites-v1';

function loadPersistedMonitoredSites(): DuneSite[] {
  try {
    const ls = getSafeLocalStorage();
    if (!ls) return [];
    const raw = ls.getItem(MONITORED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeMonitoredSites(parsed);
  } catch {
    return [];
  }
}

function readInitialUrlState() {
  if (typeof window === 'undefined') return {};
  try {
    return parseObservatoryUrlState(window.location.search);
  } catch {
    return {};
  }
}

export default function App() {
  const [initialUrlState] = useState(readInitialUrlState);
  const [initialWorkspaceSession] = useState(loadWorkspaceSession);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialUrlState.tab ?? 'map');
  const [seedSites, setSeedSites] = useState<DuneSite[]>(EGYPT_DUNE_SITES);
  const [importedSites, setImportedSites] = useState<DuneSite[]>(loadImportedSitesFromSession);
  const [monitoredSites, setMonitoredSites] = useState<DuneSite[]>(loadPersistedMonitoredSites);

  const [regionFilter, setRegionFilter] = useState<RegionId | 'all'>(
    initialUrlState.region ?? initialWorkspaceSession.regionFilter
  );
  const [morphologyFilter, setMorphologyFilter] = useState<DuneMorphology | 'all'>(
    initialUrlState.morph ?? initialWorkspaceSession.morphologyFilter
  );
  const [minRateFilter, setMinRateFilter] = useState<number>(
    initialUrlState.minRate ?? initialWorkspaceSession.minRateFilter
  );
  const [riskFilter, setRiskFilter] = useState<RiskLevel | 'all'>(
    initialUrlState.risk ?? initialWorkspaceSession.riskFilter
  );

  const [basemap, setBasemap] = useState<BasemapMode>(
    initialUrlState.basemap ?? initialWorkspaceSession.basemap
  );
  const [layerPrefs, setLayerPrefs] = useState<MapLayerPrefs>(initialWorkspaceSession.layers);
  const [analystState, setAnalystState] = useState<AnalystPersistedState>(
    initialWorkspaceSession.analyst
  );
  const [loaderDraft, setLoaderDraft] = useState<LoaderDraftState>(initialWorkspaceSession.loader);
  const [geeDraft, setGeeDraft] = useState<GeePanelDraftState>(initialWorkspaceSession.gee);

  const [baselineYear, setBaselineYear] = useState<number>(initialUrlState.from ?? 1984);
  const [targetYear, setTargetYear] = useState<number>(initialUrlState.to ?? 2024);

  const [mapBounds, setMapBounds] = useState<MapBoundsBox | null>(null);
  const [requestedDrawMode, setRequestedDrawMode] = useState<'polygon' | 'linestring' | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ siteId: string; nonce: number } | null>(null);
  const [viewport, setViewport] = useState<{ lat?: number; lng?: number; z?: number }>({
    lat: initialUrlState.lat,
    lng: initialUrlState.lng,
    z: initialUrlState.z,
  });

  const [hazardMode, dispatchHazard] = useReducer(transitionHazardModeState, {
    hazardToolActive: false,
    hazardTarget: null,
  });
  const { hazardToolActive, hazardTarget } = hazardMode;
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [docxDownloading, setDocxDownloading] = useState(false);
  const [docxError, setDocxError] = useState<string | null>(null);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__DUNE_APP_MOUNTED__ = true;
    }
  }, []);

  const initialMapCenter = useMemo(
    () =>
      viewport.lat !== undefined && viewport.lng !== undefined
        ? { lat: viewport.lat, lng: viewport.lng }
        : null,
    [viewport.lat, viewport.lng]
  );
  const initialMapZoom = viewport.z ?? null;

  useEffect(() => {
    const safeStorage = getSafeLocalStorage();
    if (!safeStorage) return;
    const res = persistMonitoredSitesToStorage(
      MONITORED_STORAGE_KEY,
      monitoredSites,
      safeStorage
    );
    if (!res.ok) {
      setStorageWarning(res.warningMessageAr);
    } else {
      setStorageWarning(null);
    }
  }, [monitoredSites]);

  useEffect(() => {
    saveImportedSitesToSession(importedSites);
  }, [importedSites]);

  useEffect(() => {
    saveWorkspaceSession({
      basemap,
      layers: layerPrefs,
      regionFilter,
      morphologyFilter,
      minRateFilter,
      riskFilter,
      analyst: analystState,
      loader: loaderDraft,
      gee: geeDraft,
    });
  }, [
    basemap,
    layerPrefs,
    regionFilter,
    morphologyFilter,
    minRateFilter,
    riskFilter,
    analystState,
    loaderDraft,
    geeDraft,
  ]);

  const allSites = useMemo(() => {
    const combined = [...monitoredSites, ...importedSites, ...seedSites];
    return combined.sort((a, b) => {
      const rank = (s: DuneSite) =>
        s.priority === 'critical' || s.sourceTier === 'manual_threat'
          ? 0
          : s.priority === 'high'
            ? 1
            : s.sourceTier === 'gee_extraction'
              ? 2
              : 3;
      return rank(a) - rank(b);
    });
  }, [monitoredSites, importedSites, seedSites]);

  const analyzedSites = useMemo(() => {
    return allSites.map((site) => ({
      site,
      analysis: computeSiteAnalysis(site, baselineYear, targetYear),
    }));
  }, [allSites, baselineYear, targetYear]);

  const filteredItems = useMemo(() => {
    return analyzedSites.filter(({ site, analysis }) => {
      if (regionFilter !== 'all' && site.region !== regionFilter) return false;
      if (morphologyFilter !== 'all' && site.morphology !== morphologyFilter) return false;
      if (analysis.interval.annualRateMYr < minRateFilter) return false;
      if (riskFilter !== 'all' && analysis.risk.level !== riskFilter) return false;
      return true;
    });
  }, [analyzedSites, regionFilter, morphologyFilter, minRateFilter, riskFilter]);

  const unifiedMonitorItems = useMemo(() => {
    return analyzedSites.filter(
      ({ site }) =>
        site.sourceTier === 'gee_extraction' ||
        site.sourceTier === 'manual_threat' ||
        site.priority === 'critical' ||
        site.priority === 'high'
    );
  }, [analyzedSites]);

  const [selectedSiteId, setSelectedSiteId] = useState<string>(
    initialUrlState.site ?? EGYPT_DUNE_SITES[0].id
  );

  const activeSelected = useMemo(() => {
    return (
      filteredItems.find((i) => i.site.id === selectedSiteId) ??
      analyzedSites.find((i) => i.site.id === selectedSiteId) ??
      filteredItems[0] ??
      analyzedSites[0]
    );
  }, [filteredItems, analyzedSites, selectedSiteId]);

  const hasGeeSites = useMemo(
    () =>
      monitoredSites.some((s) => s.sourceTier === 'gee_extraction') ||
      importedSites.some((s) => s.sourceTier === 'gee_extraction'),
    [monitoredSites, importedSites]
  );

  const nearbyTargetPresets = useMemo(() => {
    if (!activeSelected) return [];
    return findNearbyTargetPresets(
      activeSelected.analysis.targetEpoch.lat,
      activeSelected.analysis.targetEpoch.lon,
      EGYPT_OASES,
      DESERT_HIGHWAYS,
      4
    );
  }, [activeSelected]);

  const resolvedSiteId = activeSelected?.site.id ?? selectedSiteId;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const qs = serializeObservatoryUrlState(
        {
          tab: activeTab,
          region: regionFilter,
          morph: morphologyFilter,
          minRate: minRateFilter,
          risk: riskFilter,
          basemap,
          site: resolvedSiteId,
          from: baselineYear,
          to: targetYear,
          lat: viewport.lat,
          lng: viewport.lng,
          z: viewport.z,
        },
        window.location.search
      );
      const nextUrl = `${window.location.pathname}${qs}${window.location.hash}`;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextUrl !== currentUrl) {
        window.history.replaceState(null, '', nextUrl);
      }
    } catch {
      // Ignore history API restrictions
    }
  }, [
    activeTab,
    regionFilter,
    morphologyFilter,
    minRateFilter,
    riskFilter,
    basemap,
    resolvedSiteId,
    baselineYear,
    targetYear,
    viewport,
  ]);

  const handleViewportChange = useCallback((lat: number, lng: number, z: number) => {
    setViewport((prev) =>
      prev.lat === lat && prev.lng === lng && prev.z === z ? prev : { lat, lng, z }
    );
  }, []);

  const handleSelectSite = useCallback((id: string) => {
    setSelectedSiteId(id);
  }, []);

  const handleClearRequestedDrawMode = useCallback(() => {
    setRequestedDrawMode(null);
  }, []);

  const handleToggleHazardTool = useCallback(() => {
    dispatchHazard({ type: 'toggle_tool' });
  }, []);

  const handleStartHazardPick = useCallback(() => {
    dispatchHazard({ type: 'start_pick' });
  }, []);

  const handleCancelHazardMode = useCallback(() => {
    dispatchHazard({ type: 'cancel_or_clear' });
  }, []);

  const handlePickHazardTarget = useCallback(
    (
      lat: number,
      lon: number,
      assetMeta?: { nameAr: string; nameEn?: string; type: HazardTargetType }
    ) => {
      dispatchHazard({
        type: 'pick_target',
        target: {
          id: `custom-${Date.now()}`,
          nameAr:
            assetMeta?.nameAr ??
            `نقطة/منشأة محددة (\u2066${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E\u2069)`,
          nameEn:
            assetMeta?.nameEn ??
            `Picked Target (${lat.toFixed(3)}N, ${lon.toFixed(3)}E)`,
          type: assetMeta?.type ?? 'custom',
          lat,
          lon,
          source: 'map_click',
        },
      });
    },
    []
  );

  const handleSelectHazardTarget = useCallback((target: HazardTargetAsset | null) => {
    dispatchHazard({ type: 'select_preset', target });
  }, []);

  const handleSwitchTab = useCallback((nextTab: ActiveTab) => {
    if (nextTab !== 'map') {
      dispatchHazard({ type: 'cancel_picking_only' });
    }
    setActiveTab(nextTab);
  }, []);

  const handleInspectSiteOnMap = useCallback(
    (id: string) => {
      dispatchHazard({ type: 'cancel_picking_only' });
      setSelectedSiteId(id);
      const targetItem = analyzedSites.find((item) => item.site.id === id);
      if (targetItem) {
        if (regionFilter !== 'all' && targetItem.site.region !== regionFilter) {
          setRegionFilter('all');
        }
        if (morphologyFilter !== 'all' && targetItem.site.morphology !== morphologyFilter) {
          setMorphologyFilter('all');
        }
        if (targetItem.analysis.interval.annualRateMYr < minRateFilter) {
          setMinRateFilter(0);
        }
        if (riskFilter !== 'all' && targetItem.analysis.risk.level !== riskFilter) {
          setRiskFilter('all');
        }
        const targetZoom = targetItem.site.geometry?.type === 'LineString' ? 13 : 14;
        setViewport((prev) => ({
          lat: Number(targetItem.analysis.targetEpoch.lat.toFixed(4)),
          lng: Number(targetItem.analysis.targetEpoch.lon.toFixed(4)),
          z: Math.max(prev.z ?? 6, targetZoom),
        }));
      }
      setFocusRequest({ siteId: id, nonce: Date.now() + Math.random() });
      setActiveTab('map');
      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          const el = mapSectionRef.current;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          if (rect.top < 64 || rect.top > window.innerHeight * 0.6) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }
    },
    [analyzedSites, regionFilter, morphologyFilter, minRateFilter, riskFilter]
  );

  const wind = useWindTelemetry(
    activeSelected?.analysis.targetEpoch.lat,
    activeSelected?.analysis.targetEpoch.lon
  );

  const handleSaveManualThreat = (site: DuneSite) => {
    setMonitoredSites((prev) => [site, ...prev]);
    setSelectedSiteId(site.id);
  };

  const handleAddGeeSites = (sites: DuneSite[]) => {
    setMonitoredSites((prev) => {
      const map = new Map(prev.map((s) => [s.id, s]));
      sites.forEach((s) => map.set(s.id, s));
      return Array.from(map.values());
    });
    if (sites[0]) setSelectedSiteId(sites[0].id);
  };

  const handleUpdateEpochReading = (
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
  ) => {
    const updater = (list: DuneSite[]) =>
      list.map((s) => (s.id === siteId ? appendEpochReadingToSite(s, reading) : s));
    setMonitoredSites(updater);
    setImportedSites(updater);
    setSeedSites(updater);
    if (reading.year > targetYear) {
      setTargetYear(reading.year);
    }
  };

  const handleTogglePriority = (siteId: string) => {
    const toggle = (list: DuneSite[]): DuneSite[] =>
      list.map((s) => {
        if (s.id !== siteId) return s;
        const nextPriority: MonitoringPriority =
          s.priority === 'critical' ? 'normal' : 'critical';
        return { ...s, priority: nextPriority };
      });
    setMonitoredSites(toggle);
    setImportedSites(toggle);
    setSeedSites(toggle);
  };

  const handleRemoveMonitoredSite = (siteId: string) => {
    setMonitoredSites((prev) => prev.filter((s) => s.id !== siteId));
    setImportedSites((prev) => prev.filter((s) => s.id !== siteId));
  };

  const handleClearGeeSites = () => {
    const remainingMonitored = monitoredSites.filter((s) => s.sourceTier !== 'gee_extraction');
    const remainingImported = importedSites.filter((s) => s.sourceTier !== 'gee_extraction');
    setMonitoredSites(remainingMonitored);
    setImportedSites(remainingImported);
    const wasSelectedGee = allSites.some(
      (s) => s.id === selectedSiteId && s.sourceTier === 'gee_extraction'
    );
    if (wasSelectedGee) {
      const nextSite = remainingMonitored[0] ?? remainingImported[0] ?? seedSites[0];
      if (nextSite) setSelectedSiteId(nextSite.id);
    }
  };

  const handleExportGeoJSON = () => {
    const sitesToExport = filteredItems.map((i) => i.site);
    const geojson = exportSitesToGeoJSON(sitesToExport, baselineYear, targetYear);
    const blob = new Blob([geojson], { type: 'application/geo+json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egypt-dunes-filtered-${baselineYear}-${targetYear}.geojson`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportKML = () => {
    const sitesToExport = filteredItems.map((i) => i.site);
    const kml = exportSitesToKML(sitesToExport, baselineYear, targetYear);
    const blob = new Blob([kml], {
      type: 'application/vnd.google-earth.kml+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egypt-dunes-filtered-${baselineYear}-${targetYear}.kml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportReportCSV = () => {
    const sitesToExport = filteredItems.map((i) => i.site);
    const csv = exportFilteredReportToCSV(sitesToExport, baselineYear, targetYear);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egypt-dunes-report-${baselineYear}-${targetYear}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadDocxReport = async () => {
    setDocxDownloading(true);
    setDocxError(null);
    try {
      const response = await fetch('/api/report/docx');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'تقرير_مرصد_الكثبان_الرملية_في_مصر.docx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setDocxError('تعذر تنزيل التقرير الأكاديمي (.docx) حالياً. تحقق من اتصال الخادم ثم أعد المحاولة.');
    } finally {
      setDocxDownloading(false);
    }
  };

  const resetFilters = useCallback(() => {
    setRegionFilter('all');
    setMorphologyFilter('all');
    setMinRateFilter(0);
    setRiskFilter('all');
  }, []);

  const handleQuickReset = useCallback(() => {
    resetFilters();
    dispatchHazard({ type: 'quick_reset' });
    setViewport({ lat: 27.3, lng: 29.8, z: 6 });
  }, [resetFilters]);

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 flex flex-col overflow-x-clip">
      {/* Top Bar Contract: 3 zones separated by gap-8 on desktop, cleanly stacked nav on mobile */}
      <header className="sticky top-0 z-[1100] bg-[#0B0E14]/98 backdrop-blur-md border-b border-[#252F42]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 lg:py-3.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 lg:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              handleSwitchTab('map');
            }}
            className="order-1 text-sm sm:text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
          >
            مرصد الكثبان الرملية · مصر
          </a>

          {/* Zone 2: 5 concise single-line nav links (wrap cleanly on narrow mobile viewports without clipping) */}
          <nav
            aria-label="التنقل الرئيسي"
            className="order-3 lg:order-2 w-full lg:w-auto min-w-0 flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-2 sm:gap-5 text-xs sm:text-sm font-medium pt-2 lg:pt-0 border-t border-[#1E2738] lg:border-t-0"
          >
            <button
              type="button"
              onClick={() => handleSwitchTab('map')}
              className={`pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'map'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              الخريطة والفحص
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('monitor')}
              className={`pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'monitor'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              المراقبة و GEE ({unifiedMonitorItems.length})
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('timeline')}
              className={`pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'timeline'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              السجل الزمني
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('loader')}
              className={`pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'loader'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              محمل البيانات
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('analyst')}
              className={`pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analyst'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              محلل الجيومورفولوجيا
            </button>
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="order-2 lg:order-3 shrink-0">
            <button
              type="button"
              onClick={handleExportGeoJSON}
              disabled={filteredItems.length === 0}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير GeoJSON ({filteredItems.length})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main id="top" className="flex-1 max-w-[1440px] w-full min-w-0 mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-6">
        {/* Scientific Context Sub-header (outside header contract) */}
        <section className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2738] pb-4">
          <div className="space-y-1 max-w-3xl">
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-100 text-balance">
              مرصد الكثبان الرملية وحركتها في مصر (Egypt Sand Dune &amp; Migration Observatory)
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              تصنيف مورفولوجي وحساب معدلات الزحف السنوي (m/yr) والانحراف السمتي (°) عبر بحر الرمال الأعظم، الفرافرة، ممرات الخارجة والداخلة، سيوة، شرق العوينات وتوشكى، غرب النيل ووادي النطرون، وشمال سيناء — وفق إحداثيات WGS84 / UTM.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <span>
              المواقع النشطة:{' '}
              <span dir="ltr" className="font-mono tabular-nums text-slate-200">
                {filteredItems.length}/{allSites.length}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              الفترة:{' '}
              <span dir="ltr" className="font-mono tabular-nums text-slate-200">
                {baselineYear} → {targetYear}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span className={monitoredSites.length > 0 ? 'text-rose-300' : 'text-cyan-400'}>
              {monitoredSites.length > 0 ? (
                <>
                  <span dir="ltr" className="font-mono tabular-nums">
                    {monitoredSites.length}
                  </span>{' '}
                  سجل مراقبة حرج/GEE
                </>
              ) : importedSites.length > 0 ? (
                <>
                  <span dir="ltr" className="font-mono tabular-nums">
                    {importedSites.length}
                  </span>{' '}
                  موقع مضاف
                </>
              ) : (
                'خط أساس مرجعي'
              )}
            </span>
          </div>
        </section>

        {storageWarning && (
          <div
            role="alert"
            data-testid="storage-quota-warning"
            className="bg-amber-950/50 border border-amber-500/50 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-amber-300">
                  تنبيه سعة التخزين المحلية في المتصفح
                </div>
                <p className="text-amber-100/90 leading-relaxed">{storageWarning}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportGeoJSON}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-500 text-slate-950 font-semibold rounded hover:bg-amber-400 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير GeoJSON</span>
              </button>
              <button
                type="button"
                onClick={handleExportKML}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#181F2D] border border-amber-500/40 text-amber-200 rounded hover:border-amber-400 transition-colors"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>تصدير KML</span>
              </button>
              <button
                type="button"
                aria-label="إغلاق تنبيه التخزين"
                onClick={() => setStorageWarning(null)}
                className="p-1.5 text-amber-300/80 hover:text-amber-100 rounded transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Global Workspace Filter Toolbar (visible on map & timeline views) */}
        {(activeTab === 'map' || activeTab === 'timeline') && (
          <section
            aria-label="أدوات التصفية الجيومكانية"
            className="bg-[#121722] border border-[#252F42] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div className="space-y-1">
              <label htmlFor="filter-region" className="block text-[11px] text-slate-400">
                الإقليم الرملي (Region)
              </label>
              <select
                id="filter-region"
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value as RegionId | 'all')}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="all">جميع الأقاليم السبعة ({REGIONS.length})</option>
                {REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-morphology" className="block text-[11px] text-slate-400">
                النوع المورفولوجي (Dune Type)
              </label>
              <select
                id="filter-morphology"
                value={morphologyFilter}
                onChange={(e) => setMorphologyFilter(e.target.value as DuneMorphology | 'all')}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="all">كل الأشكال المورفولوجية</option>
                {MORPHOLOGY_TYPES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nameAr} ({m.nameEn})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-speed" className="block text-[11px] text-slate-400">
                الحد الأدنى لمعدل الزحف (m/yr)
              </label>
              <select
                id="filter-speed"
                value={minRateFilter}
                onChange={(e) => setMinRateFilter(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value={0}>الكل (≥ 0 m/yr)</option>
                <option value={5}>متوسط فأعلى (≥ 5 m/yr)</option>
                <option value={9}>سريع (≥ 9 m/yr)</option>
                <option value={12}>شديد السرعة (≥ 12 m/yr)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-risk" className="block text-[11px] text-slate-400">
                خطورة القرب من الطرق والواحات
              </label>
              <select
                id="filter-risk"
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value as RiskLevel | 'all')}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="all">جميع مستويات المخاطر</option>
                <option value="critical">حرج — تداخل وشيك</option>
                <option value="high">مرتفع — زحف متجه</option>
                <option value="moderate">متوسط — نطاق مراقبة</option>
                <option value="low">منخفض — مسافة آمنة</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="quick-epoch" className="block text-[11px] text-slate-400">
                الحقبة الزمنية السريعة
              </label>
              <select
                id="quick-epoch"
                value={`${baselineYear}-${targetYear}`}
                onChange={(e) => {
                  const [b, t] = e.target.value.split('-').map(Number);
                  setBaselineYear(b);
                  setTargetYear(t);
                }}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="1984-2024">1984 → 2024 (40y)</option>
                <option value="1995-2024">1995 → 2024 (29y)</option>
                <option value="2005-2024">2005 → 2024 (19y)</option>
                <option value="2015-2024">2015 → 2024 (Sentinel-2)</option>
                <option value="2015-2035">2015 → 2035 (إسقاط منمذج)</option>
              </select>
            </div>

            <div>
              <button
                type="button"
                onClick={resetFilters}
                className="w-full px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-500/50 transition-colors whitespace-nowrap"
              >
                إعادة ضبط الفلاتر
              </button>
            </div>
          </section>
        )}

        {/* View 1: Interactive Map & Inspector */}
        {activeTab === 'map' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-7 space-y-5">
              <div ref={mapSectionRef} className="scroll-mt-20">
                <AppErrorBoundary
                  compact
                  titleAr="تعذر تحميل محرك الخريطة الفضائية في هذه الجلسة"
                >
                  <Suspense
                    fallback={
                      <LazyViewFallback
                        labelAr="جاري تحميل محرك الخريطة الفضائية..."
                        heightClass="h-[440px] sm:h-[520px] lg:h-[620px]"
                      />
                    }
                  >
                    <EgyptDuneMap
                      items={filteredItems}
                      selectedSiteId={activeSelected?.site.id ?? ''}
                      onSelectSite={handleSelectSite}
                      activeRegionFilter={regionFilter}
                      baselineYear={baselineYear}
                      targetYear={targetYear}
                      regionalWinds={wind.regionalWinds}
                      selectedSiteWind={wind.activeSiteWindPoint}
                      selectedSiteWindForecast={wind.siteWindForecast}
                      windTimeMode={wind.windTimeMode}
                      windSlotIndex={wind.windSlotIndex}
                      windLoading={wind.siteWindLoading}
                      windError={wind.regionalError}
                      onChangeWindTimeMode={wind.setWindTimeMode}
                      onChangeWindSlotIndex={wind.setWindSlotIndex}
                      onRetryWind={wind.refreshWind}
                      onSaveManualThreat={handleSaveManualThreat}
                      requestedDrawMode={requestedDrawMode}
                      onClearRequestedDrawMode={handleClearRequestedDrawMode}
                      onMapBoundsChange={setMapBounds}
                      initialCenter={initialMapCenter}
                      initialZoom={initialMapZoom}
                      onViewportChange={handleViewportChange}
                      basemap={basemap}
                      onChangeBasemap={setBasemap}
                      layerPrefs={layerPrefs}
                      onChangeLayerPrefs={setLayerPrefs}
                      focusRequest={focusRequest}
                      hazardTarget={hazardTarget}
                      hazardToolActive={hazardToolActive}
                      onToggleHazardTool={handleToggleHazardTool}
                      onStartHazardPick={handleStartHazardPick}
                      onCancelHazardMode={handleCancelHazardMode}
                      onPickHazardTarget={handlePickHazardTarget}
                      onQuickReset={handleQuickReset}
                      hasGeeSites={hasGeeSites}
                      onClearGeeSites={handleClearGeeSites}
                    />
                  </Suspense>
                </AppErrorBoundary>
              </div>

              {/* Filtered Sites Index Table */}
              <div className="bg-[#121722] border border-[#252F42] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[#252F42] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">
                      سجل المواقع المطابقة للتصفية ({filteredItems.length})
                    </h2>
                    <span className="text-[11px] text-slate-400">
                      انقر على أي موقع لفحص مساره المتري وملف التطور الزمني والتداخل مع البنية التحتية
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportGeoJSON}
                      disabled={filteredItems.length === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-300 bg-[#181F2D] border border-amber-500/40 rounded hover:border-amber-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تصدير GeoJSON المفلتر ({filteredItems.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportKML}
                      disabled={filteredItems.length === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-300 bg-[#181F2D] border border-emerald-500/40 rounded hover:border-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>تصدير KML ({filteredItems.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportReportCSV}
                      disabled={filteredItems.length === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-cyan-300 bg-[#181F2D] border border-[#2A364C] rounded hover:border-cyan-400/50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>تصدير تقرير (CSV)</span>
                    </button>
                    <button
                      type="button"
                      data-testid="download-docx-report-btn"
                      onClick={handleDownloadDocxReport}
                      disabled={docxDownloading}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-400/60 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      {docxDownloading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-amber-300" />
                      )}
                      <span>التقرير الأكاديمي (.docx)</span>
                    </button>
                  </div>
                </div>
                {docxError && (
                  <div className="px-4 py-2 bg-rose-950/40 border-b border-rose-500/30 text-[11px] text-rose-200 flex items-center justify-between gap-2">
                    <span>{docxError}</span>
                    <button
                      type="button"
                      onClick={() => setDocxError(null)}
                      className="text-rose-300 hover:text-rose-100"
                    >
                      إغلاق
                    </button>
                  </div>
                )}

                {filteredItems.length === 0 ? (
                  <div className="p-8 text-center space-y-3 text-xs text-slate-400">
                    <div>لا توجد مواقع تطابق معايير التصفية المحددة حالياً.</div>
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="px-3 py-1.5 text-xs font-medium text-amber-300 bg-[#181F2D] border border-amber-500/40 rounded"
                    >
                      عرض كافة المواقع
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-[#0B0E14] text-slate-400 border-b border-[#252F42]">
                        <tr>
                          <th className="py-2.5 px-2.5 sm:px-3 font-medium">الموقع والإقليم</th>
                          <th className="py-2.5 px-2.5 sm:px-3 font-medium">التصنيف</th>
                          <th className="py-2.5 px-2.5 sm:px-3 font-medium">المعدل (m/yr)</th>
                          <th className="py-2.5 px-2.5 sm:px-3 font-medium">السمت</th>
                          <th className="py-2.5 px-2.5 sm:px-3 font-medium">الخطورة والمصدر</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1D2535]">
                        {filteredItems.map(({ site, analysis }) => {
                          const isSelected = site.id === activeSelected?.site.id;
                          const reg = REGIONS.find((r) => r.id === site.region);
                          const morph = MORPHOLOGY_TYPES.find((m) => m.id === site.morphology);
                          return (
                            <tr
                              key={site.id}
                              data-testid={`site-row-${site.id}`}
                              data-selected={isSelected ? 'true' : 'false'}
                              aria-selected={isSelected}
                              onClick={() => handleInspectSiteOnMap(site.id)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-amber-500/15 border-s-4 border-s-amber-400 ring-1 ring-inset ring-amber-400/35'
                                  : site.priority === 'critical'
                                    ? 'bg-rose-500/5 hover:bg-rose-500/10'
                                    : 'hover:bg-[#171E2C]'
                              }`}
                            >
                              <td className="py-2.5 px-2.5 sm:px-3 min-w-[165px]">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleInspectSiteOnMap(site.id);
                                  }}
                                  className="text-right block w-full focus:outline-none focus-visible:underline"
                                >
                                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-100">
                                    <span>{site.nameAr}</span>
                                    {isSelected && (
                                      <span className="text-[10px] font-semibold text-amber-300">
                                        · محدد
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400">{reg?.nameAr}</div>
                                  {site.priority === 'critical' && (
                                    <div className="mt-0.5">
                                      <PriorityBadge priority={site.priority} />
                                    </div>
                                  )}
                                </button>
                              </td>
                              <td className="py-2.5 px-2.5 sm:px-3 text-slate-300">
                                {morph?.nameAr}
                              </td>
                              <td dir="ltr" className="py-2.5 px-2.5 sm:px-3 font-mono text-amber-300 tabular-nums whitespace-nowrap text-right">
                                {analysis.interval.annualRateMYr.toFixed(2)} ±{' '}
                                {analysis.interval.rateUncertaintyMYr.toFixed(2)}
                              </td>
                              <td dir="ltr" className="py-2.5 px-2.5 sm:px-3 font-mono text-cyan-300 tabular-nums whitespace-nowrap text-right">
                                {analysis.interval.azimuthDeg.toFixed(1)}°
                              </td>
                              <td className="py-2.5 px-2.5 sm:px-3 space-y-1 min-w-[180px]">
                                <div>
                                  <RiskLevelLabel
                                    level={analysis.risk.level}
                                    labelAr={analysis.risk.labelAr}
                                  />
                                </div>
                                <div>
                                  <SourceTierLabel tier={analysis.effectiveSourceTier} />
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="xl:col-span-5">
              {activeSelected && (
                <SiteInspector
                  site={activeSelected.site}
                  analysis={activeSelected.analysis}
                  windForecast={wind.siteWindForecast}
                  activeWindPoint={wind.activeSiteWindPoint}
                  windLoading={wind.siteWindLoading}
                  windTimeMode={wind.windTimeMode}
                  windSlotIndex={wind.windSlotIndex}
                  onChangeWindTimeMode={wind.setWindTimeMode}
                  onChangeWindSlotIndex={wind.setWindSlotIndex}
                  onRefreshWind={wind.refreshWind}
                  onTogglePriority={handleTogglePriority}
                  onUpdateEpochReading={handleUpdateEpochReading}
                  hazardTarget={hazardTarget}
                  hazardToolActive={hazardToolActive}
                  nearbyTargetPresets={nearbyTargetPresets}
                  onToggleHazardTool={handleToggleHazardTool}
                  onStartHazardPick={handleStartHazardPick}
                  onCancelHazardMode={handleCancelHazardMode}
                  onSelectHazardTarget={handleSelectHazardTarget}
                />
              )}
            </div>
          </div>
        )}

        {/* View 2: Unified GEE Automated Extraction & Critical Threat Priority Board */}
        {activeTab === 'monitor' && (
          <AppErrorBoundary compact titleAr="تعذر تحميل لوحة المراقبة الموحدة و GEE">
            <Suspense
              fallback={<LazyViewFallback labelAr="جاري تحميل لوحة المراقبة الموحدة و GEE..." />}
            >
              <GeeAndPriorityPanel
                monitoredItems={unifiedMonitorItems}
                baselineYear={baselineYear}
                targetYear={targetYear}
                mapBounds={mapBounds}
                regionalWinds={wind.regionalWinds}
                windTimeMode={wind.windTimeMode}
                windSlotIndex={wind.windSlotIndex}
                onAddGeeSites={handleAddGeeSites}
                onClearGeeSites={handleClearGeeSites}
                onUpdateEpochReading={handleUpdateEpochReading}
                onTogglePriority={handleTogglePriority}
                onRemoveMonitoredSite={handleRemoveMonitoredSite}
                onInspectOnMap={handleInspectSiteOnMap}
                onStartDrawOnMap={(mode) => {
                  dispatchHazard({ type: 'cancel_or_clear' });
                  setActiveTab('map');
                  setRequestedDrawMode(mode);
                }}
                draftState={geeDraft}
                onChangeDraftState={setGeeDraft}
              />
            </Suspense>
          </AppErrorBoundary>
        )}

        {/* View 3: Historical Timeline & Migration Analytics */}
        {activeTab === 'timeline' && (
          <AppErrorBoundary compact titleAr="تعذر تحميل السجل الزمني والتحليلات">
            <Suspense fallback={<LazyViewFallback labelAr="جاري تحميل السجل الزمني والتحليلات..." />}>
              <TimelineAnalytics
                items={filteredItems.length > 0 ? filteredItems : analyzedSites}
                selectedSiteId={activeSelected?.site.id ?? ''}
                onSelectSite={(id) => setSelectedSiteId(id)}
                baselineYear={baselineYear}
                targetYear={targetYear}
                onChangeBaselineYear={setBaselineYear}
                onChangeTargetYear={setTargetYear}
              />
            </Suspense>
          </AppErrorBoundary>
        )}

        {/* View 4: Verified GeoJSON / CSV Dataset Loader */}
        {activeTab === 'loader' && (
          <AppErrorBoundary compact titleAr="تعذر تحميل أداة استيراد البيانات">
            <Suspense fallback={<LazyViewFallback labelAr="جاري تحميل أداة استيراد البيانات..." />}>
              <DatasetLoader
                importedSites={importedSites}
                onAddImportedSites={(sites) => {
                  setImportedSites((prev) => {
                    const map = new Map(prev.map((s) => [s.id, s]));
                    sites.forEach((s) => map.set(s.id, s));
                    return Array.from(map.values());
                  });
                  if (sites[0]) setSelectedSiteId(sites[0].id);
                }}
                onClearImportedSites={() => setImportedSites([])}
                onInspectSite={handleInspectSiteOnMap}
                draftState={loaderDraft}
                onChangeDraftState={setLoaderDraft}
              />
            </Suspense>
          </AppErrorBoundary>
        )}

        {/* View 5: Server-Side Gemini Geomorphology Analyst */}
        {activeTab === 'analyst' && (
          <AppErrorBoundary compact titleAr="تعذر تحميل محلل الجيومورفولوجيا">
            <Suspense fallback={<LazyViewFallback labelAr="جاري تحميل محلل الجيومورفولوجيا..." />}>
              <GeminiAnalyst
                items={filteredItems.length > 0 ? filteredItems : analyzedSites}
                selectedSiteId={activeSelected?.site.id ?? ''}
                baselineYear={baselineYear}
                targetYear={targetYear}
                persistedState={analystState}
                onChangePersistedState={setAnalystState}
              />
            </Suspense>
          </AppErrorBoundary>
        )}
      </main>

      {/* Clean Scientific Footer (no fake status tickers) */}
      <footer className="border-t border-[#1E2738] mt-10 py-4 px-6 text-xs text-slate-500">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>
            مرصد الكثبان الرملية وحركتها في مصر · نظام الإحداثيات WGS 84 / UTM Zones 35N–36N
          </span>
          <span>
            تنبيه المنهجية: البيانات الافتراضية مرجعية تأسيسية (Curated Seed)؛ الرصد الآلي عبر GEE أو الرسم اليدوي الحرج يوثق في لوحة المراقبة الموحدة.
          </span>
        </div>
      </footer>
    </div>
  );
}

