import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  DESERT_HIGHWAYS,
  EGYPT_OASES,
  MORPHOLOGY_TYPES,
  NILE_DELTA_POLY,
  NILE_VALLEY_PATH,
  QATTARA_POLY,
  REGIONS,
} from '../data/egyptDunes';
import {
  EGYPT_BORDER_GEOJSON,
  validateClosedLonLatRing,
} from '../data/egyptBorder';
import {
  DuneGeometry,
  DuneMorphology,
  DuneSite,
  MonitoringPriority,
  RegionId,
  SiteComputedAnalysis,
} from '../types/dune';
import {
  LocationWindForecast,
  RegionalWindSnapshot,
  WindReadingPoint,
} from '../types/wind';
import { computeWindDriftSupport } from '../utils/wind';
import {
  HazardTargetAsset,
  HazardTargetType,
  assessCustomHazardProximity,
} from '../utils/observatoryAnalytics';
import { resolveWindPointForHorizon, WindTimeMode } from '../hooks/useWindTelemetry';
import {
  assessInfrastructureRisk,
  computeGeometryMetrics,
  geodesicDistanceAndAzimuth,
  latLonToUTM,
  projectPoint,
  shiftDuneGeometry,
} from '../utils/geomorphology';
import {
  REGIONAL_WIND_ANCHORS,
  chooseClearWindSideBearing,
  computeClusteredMarkerVisibility,
  computeRegionalWindArrowKm,
  computeSelectedWindVectorMetrics,
  computeSiteDriftVectorSegment,
  shouldRenderSiteDriftVector,
} from '../utils/mapVectors';
import type { BasemapMode } from '../utils/urlState';
import { DEFAULT_MAP_LAYER_PREFS, type MapLayerPrefs } from '../utils/sessionPersistence';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Layers,
  Crosshair,
  Satellite,
  Map as MapIcon,
  Compass,
  PenTool,
  Spline,
  Undo2,
  Check,
  X,
  Target,
  AlertTriangle,
  Wind,
} from 'lucide-react';

interface SiteWithAnalysis {
  site: DuneSite;
  analysis: SiteComputedAnalysis;
}

export interface MapBoundsBox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

interface EgyptDuneMapProps {
  items: SiteWithAnalysis[];
  selectedSiteId: string;
  onSelectSite: (id: string) => void;
  activeRegionFilter: RegionId | 'all';
  baselineYear: number;
  targetYear: number;
  regionalWinds?: RegionalWindSnapshot[];
  selectedSiteWind?: WindReadingPoint | null;
  selectedSiteWindForecast?: LocationWindForecast | null;
  windTimeMode?: WindTimeMode;
  windSlotIndex?: number;
  windLoading?: boolean;
  windError?: string | null;
  onChangeWindTimeMode?: (mode: WindTimeMode) => void;
  onChangeWindSlotIndex?: (idx: number) => void;
  onRetryWind?: () => void;
  onSaveManualThreat?: (site: DuneSite) => void;
  requestedDrawMode?: 'polygon' | 'linestring' | null;
  onClearRequestedDrawMode?: () => void;
  onMapBoundsChange?: (bounds: MapBoundsBox) => void;
  initialCenter?: { lat: number; lng: number } | null;
  initialZoom?: number | null;
  onViewportChange?: (lat: number, lng: number, zoom: number) => void;
  basemap?: BasemapMode;
  onChangeBasemap?: (mode: BasemapMode) => void;
  layerPrefs?: MapLayerPrefs;
  onChangeLayerPrefs?: (prefs: MapLayerPrefs) => void;
  focusRequest?: { siteId: string; nonce: number } | null;
  hazardTarget?: HazardTargetAsset | null;
  hazardToolActive?: boolean;
  onToggleHazardTool?: () => void;
  onStartHazardPick?: () => void;
  onCancelHazardMode?: () => void;
  onPickHazardTarget?: (
    lat: number,
    lon: number,
    assetMeta?: { nameAr: string; nameEn?: string; type: HazardTargetType }
  ) => void;
  onQuickReset?: () => void;
  hasGeeSites?: boolean;
  onClearGeeSites?: () => void;
}

type DrawShapeMode = 'polygon' | 'linestring' | null;

function inferNearestRegion(lat: number, lon: number): RegionId {
  let best: RegionId = 'kharga_dakhla';
  let bestDist = Infinity;
  for (const r of REGIONS) {
    const cLat = r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length;
    const cLon = r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length;
    const d = (lat - cLat) ** 2 + (lon - cLon) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = r.id;
    }
  }
  return best;
}

function getMorphSvgMarkup(
  morphology: DuneMorphology,
  azimuthDeg: number,
  color: string,
  isSelected: boolean,
  sourceTier: string,
  priority?: MonitoringPriority
): string {
  const isCritical = priority === 'critical' || sourceTier === 'manual_threat';
  const stroke = isSelected
    ? '#FFFFFF'
    : isCritical
      ? '#FB7185'
      : sourceTier === 'gee_extraction'
        ? '#38BDF8'
        : sourceTier === 'verified_import'
          ? '#34D399'
          : sourceTier === 'literature_reference'
            ? '#A78BFA'
            : color;
  const strokeW = isSelected || isCritical ? 2.2 : 1.6;
  const size = isSelected ? 28 : isCritical ? 25 : 22;
  let shape = '';

  if (morphology === 'barchan') {
    shape = `<path d="M 0,-7 C 5,-3 6,3 5,7 C 2,3 -2,3 -5,7 C -6,3 -5,-3 0,-7 Z" fill="${color}" fill-opacity="0.45" stroke="${stroke}" stroke-width="${strokeW}" />`;
  } else if (morphology === 'linear') {
    shape = `<path d="M 0,-10 Q 2.8,-4 0,0 Q -2.8,5 0,10" fill="none" stroke="${stroke}" stroke-width="${strokeW + 0.8}" stroke-linecap="round" />`;
  } else if (morphology === 'star') {
    shape = `<path d="M 0,-8 L 2,-2 L 8,0 L 2,2 L 0,8 L -2,2 L -8,0 L -2,-2 Z" fill="${color}" fill-opacity="0.45" stroke="${stroke}" stroke-width="${strokeW}" />`;
  } else if (morphology === 'transverse') {
    shape = `<path d="M -8,-2 Q -4,-5 0,-2 Q 4,1 8,-2 M -7,3 Q -3.5,0 0,3 Q 3.5,6 7,3" fill="none" stroke="${stroke}" stroke-width="${strokeW + 0.4}" stroke-linecap="round" />`;
  } else {
    shape = `<rect x="-7" y="-5" width="14" height="10" rx="2" fill="${color}" fill-opacity="0.28" stroke="${stroke}" stroke-width="${strokeW}" stroke-dasharray="2 2" />`;
  }

  const ring = isSelected
    ? `<circle cx="0" cy="0" r="12" fill="none" stroke="#F59E0B" stroke-width="1.6" stroke-dasharray="3 2" />`
    : isCritical
      ? `<circle cx="0" cy="0" r="11" fill="none" stroke="#FB7185" stroke-width="1.4" />`
      : '';

  return `<svg width="${size}" height="${size}" viewBox="-14 -14 28 28" style="overflow:visible;filter:drop-shadow(0 1px 3px rgba(0,0,0,0.85))">${ring}<g transform="rotate(${azimuthDeg})">${shape}</g></svg>`;
}

export const EgyptDuneMap: React.FC<EgyptDuneMapProps> = ({
  items,
  selectedSiteId,
  onSelectSite,
  activeRegionFilter,
  baselineYear,
  targetYear,
  regionalWinds = [],
  selectedSiteWind = null,
  selectedSiteWindForecast = null,
  windTimeMode = 'current',
  windSlotIndex = 0,
  windLoading = false,
  windError = null,
  onChangeWindTimeMode,
  onChangeWindSlotIndex,
  onRetryWind,
  onSaveManualThreat,
  requestedDrawMode = null,
  onClearRequestedDrawMode,
  onMapBoundsChange,
  initialCenter = null,
  initialZoom = null,
  onViewportChange,
  basemap: controlledBasemap,
  onChangeBasemap,
  layerPrefs: controlledLayerPrefs,
  onChangeLayerPrefs,
  focusRequest = null,
  hazardTarget = null,
  hazardToolActive = false,
  onToggleHazardTool,
  onStartHazardPick,
  onCancelHazardMode,
  onPickHazardTarget,
  onQuickReset,
  hasGeeSites = false,
  onClearGeeSites,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const satelliteLayerRef = useRef<L.TileLayer | null>(null);
  const osmTopoLayerRef = useRef<L.TileLayer | null>(null);
  const darkTopoLayerRef = useRef<L.TileLayer | null>(null);

  const egyptBorderGroupRef = useRef<L.LayerGroup | null>(null);
  const graticuleGroupRef = useRef<L.LayerGroup | null>(null);
  const regionsGroupRef = useRef<L.LayerGroup | null>(null);
  const infraGroupRef = useRef<L.LayerGroup | null>(null);
  const windGroupRef = useRef<L.LayerGroup | null>(null);
  const dunesGroupRef = useRef<L.LayerGroup | null>(null);
  const hazardGroupRef = useRef<L.LayerGroup | null>(null);
  const drawGroupRef = useRef<L.LayerGroup | null>(null);

  const [internalBasemap, setInternalBasemap] = useState<BasemapMode>('satellite');
  const basemap = controlledBasemap ?? internalBasemap;
  const setBasemap = useCallback(
    (mode: BasemapMode) => {
      if (onChangeBasemap) {
        onChangeBasemap(mode);
      } else {
        setInternalBasemap(mode);
      }
    },
    [onChangeBasemap]
  );

  const [internalLayerPrefs, setInternalLayerPrefs] = useState<MapLayerPrefs>(
    DEFAULT_MAP_LAYER_PREFS
  );
  const activeLayerPrefs = controlledLayerPrefs ?? internalLayerPrefs;
  const updateLayerPref = useCallback(
    (key: keyof MapLayerPrefs, value: boolean | ((prev: boolean) => boolean)) => {
      if (onChangeLayerPrefs) {
        const nextVal =
          typeof value === 'function' ? value(activeLayerPrefs[key]) : value;
        onChangeLayerPrefs({ ...activeLayerPrefs, [key]: nextVal });
      } else {
        setInternalLayerPrefs((prev) => ({
          ...prev,
          [key]: typeof value === 'function' ? value(prev[key]) : value,
        }));
      }
    },
    [onChangeLayerPrefs, activeLayerPrefs]
  );

  const showEgyptBorder = activeLayerPrefs.showEgyptBorder;
  const showGraticule = activeLayerPrefs.showGraticule;
  const showRegions = activeLayerPrefs.showRegions;
  const showInfra = activeLayerPrefs.showInfra;
  const showWindLayer = activeLayerPrefs.showWindLayer;
  const showVectors = activeLayerPrefs.showVectors;
  const showGeometries = activeLayerPrefs.showGeometries;
  const showGeePolygons = activeLayerPrefs.showGeePolygons;
  const showManualPolygons = activeLayerPrefs.showManualPolygons;

  const setShowEgyptBorder = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showEgyptBorder', v);
  const setShowGraticule = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showGraticule', v);
  const setShowRegions = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showRegions', v);
  const setShowInfra = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showInfra', v);
  const setShowWindLayer = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showWindLayer', v);
  const setShowVectors = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showVectors', v);
  const setShowGeometries = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showGeometries', v);
  const setShowGeePolygons = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showGeePolygons', v);
  const setShowManualPolygons = (v: boolean | ((p: boolean) => boolean)) =>
    updateLayerPref('showManualPolygons', v);

  const [zoomLevel, setZoomLevel] = useState<number>(initialZoom ?? 6);
  const [layersOpen, setLayersOpen] = useState(false);
  const [mobileLegendOpen, setMobileLegendOpen] = useState(false);
  const [windHudCollapsed, setWindHudCollapsed] = useState(false);

  const [cursorGeo, setCursorGeo] = useState<{ lat: number; lon: number } | null>(null);
  const [mapInitError, setMapInitError] = useState<string | null>(null);

  // Interactive Threat Drawing & Target Binding State
  const [drawMode, setDrawMode] = useState<DrawShapeMode>(null);
  const [drawPoints, setDrawPoints] = useState<[number, number][]>([]);
  const [draftOpen, setDraftOpen] = useState(false);
  const [pickingTargetOnMap, setPickingTargetOnMap] = useState(false);

  const [threatNameAr, setThreatNameAr] = useState('كثيب مهدِّد محدد يدوياً');
  const [threatMorph, setThreatMorph] = useState<DuneMorphology>('barchan');
  const [threatRegion, setThreatRegion] = useState<RegionId>('kharga_dakhla');
  const [threatRateMYr, setThreatRateMYr] = useState<number>(12.5);
  const [threatAzimuthDeg, setThreatAzimuthDeg] = useState<number>(165);
  const [threatUncertaintyM, setThreatUncertaintyM] = useState<number>(4);
  const [threatPriority, setThreatPriority] = useState<MonitoringPriority>('critical');
  const [targetNameAr, setTargetNameAr] = useState('طريق / بئر واحة مهدد');
  const [targetType, setTargetType] = useState<'highway' | 'oasis_wells' | 'agriculture' | 'railway'>('oasis_wells');
  const [targetLat, setTargetLat] = useState<number>(25.44);
  const [targetLon, setTargetLon] = useState<number>(30.555);
  const [drawError, setDrawError] = useState<string | null>(null);

  const drawModeRef = useRef<DrawShapeMode>(null);
  const pickingTargetRef = useRef<boolean>(false);
  const hazardToolActiveRef = useRef<boolean>(false);
  const initialCenterRef = useRef(initialCenter);
  const initialZoomRef = useRef(initialZoom);
  const onSelectSiteRef = useRef<(id: string) => void>(onSelectSite);
  const onStartHazardPickRef = useRef<(() => void) | undefined>(onStartHazardPick);
  const onPickHazardTargetRef = useRef<
    | ((
        lat: number,
        lon: number,
        assetMeta?: { nameAr: string; nameEn?: string; type: HazardTargetType }
      ) => void)
    | undefined
  >(onPickHazardTarget);
  const onCancelHazardModeRef = useRef<(() => void) | undefined>(onCancelHazardMode);
  const onViewportChangeRef = useRef<((lat: number, lng: number, zoom: number) => void) | undefined>(onViewportChange);
  const onMapBoundsChangeRef = useRef<((bounds: MapBoundsBox) => void) | undefined>(onMapBoundsChange);

  const clearHazardLayersImmediate = useCallback(() => {
    const group = hazardGroupRef.current;
    if (group) {
      group.eachLayer((layer) => {
        const tooltipLayer = layer as L.Layer & {
          closeTooltip?: () => void;
          unbindTooltip?: () => void;
        };
        tooltipLayer.closeTooltip?.();
        tooltipLayer.unbindTooltip?.();
      });
      group.clearLayers();
    }
    const markerPane = mapRef.current?.getPane('markerPane');
    if (markerPane && !drawModeRef.current && !pickingTargetRef.current) {
      markerPane.style.pointerEvents = '';
    }
    if (containerRef.current && !drawModeRef.current && !pickingTargetRef.current) {
      containerRef.current.style.cursor = '';
      containerRef.current.classList.remove('hazard-pick-passthrough', 'cursor-crosshair');
    }
  }, []);

  const cancelDraw = useCallback(() => {
    setDrawMode(null);
    setDrawPoints([]);
    setDraftOpen(false);
    setPickingTargetOnMap(false);
    setDrawError(null);
  }, []);

  useEffect(() => {
    drawModeRef.current = drawMode;
  }, [drawMode]);

  useEffect(() => {
    pickingTargetRef.current = pickingTargetOnMap;
  }, [pickingTargetOnMap]);

  useEffect(() => {
    hazardToolActiveRef.current = hazardToolActive;
  }, [hazardToolActive]);

  useEffect(() => {
    onSelectSiteRef.current = onSelectSite;
  }, [onSelectSite]);

  useEffect(() => {
    onStartHazardPickRef.current = onStartHazardPick;
  }, [onStartHazardPick]);

  useEffect(() => {
    onPickHazardTargetRef.current = onPickHazardTarget;
  }, [onPickHazardTarget]);

  useEffect(() => {
    onCancelHazardModeRef.current = onCancelHazardMode;
  }, [onCancelHazardMode]);

  useEffect(() => {
    onViewportChangeRef.current = onViewportChange;
  }, [onViewportChange]);

  useEffect(() => {
    onMapBoundsChangeRef.current = onMapBoundsChange;
  }, [onMapBoundsChange]);

  useEffect(() => {
    if (requestedDrawMode) {
      if (hazardToolActiveRef.current) {
        clearHazardLayersImmediate();
        onCancelHazardModeRef.current?.();
      }
      setDrawMode(requestedDrawMode);
      setDrawPoints([]);
      setDraftOpen(false);
      setPickingTargetOnMap(false);
      setDrawError(null);
      onClearRequestedDrawMode?.();
    }
  }, [requestedDrawMode, onClearRequestedDrawMode, clearHazardLayersImmediate]);

  const morphColorMap = useMemo(() => {
    const m = new Map<DuneMorphology, string>();
    MORPHOLOGY_TYPES.forEach((t) => m.set(t.id, t.color));
    return m;
  }, []);

  const cursorUtm = useMemo(() => {
    if (!cursorGeo) return null;
    return latLonToUTM(cursorGeo.lat, cursorGeo.lon);
  }, [cursorGeo]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let map: L.Map | null = null;
    let isDisposed = false;
    try {
      const startCenter: [number, number] = initialCenterRef.current
        ? [initialCenterRef.current.lat, initialCenterRef.current.lng]
        : [27.3, 29.8];
      const startZoom = initialZoomRef.current ?? 6;

      map = L.map(containerRef.current, {
        center: startCenter,
        zoom: startZoom,
        minZoom: 5,
        maxZoom: 18,
        zoomControl: false,
        attributionControl: true,
      });

      const esriSat = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 18,
          attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
        }
      );

      const osmTopo = L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
          maxZoom: 19,
          attribution: '© OpenStreetMap contributors',
        }
      );

      const darkTopo = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          maxNativeZoom: 16,
          maxZoom: 19,
          attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors',
        }
      );

      esriSat.addTo(map);
      satelliteLayerRef.current = esriSat;
      osmTopoLayerRef.current = osmTopo;
      darkTopoLayerRef.current = darkTopo;

      const borderPane = map.createPane('egyptBorderPane');
      borderPane.classList.add('leaflet-egypt-border-pane');
      borderPane.style.zIndex = '340';
      borderPane.style.pointerEvents = 'none';

      const regionsPane = map.createPane('regionsPane');
      regionsPane.classList.add('leaflet-regions-pane');
      regionsPane.style.zIndex = '350';
      regionsPane.style.pointerEvents = 'none';

      const dunesGeometryPane = map.createPane('dunesGeometryPane');
      dunesGeometryPane.classList.add('leaflet-dunes-geometry-pane');
      dunesGeometryPane.style.zIndex = '430';
      dunesGeometryPane.style.pointerEvents = 'auto';

      const dunesVectorPane = map.createPane('dunesVectorPane');
      dunesVectorPane.classList.add('leaflet-dunes-vector-pane');
      dunesVectorPane.style.zIndex = '445';
      dunesVectorPane.style.pointerEvents = 'none';

      egyptBorderGroupRef.current = L.layerGroup().addTo(map);
      graticuleGroupRef.current = L.layerGroup().addTo(map);
      regionsGroupRef.current = L.layerGroup().addTo(map);
      infraGroupRef.current = L.layerGroup().addTo(map);
      windGroupRef.current = L.layerGroup().addTo(map);
      dunesGroupRef.current = L.layerGroup().addTo(map);
      hazardGroupRef.current = L.layerGroup().addTo(map);
      drawGroupRef.current = L.layerGroup().addTo(map);

      const emitBoundsAndViewport = () => {
        if (!map || isDisposed) return;
        const b = map.getBounds();
        onMapBoundsChangeRef.current?.({
          minLon: Number(b.getWest().toFixed(4)),
          minLat: Number(b.getSouth().toFixed(4)),
          maxLon: Number(b.getEast().toFixed(4)),
          maxLat: Number(b.getNorth().toFixed(4)),
        });
        const center = map.getCenter();
        onViewportChangeRef.current?.(
          Number(center.lat.toFixed(4)),
          Number(center.lng.toFixed(4)),
          map.getZoom()
        );
      };

      map.on('mousemove', (e: L.LeafletMouseEvent) => {
        if (isDisposed) return;
        setCursorGeo({ lat: e.latlng.lat, lon: e.latlng.lng });
      });
      map.on('mouseout', () => {
        if (!isDisposed) setCursorGeo(null);
      });
      map.on('zoomend', () => {
        if (!map || isDisposed) return;
        setZoomLevel(map.getZoom());
        emitBoundsAndViewport();
      });
      map.on('moveend', emitBoundsAndViewport);

      const handleDrawAndDraftTargetClick = (e: L.LeafletMouseEvent) => {
        if (isDisposed || hazardToolActiveRef.current) return;
        const lat = Number(e.latlng.lat.toFixed(6));
        const lon = Number(e.latlng.lng.toFixed(6));

        if (pickingTargetRef.current) {
          setTargetLat(lat);
          setTargetLon(lon);
          setPickingTargetOnMap(false);
          return;
        }

        if (drawModeRef.current) {
          setDrawPoints((prev) => [...prev, [lon, lat]]);
          setDrawError(null);
        }
      };

      map.on('click', handleDrawAndDraftTargetClick);

      mapRef.current = map;
      emitBoundsAndViewport();

      return () => {
        isDisposed = true;
        try {
          clearHazardLayersImmediate();
          map?.stop();
          map?.off('click', handleDrawAndDraftTargetClick);
          map?.remove();
        } catch {
          // Ignore cleanup errors
        }
        mapRef.current = null;
      };
    } catch (err: unknown) {
      setMapInitError(
        err instanceof Error ? err.message : 'تعذر تهيئة محرك الخريطة في هذا المتصفح.'
      );
      return undefined;
    }
  }, [clearHazardLayersImmediate]);

  const lastFocusNonceRef = useRef<number | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusRequest) return;
    if (lastFocusNonceRef.current === focusRequest.nonce) return;
    const sel = items.find((i) => i.site.id === focusRequest.siteId);
    if (!sel) return;
    lastFocusNonceRef.current = focusRequest.nonce;
    const zoomTarget = sel.site.geometry?.type === 'LineString' ? 13 : 14;
    map.stop();
    map.flyTo([sel.analysis.targetEpoch.lat, sel.analysis.targetEpoch.lon], zoomTarget, {
      duration: 0.75,
    });
  }, [focusRequest, items]);

  // Unified Hazard-Pick / Draw Pointer Passthrough & Escape Exit Lifecycle
  useEffect(() => {
    const map = mapRef.current;
    const isHazardPickActive = Boolean(hazardToolActive && !drawMode && !pickingTargetOnMap);
    const isPickOrDrawActive = Boolean(isHazardPickActive || drawMode || pickingTargetOnMap);
    const hasAnyExitMode = Boolean(
      hazardToolActive || hazardTarget || drawMode || pickingTargetOnMap
    );

    if (containerRef.current) {
      containerRef.current.style.cursor = isPickOrDrawActive ? 'crosshair' : '';
      containerRef.current.classList.toggle('hazard-pick-passthrough', isPickOrDrawActive);
      containerRef.current.classList.toggle('cursor-crosshair', isPickOrDrawActive);
    }
    const markerPane = map?.getPane('markerPane');
    if (markerPane) {
      // Prevent L.Marker <button> elements from swallowing clicks during target-pick / drawing
      markerPane.style.pointerEvents = isPickOrDrawActive ? 'none' : '';
    }

    const handleHazardPickClick = (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lon = Number(e.latlng.lng.toFixed(6));
      onPickHazardTargetRef.current?.(lat, lon);
    };

    const handleEscapeKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (pickingTargetRef.current) {
        setPickingTargetOnMap(false);
        return;
      }
      if (drawModeRef.current) {
        cancelDraw();
        return;
      }
      clearHazardLayersImmediate();
      onCancelHazardModeRef.current?.();
    };

    if (map && isHazardPickActive) {
      map.on('click', handleHazardPickClick);
    }
    if (hasAnyExitMode) {
      window.addEventListener('keydown', handleEscapeKey);
    }

    return () => {
      if (map && isHazardPickActive) {
        map.off('click', handleHazardPickClick);
      }
      if (hasAnyExitMode) {
        window.removeEventListener('keydown', handleEscapeKey);
      }
      if (markerPane) {
        markerPane.style.pointerEvents = '';
      }
      if (containerRef.current) {
        containerRef.current.style.cursor = '';
        containerRef.current.classList.remove('hazard-pick-passthrough', 'cursor-crosshair');
      }
    };
  }, [
    hazardToolActive,
    hazardTarget,
    drawMode,
    pickingTargetOnMap,
    clearHazardLayersImmediate,
    cancelDraw,
  ]);

  // Switch basemap layers smoothly
  useEffect(() => {
    const map = mapRef.current;
    const sat = satelliteLayerRef.current;
    const osm = osmTopoLayerRef.current;
    const dark = darkTopoLayerRef.current;
    if (!map || !sat || !osm || !dark) return;

    [sat, osm, dark].forEach((layer) => {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    });

    const target =
      basemap === 'satellite' ? sat : basemap === 'osm_topo' ? osm : dark;
    target.addTo(map);
    target.bringToBack();
  }, [basemap]);

  // Render live drawing sketch & threatened target link
  useEffect(() => {
    const group = drawGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (drawPoints.length === 0) return;

    const latLngs: L.LatLngTuple[] = drawPoints.map(([lon, lat]) => [lat, lon]);

    if (drawMode === 'polygon' && latLngs.length >= 3) {
      L.polygon(latLngs, {
        color: '#FB7185',
        weight: 2.4,
        dashArray: '5 4',
        fillColor: '#FB7185',
        fillOpacity: 0.25,
        interactive: false,
      }).addTo(group);
    } else if (latLngs.length >= 2) {
      L.polyline(latLngs, {
        color: '#FB7185',
        weight: 2.6,
        dashArray: '5 4',
        interactive: false,
      }).addTo(group);
    }

    drawPoints.forEach(([lon, lat], idx) => {
      L.circleMarker([lat, lon], {
        radius: idx === 0 ? 5.5 : 4,
        color: '#FFFFFF',
        weight: 1.5,
        fillColor: '#FB7185',
        fillOpacity: 0.95,
        interactive: false,
      }).addTo(group);
    });

    if (draftOpen) {
      const cLon = drawPoints.reduce((s, p) => s + p[0], 0) / drawPoints.length;
      const cLat = drawPoints.reduce((s, p) => s + p[1], 0) / drawPoints.length;
      L.polyline(
        [
          [cLat, cLon],
          [targetLat, targetLon],
        ],
        {
          color: '#FBBF24',
          weight: 2,
          dashArray: '4 4',
          interactive: false,
        }
      ).addTo(group);

      L.circleMarker([targetLat, targetLon], {
        radius: 6.5,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#F43F5E',
        fillOpacity: 0.95,
        interactive: false,
      }).addTo(group);
    }
  }, [drawPoints, drawMode, draftOpen, targetLat, targetLon]);

  // Render High-Resolution Egypt National Border (dedicated non-blocking pane across all basemaps)
  useEffect(() => {
    const group = egyptBorderGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showEgyptBorder) return;

    try {
      const outerRing = EGYPT_BORDER_GEOJSON.features[0]?.geometry?.coordinates?.[0];
      if (!outerRing) return;
      const check = validateClosedLonLatRing(outerRing);
      if (!check.valid) return;

      const isLightBasemap = basemap === 'osm_topo';
      const casingColor = isLightBasemap ? '#F8FAFC' : '#090D14';
      const strokeColor = isLightBasemap ? '#1E293B' : '#E2E8F0';
      const baseWeight = zoomLevel <= 8 ? 1.65 : zoomLevel >= 12 ? 1.25 : 1.45;
      const strokeOpacity = zoomLevel >= 12 ? 0.58 : 0.88;

      L.geoJSON(EGYPT_BORDER_GEOJSON as unknown as GeoJSON.GeoJsonObject, {
        pane: 'egyptBorderPane',
        interactive: false,
        style: () => ({
          color: casingColor,
          weight: baseWeight + 1.4,
          opacity: 0.42,
          fill: false,
          lineCap: 'round',
          lineJoin: 'round',
        }),
      }).addTo(group);

      L.geoJSON(EGYPT_BORDER_GEOJSON as unknown as GeoJSON.GeoJsonObject, {
        pane: 'egyptBorderPane',
        interactive: false,
        style: () => ({
          className: 'egypt-national-border-path',
          color: strokeColor,
          weight: baseWeight,
          opacity: strokeOpacity,
          dashArray: '8 4 2 4',
          fill: false,
          lineCap: 'round',
          lineJoin: 'round',
        }),
      }).addTo(group);
    } catch (err) {
      console.warn('Egypt national border overlay skipped safely:', err);
    }
  }, [showEgyptBorder, basemap, zoomLevel]);

  // Render WGS84 / UTM Graticule + internal geographic basins on dark_topo
  useEffect(() => {
    const group = graticuleGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (!showGraticule) return;

    const lonTicks = [25, 27, 29, 30, 31, 33, 35];
    const latTicks = [22, 24, 26, 28, 30, 32];

    lonTicks.forEach((lon) => {
      const isUtmBoundary = lon === 30;
      L.polyline(
        [
          [21.5, lon],
          [32.2, lon],
        ],
        {
          color: isUtmBoundary ? '#06B6D4' : '#64748B',
          weight: isUtmBoundary ? 0.95 : 0.55,
          opacity: isUtmBoundary ? (zoomLevel >= 10 ? 0.28 : 0.48) : zoomLevel >= 10 ? 0.12 : 0.2,
          dashArray: isUtmBoundary ? '6 4' : undefined,
          interactive: false,
        }
      ).addTo(group);

      if (zoomLevel <= 9) {
        const skipDenseNeighborLabel = zoomLevel <= 7 && (lon === 29 || lon === 31);
        if (!skipDenseNeighborLabel) {
          L.marker([31.7, lon], {
            interactive: false,
            icon: L.divIcon({
              className: 'leaflet-graticule-label',
              html: isUtmBoundary ? `30°E (UTM 35N|36N)` : `${lon}°E`,
              iconSize: isUtmBoundary ? [118, 14] : [36, 14],
              iconAnchor: isUtmBoundary ? [59, 7] : [18, 7],
            }),
          }).addTo(group);
        }
      }
    });

    latTicks.forEach((lat) => {
      L.polyline(
        [
          [lat, 24.0],
          [lat, 36.8],
        ],
        {
          color: '#64748B',
          weight: 0.55,
          opacity: zoomLevel >= 10 ? 0.12 : 0.2,
          interactive: false,
        }
      ).addTo(group);

      if (zoomLevel <= 9) {
        L.marker([lat, 24.3], {
          interactive: false,
          icon: L.divIcon({
            className: 'leaflet-graticule-label',
            html: `${lat}°N`,
            iconSize: [42, 14],
            iconAnchor: [21, 7],
          }),
        }).addTo(group);
      }
    });

    const toLatLngs = (pts: [number, number][]): L.LatLngExpression[] =>
      pts.map(([lon, lat]) => [lat, lon]);

    if (basemap === 'dark_topo') {
      L.polygon(toLatLngs(QATTARA_POLY), {
        color: '#334155',
        weight: 0.9,
        dashArray: '3 3',
        fillColor: '#0F172A',
        fillOpacity: 0.25,
        interactive: false,
      }).addTo(group);

      L.polygon(toLatLngs(NILE_DELTA_POLY), {
        color: '#0E7490',
        weight: 1,
        fillColor: '#0E7490',
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(group);

      L.polyline(toLatLngs(NILE_VALLEY_PATH), {
        color: '#0E7490',
        weight: 1.8,
        opacity: 0.65,
        interactive: false,
      }).addTo(group);
    }
  }, [showGraticule, basemap, zoomLevel]);

  // Render Sand Dune Regions (non-blocking regionsPane, zoom <= 8 only so boxes never intercept or clutter local dunes)
  useEffect(() => {
    const group = regionsGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showRegions || zoomLevel > 8) return;

    REGIONS.forEach((reg) => {
      const isActive = activeRegionFilter === 'all' || activeRegionFilter === reg.id;
      const latLngs: L.LatLngExpression[] = reg.polygon.map(([lon, lat]) => [lat, lon]);

      L.polygon(latLngs, {
        pane: 'regionsPane',
        color: reg.color,
        weight: 1.2,
        opacity: isActive ? 0.58 : 0.2,
        dashArray: '5 4',
        fillColor: reg.color,
        fillOpacity: isActive ? 0.05 : 0.01,
        interactive: false,
      }).addTo(group);

      const avgLat = reg.polygon.reduce((s, p) => s + p[1], 0) / reg.polygon.length;
      const avgLon = reg.polygon.reduce((s, p) => s + p[0], 0) / reg.polygon.length;
      L.marker([avgLat, avgLon], {
        pane: 'regionsPane',
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<div style="pointer-events:none;color:${reg.color};opacity:${isActive ? 0.95 : 0.35};font-size:11px;font-weight:600;white-space:nowrap;text-shadow:0 1px 4px #000,0 0 6px #000">${reg.nameAr}</div>`,
          iconSize: [140, 18],
          iconAnchor: [70, 9],
        }),
      }).addTo(group);
    });
  }, [showRegions, activeRegionFilter, zoomLevel]);

  // Render Oases & Desert Highways
  useEffect(() => {
    const group = infraGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showInfra) return;

    DESERT_HIGHWAYS.forEach((road) => {
      const pts: L.LatLngExpression[] = road.coords.map(([lon, lat]) => [lat, lon]);
      L.polyline(pts, {
        color: '#64748B',
        weight: 1.1,
        opacity: 0.45,
        dashArray: '3 4',
        interactive: false,
      }).addTo(group);
    });

    EGYPT_OASES.forEach((oasis) => {
      L.circleMarker([oasis.lat, oasis.lon], {
        radius: 4.5,
        color: '#34D399',
        weight: 1.3,
        fillColor: '#059669',
        fillOpacity: 0.85,
      })
        .bindTooltip(oasis.nameAr, { direction: 'top', className: 'leaflet-dune-tooltip' })
        .on('click', (e) => {
          if (hazardToolActiveRef.current) {
            L.DomEvent.stopPropagation(e);
            onPickHazardTargetRef.current?.(oasis.lat, oasis.lon, {
              nameAr: oasis.nameAr,
              nameEn: oasis.nameEn,
              type: 'oasis_wells',
            });
            return;
          }
          if (pickingTargetRef.current) {
            L.DomEvent.stopPropagation(e);
            setTargetNameAr(oasis.nameAr);
            setTargetType('oasis_wells');
            setTargetLat(Number(oasis.lat.toFixed(6)));
            setTargetLon(Number(oasis.lon.toFixed(6)));
            setPickingTargetOnMap(false);
          }
        })
        .addTo(group);
    });
  }, [showInfra]);

  // Render Full Morphological Geometries, Drift Arrows & De-cluttered Dune Markers
  useEffect(() => {
    const group = dunesGroupRef.current;
    if (!group) return;
    group.clearLayers();

    const visibleItems = items.filter(({ site }) => {
      const isGeeSite = site.sourceTier === 'gee_extraction';
      const isManualSite = site.sourceTier === 'manual_threat' || site.priority === 'critical';
      if (isGeeSite && !showGeePolygons && site.id !== selectedSiteId) return false;
      if (isManualSite && !isGeeSite && !showManualPolygons && site.id !== selectedSiteId) {
        return false;
      }
      return true;
    });

    const markerVisibility = computeClusteredMarkerVisibility(
      visibleItems.map(({ site, analysis }) => ({
        id: site.id,
        lat: analysis.targetEpoch.lat,
        lon: analysis.targetEpoch.lon,
        hasGeometry: Boolean(site.geometry) && showGeometries,
        isSelected: site.id === selectedSiteId,
        isCriticalManual: site.sourceTier === 'manual_threat' || site.priority === 'critical',
      })),
      zoomLevel
    );

    visibleItems.forEach(({ site, analysis }) => {
      const isSelected = site.id === selectedSiteId;
      const color = morphColorMap.get(site.morphology) ?? '#F59E0B';
      const isImported = site.sourceTier === 'verified_import';
      const isLitRef = site.sourceTier === 'literature_reference';
      const isGee = site.sourceTier === 'gee_extraction';
      const isCriticalManual =
        site.sourceTier === 'manual_threat' || site.priority === 'critical';

      const currLat = analysis.targetEpoch.lat;
      const currLon = analysis.targetEpoch.lon;
      const baseLat = analysis.baselineEpoch.lat;
      const baseLon = analysis.baselineEpoch.lon;

      // 1. Render Crisp Polygon / Crest Geometry (light fill so sand features remain legible)
      const allowLayerPoly = isGee
        ? showGeePolygons
        : isCriticalManual
          ? showManualPolygons
          : showGeometries;
      if (showGeometries && allowLayerPoly && site.geometry) {
        const sortedEpochs = [...site.epochs].sort((a, b) => a.year - b.year);
        const latestObs = sortedEpochs[sortedEpochs.length - 1];
        const dLatTarget = currLat - latestObs.lat;
        const dLonTarget = currLon - latestObs.lon;
        const dLatBase = baseLat - latestObs.lat;
        const dLonBase = baseLon - latestObs.lon;

        const targetGeom = shiftDuneGeometry(site.geometry, dLatTarget, dLonTarget);
        const baseGeom =
          baselineYear !== targetYear
            ? shiftDuneGeometry(site.geometry, dLatBase, dLonBase)
            : null;

        const geomStrokeColor = isCriticalManual
          ? '#FB7185'
          : analysis.isModeledProjection
            ? '#38BDF8'
            : isGee
              ? '#38BDF8'
              : isImported
                ? '#34D399'
                : isLitRef
                  ? '#A78BFA'
                  : '#F59E0B';

        if (baseGeom && (isSelected || zoomLevel >= 13)) {
          if (baseGeom.type === 'Polygon') {
            L.polygon(
              baseGeom.coordinates.map((ring) => ring.map(([lon, lat]) => [lat, lon] as L.LatLngTuple)),
              {
                pane: 'dunesVectorPane',
                color: '#22D3EE',
                weight: 1.1,
                dashArray: '4 3',
                fill: false,
                opacity: 0.58,
                interactive: false,
              }
            ).addTo(group);
          } else if (baseGeom.type === 'MultiPolygon') {
            baseGeom.coordinates.forEach((poly) => {
              L.polygon(
                poly.map((ring) => ring.map(([lon, lat]) => [lat, lon] as L.LatLngTuple)),
                {
                  pane: 'dunesVectorPane',
                  color: '#22D3EE',
                  weight: 1.1,
                  dashArray: '4 3',
                  fill: false,
                  opacity: 0.58,
                  interactive: false,
                }
              ).addTo(group);
            });
          } else if (baseGeom.type === 'LineString') {
            L.polyline(
              baseGeom.coordinates.map(([lon, lat]) => [lat, lon] as L.LatLngTuple),
              {
                pane: 'dunesVectorPane',
                color: '#22D3EE',
                weight: 1.4,
                dashArray: '4 3',
                opacity: 0.58,
                interactive: false,
              }
            ).addTo(group);
          }
        }

        const clickHandler = (e: L.LeafletMouseEvent) => {
          if (
            !drawModeRef.current &&
            !pickingTargetRef.current &&
            !hazardToolActiveRef.current
          ) {
            L.DomEvent.stopPropagation(e);
            onSelectSiteRef.current(site.id);
          }
        };
        const geomLabel = `${site.nameAr} · ${site.geometry.geometryLabelAr}`;
        const polyStrokeColor = isSelected ? '#FFFFFF' : geomStrokeColor;
        const polyStrokeWeight = isSelected ? 3.2 : isCriticalManual ? 2.2 : 1.75;
        const polyFillOpacity = isSelected ? 0.24 : isCriticalManual ? 0.14 : 0.1;
        const geomClassName = isSelected
          ? `dune-interactive-geom dune-geom-selected dune-site-${site.id}`
          : `dune-interactive-geom dune-site-${site.id}`;

        if (targetGeom.type === 'Polygon') {
          const polyLayer = L.polygon(
            targetGeom.coordinates.map((ring) => ring.map(([lon, lat]) => [lat, lon] as L.LatLngTuple)),
            {
              pane: 'dunesGeometryPane',
              interactive: true,
              bubblingMouseEvents: false,
              className: geomClassName,
              color: polyStrokeColor,
              weight: polyStrokeWeight,
              opacity: 0.96,
              lineJoin: 'round',
              fillColor: geomStrokeColor,
              fillOpacity: polyFillOpacity,
            }
          )
            .bindTooltip(geomLabel, { sticky: true, className: 'leaflet-dune-tooltip' })
            .on('click', clickHandler)
            .addTo(group);
          if (isSelected) polyLayer.bringToFront();
        } else if (targetGeom.type === 'MultiPolygon') {
          targetGeom.coordinates.forEach((poly) => {
            const multiLayer = L.polygon(
              poly.map((ring) => ring.map(([lon, lat]) => [lat, lon] as L.LatLngTuple)),
              {
                pane: 'dunesGeometryPane',
                interactive: true,
                bubblingMouseEvents: false,
                className: geomClassName,
                color: polyStrokeColor,
                weight: polyStrokeWeight,
                opacity: 0.96,
                lineJoin: 'round',
                fillColor: geomStrokeColor,
                fillOpacity: polyFillOpacity,
              }
            )
              .bindTooltip(geomLabel, { sticky: true, className: 'leaflet-dune-tooltip' })
              .on('click', clickHandler)
              .addTo(group);
            if (isSelected) multiLayer.bringToFront();
          });
        } else if (targetGeom.type === 'LineString') {
          const crestCoords = targetGeom.coordinates.map(
            ([lon, lat]) => [lat, lon] as L.LatLngTuple
          );
          // Invisible wide hit corridor for effortless clicking on linear seif crests
          L.polyline(crestCoords, {
            pane: 'dunesGeometryPane',
            interactive: true,
            bubblingMouseEvents: false,
            className: geomClassName,
            color: geomStrokeColor,
            weight: 14,
            opacity: 0.01,
          })
            .bindTooltip(geomLabel, { sticky: true, className: 'leaflet-dune-tooltip' })
            .on('click', clickHandler)
            .addTo(group);

          const crestLayer = L.polyline(crestCoords, {
            pane: 'dunesGeometryPane',
            interactive: true,
            bubblingMouseEvents: false,
            color: polyStrokeColor,
            weight: isSelected ? 3.8 : isCriticalManual ? 3.0 : 2.3,
            opacity: 0.95,
          })
            .bindTooltip(geomLabel, { sticky: true, className: 'leaflet-dune-tooltip' })
            .on('click', clickHandler)
            .addTo(group);
          if (isSelected) crestLayer.bringToFront();
        }
      }

      // 2. Render Calibrated Directional Drift Vector Arrow (non-blocking dunesVectorPane)
      const hasMeasurableDrift =
        analysis.interval.displacementM >= 0.5 || analysis.interval.annualRateMYr >= 0.05;
      if (
        showVectors &&
        shouldRenderSiteDriftVector({
          zoomLevel,
          isSelected,
          isCriticalManual,
          hasMeasurableDrift,
        })
      ) {
        const vectorColor = isCriticalManual
          ? '#FB7185'
          : analysis.isModeledProjection
            ? '#38BDF8'
            : '#F59E0B';
        const seg = computeSiteDriftVectorSegment({
          baseLat,
          baseLon,
          currLat,
          currLon,
          displacementM: analysis.interval.displacementM,
          annualRateMYr: analysis.interval.annualRateMYr,
          azimuthDeg: analysis.interval.azimuthDeg,
          zoomLevel,
        });

        L.polyline(
          [
            [seg.tailLat, seg.tailLon],
            [seg.tipLat, seg.tipLon],
          ],
          {
            pane: 'dunesVectorPane',
            color: '#0B0E14',
            weight: isSelected ? 4.8 : 3.6,
            dashArray: analysis.isModeledProjection ? '5 4' : undefined,
            opacity: 0.45,
            interactive: false,
          }
        ).addTo(group);

        L.polyline(
          [
            [seg.tailLat, seg.tailLon],
            [seg.tipLat, seg.tipLon],
          ],
          {
            pane: 'dunesVectorPane',
            color: vectorColor,
            weight: isSelected ? 3.0 : 2.2,
            dashArray: analysis.isModeledProjection ? '5 4' : undefined,
            opacity: 0.96,
            interactive: false,
          }
        ).addTo(group);

        const windSideForSite = selectedSiteWind
          ? chooseClearWindSideBearing(
              selectedSiteWind.towardDeg,
              analysis.risk.bearingToInfraDeg
            )
          : 270;
        const driftPillAnchorCss =
          Math.sin((windSideForSite * Math.PI) / 180) < 0 ? 'left:20px' : 'right:20px';

        const driftPillHtml =
          isSelected && zoomLevel >= 9
            ? `<div style="pointer-events:none;position:relative;width:18px;height:18px"><svg width="18" height="18" viewBox="-9 -9 18 18" style="display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.75))"><g transform="rotate(${analysis.interval.azimuthDeg})"><polygon points="0,-8 5.5,5.5 0,2.5 -5.5,5.5" fill="${vectorColor}" stroke="#0B0E14" stroke-width="1.1" /></g></svg><span dir="rtl" style="pointer-events:none;position:absolute;${driftPillAnchorCss};top:50%;transform:translateY(-50%);background:rgba(11,14,20,0.92);border:1px solid rgba(245,158,11,0.6);color:#FBBF24;font-family:IBM Plex Mono,sans-serif;font-size:10px;padding:1px 6px;border-radius:3px;white-space:nowrap">زحف <span dir="ltr">${Math.round(analysis.interval.azimuthDeg)}° · ${analysis.interval.annualRateMYr.toFixed(1)} m/yr</span></span></div>`
            : `<svg width="17" height="17" viewBox="-9 -9 18 18" style="pointer-events:none;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.75))"><g transform="rotate(${analysis.interval.azimuthDeg})"><polygon points="0,-8 5.5,5.5 0,2.5 -5.5,5.5" fill="${vectorColor}" stroke="#0B0E14" stroke-width="1.1" /></g></svg>`;

        L.marker([seg.tipLat, seg.tipLon], {
          pane: 'dunesVectorPane',
          interactive: false,
          icon: L.divIcon({
            className: '',
            html: driftPillHtml,
            iconSize: isSelected && zoomLevel >= 9 ? [18, 18] : [17, 17],
            iconAnchor: isSelected && zoomLevel >= 9 ? [9, 9] : [8.5, 8.5],
          }),
        }).addTo(group);
      }

      // 2b. Render Infrastructure Exposure Link for Selected or Critical Priority Sites
      if ((isSelected || isCriticalManual) && showInfra) {
        const infraColor =
          analysis.risk.level === 'critical' || isCriticalManual
            ? '#FB7185'
            : analysis.risk.level === 'high'
              ? '#FBBF24'
              : '#34D399';

        L.polyline(
          [
            [currLat, currLon],
            [site.nearestInfra.lat, site.nearestInfra.lon],
          ],
          {
            pane: 'dunesVectorPane',
            color: infraColor,
            weight: isSelected ? 2 : 1.4,
            dashArray: '5 4',
            opacity: isSelected ? 0.92 : 0.65,
            interactive: false,
          }
        ).addTo(group);

        const infraTooltip = `
          <div dir="rtl" style="min-width:175px">
            <div style="font-weight:600;color:#F8FAFC">${site.nearestInfra.nameAr}</div>
            <div dir="ltr" style="font-family:IBM Plex Mono,monospace;color:${infraColor};font-size:11px;margin-top:3px;text-align:right">
              ${analysis.risk.distanceM} ± ${analysis.risk.distanceUncertaintyM} m · ${analysis.risk.bearingToInfraDeg}°
            </div>
            ${
              analysis.risk.estimatedYearsToImpact !== null
                ? `<div dir="ltr" style="font-family:IBM Plex Mono,monospace;color:#FBBF24;font-size:11px;text-align:right">Time to Impact: ~${analysis.risk.estimatedYearsToImpact} ± ${analysis.risk.timeToImpactUncertaintyYr} yr</div>`
                : ''
            }
          </div>
        `;

        L.circleMarker([site.nearestInfra.lat, site.nearestInfra.lon], {
          radius: isSelected ? 6 : 4.5,
          color: '#FFFFFF',
          weight: 1.5,
          fillColor: infraColor,
          fillOpacity: 0.95,
        })
          .bindTooltip(infraTooltip, { direction: 'top', className: 'leaflet-dune-tooltip' })
          .on('click', (e) => {
            if (hazardToolActiveRef.current) {
              L.DomEvent.stopPropagation(e);
              onPickHazardTargetRef.current?.(
                site.nearestInfra.lat,
                site.nearestInfra.lon,
                {
                  nameAr: site.nearestInfra.nameAr,
                  nameEn: site.nearestInfra.nameEn,
                  type: site.nearestInfra.type,
                }
              );
              return;
            }
            if (pickingTargetRef.current) {
              L.DomEvent.stopPropagation(e);
              setTargetNameAr(site.nearestInfra.nameAr);
              setTargetType(site.nearestInfra.type);
              setTargetLat(Number(site.nearestInfra.lat.toFixed(6)));
              setTargetLon(Number(site.nearestInfra.lon.toFixed(6)));
              setPickingTargetOnMap(false);
            }
          })
          .addTo(group);
      }

      // 3. Clickable Morphological Site Marker (thinned over dense clusters & hidden over zoomed polygons)
      const markerMode = markerVisibility.get(site.id) ?? 'full';
      if (markerMode !== 'none') {
        const markerIcon = L.divIcon({
          className: '',
          html:
            markerMode === 'dot'
              ? `<button type="button" data-dune-marker-id="${site.id}" aria-label="${site.nameAr} (${analysis.interval.annualRateMYr} m/yr)" style="width:14px;height:14px;background:transparent;border:none;padding:0;cursor:pointer;display:flex;align-items:center;justify-content:center;"><span style="width:9px;height:9px;border-radius:9999px;background:${isGee ? '#38BDF8' : color};border:1.5px solid #0B0E14;opacity:0.94;display:block;box-shadow:0 0 4px rgba(0,0,0,0.8);"></span></button>`
              : `<button type="button" data-dune-marker-id="${site.id}" aria-label="${site.nameAr} (${analysis.interval.annualRateMYr} m/yr)" style="background:transparent;border:none;padding:0;cursor:pointer;display:flex;align-items:center;justify-content:center;">${getMorphSvgMarkup(
                  site.morphology,
                  analysis.interval.azimuthDeg,
                  color,
                  isSelected,
                  site.sourceTier,
                  site.priority
                )}</button>`,
          iconSize: markerMode === 'dot' ? [14, 14] : [28, 28],
          iconAnchor: markerMode === 'dot' ? [7, 7] : [14, 14],
        });

        const tooltipContent = `
          <div dir="rtl" style="min-width:170px">
            <div style="font-weight:600;color:#F8FAFC">${site.nameAr}</div>
            <div style="color:#94A3B8;font-size:11px;margin-top:2px">${site.nameEn}</div>
            <div dir="ltr" style="font-family:IBM Plex Mono,monospace;color:#FBBF24;font-size:11px;margin-top:4px;text-align:right">
              ${analysis.interval.annualRateMYr.toFixed(2)} ± ${analysis.interval.rateUncertaintyMYr.toFixed(2)} m/yr · ${analysis.interval.azimuthDeg.toFixed(1)}°
            </div>
          </div>
        `;

        L.marker([currLat, currLon], {
          icon: markerIcon,
          zIndexOffset: isSelected ? 600 : isCriticalManual ? 400 : 100,
        })
          .bindTooltip(tooltipContent, { direction: 'top', offset: [0, -10], className: 'leaflet-dune-tooltip' })
          .on('click', (e) => {
            if (
              !drawModeRef.current &&
              !pickingTargetRef.current &&
              !hazardToolActiveRef.current
            ) {
              L.DomEvent.stopPropagation(e);
              onSelectSiteRef.current(site.id);
            }
          })
          .addTo(group);
      }
    });
  }, [
    items,
    selectedSiteId,
    morphColorMap,
    showVectors,
    showGeometries,
    showGeePolygons,
    showManualPolygons,
    showInfra,
    zoomLevel,
    baselineYear,
    targetYear,
    selectedSiteWind?.towardDeg,
  ]);

  // Render Live Supporting Wind Layer (Regional Vectors + Selected Site Wind Arrow)
  useEffect(() => {
    const group = windGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showWindLayer) return;

    // 1. Regional Wind Vectors across Egypt's 5 desert corridors (national/regional zoom <= 8 only)
    if (zoomLevel <= 8) {
      regionalWinds.forEach((rw) => {
        const pt = resolveWindPointForHorizon(rw.forecast, windTimeMode, windSlotIndex);
        if (!pt) return;
        const speedStr = pt.speedMs.toFixed(1);
        const anchor = REGIONAL_WIND_ANCHORS[rw.regionId] ?? { lat: rw.lat, lon: rw.lon };
        const arrowLenKm = computeRegionalWindArrowKm(zoomLevel, pt.speedMs);
        const tip = projectPoint(anchor.lat, anchor.lon, arrowLenKm * 1000, pt.towardDeg);

        L.polyline(
          [
            [anchor.lat, anchor.lon],
            [tip.lat, tip.lon],
          ],
          {
            color: '#0B0E14',
            weight: 4.0,
            opacity: 0.4,
            dashArray: '5 4',
            interactive: false,
          }
        ).addTo(group);

        L.polyline(
          [
            [anchor.lat, anchor.lon],
            [tip.lat, tip.lon],
          ],
          {
            color: '#2DD4BF',
            weight: 2.3,
            opacity: 0.92,
            dashArray: '5 4',
            interactive: false,
          }
        ).addTo(group);

        const tooltipHtml = `
          <div dir="rtl" style="min-width:190px">
            <div style="font-weight:600;color:#2DD4BF">رياح ${rw.regionNameAr}</div>
            <div dir="ltr" style="font-family:IBM Plex Mono,monospace;color:#F8FAFC;font-size:11px;margin-top:3px;text-align:right">
              ${speedStr} m/s · ${pt.labelAr}
            </div>
            <div style="color:#CBD5E1;font-size:11px;margin-top:2px">
              قادم من: ${Math.round(pt.fromDeg)}° (${pt.fromCompassAr})
            </div>
            <div style="color:#5EEAD4;font-size:11px">
              متجه إلى: ${Math.round(pt.towardDeg)}° (${pt.towardCompassAr})
            </div>
          </div>
        `;

        L.marker([tip.lat, tip.lon], {
          pane: 'dunesVectorPane',
          interactive: false,
          icon: L.divIcon({
            className: '',
            html: `<div style="pointer-events:none;position:relative;width:16px;height:16px"><svg width="16" height="16" viewBox="-8 -8 16 16" style="display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.75))"><g transform="rotate(${pt.towardDeg})"><polygon points="0,-7 5,5 0,2 -5,5" fill="#2DD4BF" stroke="#0B0E14" stroke-width="1.0" /></g></svg><span dir="ltr" style="pointer-events:none;position:absolute;left:18px;top:50%;transform:translateY(-50%);background:rgba(11,14,20,0.9);border:1px solid rgba(45,212,191,0.5);color:#5EEAD4;font-family:IBM Plex Mono,monospace;font-size:10px;padding:1px 5px;border-radius:3px;white-space:nowrap;direction:ltr">${speedStr} m/s</span></div>`,
            iconSize: [16, 16],
            iconAnchor: [8, 8],
          }),
        }).addTo(group);
      });
    }

    // 2. Selected Site Supporting Wind Vector (distinct clear-flank teal dashed arrow with "رياح إلى" label)
    const selectedItem = items.find((i) => i.site.id === selectedSiteId);
    if (selectedItem && selectedSiteWind) {
      const sLat = selectedItem.analysis.targetEpoch.lat;
      const sLon = selectedItem.analysis.targetEpoch.lon;
      const { offsetM, lengthM } = computeSelectedWindVectorMetrics(
        sLat,
        zoomLevel,
        selectedSiteWind.speedMs
      );
      const sideBearing = chooseClearWindSideBearing(
        selectedSiteWind.towardDeg,
        selectedItem.analysis.risk.bearingToInfraDeg
      );
      const origin = projectPoint(sLat, sLon, offsetM, sideBearing);
      const tip = projectPoint(origin.lat, origin.lon, lengthM, selectedSiteWind.towardDeg);

      L.polyline(
        [
          [origin.lat, origin.lon],
          [tip.lat, tip.lon],
        ],
        {
          color: '#0B0E14',
          weight: 4.4,
          dashArray: '6 4',
          opacity: 0.45,
          interactive: false,
        }
      ).addTo(group);

      L.polyline(
        [
          [origin.lat, origin.lon],
          [tip.lat, tip.lon],
        ],
        {
          color: '#2DD4BF',
          weight: 2.6,
          dashArray: '6 4',
          opacity: 0.96,
          interactive: false,
        }
      ).addTo(group);

      // Origin marker circle distinguishes meteorological wind tail from solid drift arrow
      L.circleMarker([origin.lat, origin.lon], {
        radius: 3.8,
        color: '#2DD4BF',
        weight: 1.8,
        fillColor: '#0B0E14',
        fillOpacity: 1,
        interactive: false,
      }).addTo(group);

      const windTagAnchorCss =
        Math.sin((sideBearing * Math.PI) / 180) < 0 ? 'right:20px' : 'left:20px';
      const windTagHtml =
        zoomLevel >= 9
          ? `<div style="position:relative;width:18px;height:18px"><svg width="18" height="18" viewBox="-9 -9 18 18" style="display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.75))"><g transform="rotate(${selectedSiteWind.towardDeg})"><polygon points="0,-8 5.5,5.5 0,2.5 -5.5,5.5" fill="#2DD4BF" stroke="#0B0E14" stroke-width="1.1" /></g></svg><span dir="rtl" style="position:absolute;${windTagAnchorCss};top:50%;transform:translateY(-50%);background:rgba(11,14,20,0.92);border:1px solid rgba(45,212,191,0.6);color:#5EEAD4;font-family:IBM Plex Mono,sans-serif;font-size:10px;padding:1px 6px;border-radius:3px;white-space:nowrap">رياح إلى <span dir="ltr">${Math.round(selectedSiteWind.towardDeg)}° · ${selectedSiteWind.speedMs.toFixed(1)} m/s</span></span></div>`
          : `<svg width="17" height="17" viewBox="-9 -9 18 18" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,0.75))"><g transform="rotate(${selectedSiteWind.towardDeg})"><polygon points="0,-8 5.5,5.5 0,2.5 -5.5,5.5" fill="#2DD4BF" stroke="#0B0E14" stroke-width="1.1" /></g></svg>`;

      L.marker([tip.lat, tip.lon], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: windTagHtml,
          iconSize: zoomLevel >= 9 ? [18, 18] : [17, 17],
          iconAnchor: zoomLevel >= 9 ? [9, 9] : [8.5, 8.5],
        }),
      }).addTo(group);
    }
  }, [
    showWindLayer,
    regionalWinds,
    selectedSiteWind,
    selectedSiteId,
    items,
    zoomLevel,
    windTimeMode,
    windSlotIndex,
  ]);

  const selectedWindSpeedMs = selectedSiteWind?.speedMs ?? null;
  const selectedWindFromDeg = selectedSiteWind?.fromDeg ?? null;
  const selectedWindGustsMs = selectedSiteWind?.gustsMs ?? null;

  // Render Clean Interactive Threat-Corridor Line ONLY when Hazard Target / Tool is active
  useEffect(() => {
    const group = hazardGroupRef.current;
    if (!group) return;

    group.eachLayer((layer) => {
      const tooltipLayer = layer as L.Layer & {
        closeTooltip?: () => void;
        unbindTooltip?: () => void;
      };
      tooltipLayer.closeTooltip?.();
      tooltipLayer.unbindTooltip?.();
    });
    group.clearLayers();

    const sel = items.find((i) => i.site.id === selectedSiteId);
    if (!sel) return;

    const activeTarget =
      hazardTarget ??
      (hazardToolActive
        ? {
            id: `nearest-${sel.site.id}`,
            nameAr: sel.site.nearestInfra.nameAr,
            nameEn: sel.site.nearestInfra.nameEn,
            type: sel.site.nearestInfra.type,
            lat: sel.site.nearestInfra.lat,
            lon: sel.site.nearestInfra.lon,
            source: 'site_nearest' as const,
          }
        : null);

    if (!activeTarget) return;

    const duneLat = sel.analysis.targetEpoch.lat;
    const duneLon = sel.analysis.targetEpoch.lon;
    const windSupport =
      selectedWindSpeedMs !== null && selectedWindFromDeg !== null
        ? computeWindDriftSupport(
            selectedWindSpeedMs,
            selectedWindFromDeg,
            sel.analysis.interval.azimuthDeg,
            selectedWindGustsMs
          )
        : null;

    const hazard = assessCustomHazardProximity({
      duneLat,
      duneLon,
      duneRateMYr: sel.analysis.interval.annualRateMYr,
      duneAzimuthDeg: sel.analysis.interval.azimuthDeg,
      duneUncertaintyM: sel.analysis.targetEpoch.uncertaintyM,
      duneRateUncertaintyMYr: sel.analysis.interval.rateUncertaintyMYr,
      targetLat: activeTarget.lat,
      targetLon: activeTarget.lon,
      targetNameAr: activeTarget.nameAr,
      targetType: activeTarget.type,
      windSupport,
    });

    const lineColor =
      hazard.riskLevel === 'critical'
        ? '#FB7185'
        : hazard.riskLevel === 'high'
          ? '#F59E0B'
          : hazard.riskLevel === 'moderate'
            ? '#38BDF8'
            : '#34D399';

    // Crisp casing + colored threat trajectory line
    L.polyline(
      [
        [duneLat, duneLon],
        [activeTarget.lat, activeTarget.lon],
      ],
      {
        color: '#0B0E14',
        weight: 5,
        opacity: 0.65,
        interactive: false,
      }
    ).addTo(group);

    L.polyline(
      [
        [duneLat, duneLon],
        [activeTarget.lat, activeTarget.lon],
      ],
      {
        color: lineColor,
        weight: 2.8,
        dashArray: hazard.alignedWithDrift ? undefined : '6 5',
        opacity: 0.96,
        interactive: false,
      }
    ).addTo(group);

    const targetTooltip = `
      <div dir="rtl" style="min-width:190px">
        <div style="font-weight:600;color:#F8FAFC">${hazard.targetNameAr}</div>
        <div dir="ltr" style="font-family:IBM Plex Mono,monospace;color:${lineColor};font-size:11px;margin-top:3px;text-align:right">
          ${hazard.distanceM.toLocaleString('en-US')} ± ${hazard.distanceUncertaintyM} m · Δθ ${hazard.relativeAngleDeg}°
        </div>
        <div style="color:#FBBF24;font-size:11px;margin-top:2px">
          ${hazard.etaTextAr}
        </div>
      </div>
    `;

    L.circleMarker([activeTarget.lat, activeTarget.lon], {
      radius: 8,
      color: '#FFFFFF',
      weight: 2.2,
      fillColor: lineColor,
      fillOpacity: 0.95,
      interactive: false,
    })
      .bindTooltip(targetTooltip, {
        permanent: true,
        direction: 'top',
        offset: [0, -8],
        className: 'leaflet-dune-tooltip leaflet-hazard-tooltip',
      })
      .addTo(group);
  }, [
    items,
    selectedSiteId,
    hazardTarget,
    hazardToolActive,
    selectedWindSpeedMs,
    selectedWindFromDeg,
    selectedWindGustsMs,
  ]);

  const handleZoomToSelected = () => {
    const map = mapRef.current;
    const sel = items.find((i) => i.site.id === selectedSiteId);
    if (!map || !sel) return;
    const zoomTarget = sel.site.geometry?.type === 'LineString' ? 13 : 15;
    map.stop();
    map.flyTo([sel.analysis.targetEpoch.lat, sel.analysis.targetEpoch.lon], zoomTarget, {
      duration: 0.9,
    });
  };

  const handleCancelHazardClick = () => {
    clearHazardLayersImmediate();
    if (onCancelHazardMode) {
      onCancelHazardMode();
    } else if (hazardToolActive) {
      onToggleHazardTool?.();
    }
  };

  const handleResetView = () => {
    clearHazardLayersImmediate();
    cancelDraw();
    mapRef.current?.stop();
    mapRef.current?.setView([27.3, 29.8], 6, { animate: false });
    onQuickReset?.();
  };

  const startDraw = (mode: 'polygon' | 'linestring') => {
    if (hazardToolActiveRef.current || hazardTarget) {
      clearHazardLayersImmediate();
      onCancelHazardModeRef.current?.();
    }
    setDrawMode(mode);
    setDrawPoints([]);
    setDraftOpen(false);
    setPickingTargetOnMap(false);
    setDrawError(null);
  };

  const finalizeShapePoints = () => {
    if (!drawMode) return;
    const minPts = drawMode === 'polygon' ? 3 : 2;
    if (drawPoints.length < minPts) {
      setDrawError(
        drawMode === 'polygon'
          ? 'يلزم رسم 3 نقاط على الأقل لتكوين مضلع الكثيب.'
          : 'يلزم رسم نقطتين على الأقل لتكوين خط القمة.'
      );
      return;
    }

    const cLon = drawPoints.reduce((s, p) => s + p[0], 0) / drawPoints.length;
    const cLat = drawPoints.reduce((s, p) => s + p[1], 0) / drawPoints.length;
    setThreatRegion(inferNearestRegion(cLat, cLon));
    // Default threatened target slightly down-drift (~900m SSE) until user clicks map or edits coords
    const defaultTarget = projectPoint(cLat, cLon, 850, 165);
    setTargetLat(Number(defaultTarget.lat.toFixed(5)));
    setTargetLon(Number(defaultTarget.lon.toFixed(5)));
    setThreatAzimuthDeg(165);
    setDraftOpen(true);
    setDrawError(null);
  };

  const draftCentroid = useMemo(() => {
    if (drawPoints.length === 0) return null;
    const lon = drawPoints.reduce((s, p) => s + p[0], 0) / drawPoints.length;
    const lat = drawPoints.reduce((s, p) => s + p[1], 0) / drawPoints.length;
    return { lat, lon };
  }, [drawPoints]);

  const draftRiskPreview = useMemo(() => {
    if (!draftCentroid) return null;
    const dummySite: DuneSite = {
      id: 'preview',
      nameAr: threatNameAr,
      nameEn: 'Manual Threat Preview',
      region: threatRegion,
      morphology: threatMorph,
      windRegimeAr: '',
      windRegimeEn: '',
      windwardSlopeDeg: 12,
      slipFaceDeg: 33,
      elevationBaseM: 120,
      sourceTier: 'manual_threat',
      crsContext: '',
      epochs: [],
      nearestInfra: {
        nameAr: targetNameAr,
        nameEn: 'Target',
        type: targetType,
        lat: targetLat,
        lon: targetLon,
      },
      scientificNotesAr: '',
    };
    return assessInfrastructureRisk(
      dummySite,
      {
        year: targetYear,
        lat: draftCentroid.lat,
        lon: draftCentroid.lon,
        crestHeightM: 14,
        morphologyProcess: 'migration',
        morphologyNoteAr: '',
        resolutionM: 5,
        sensorSource: 'Manual User Drawing',
        uncertaintyM: threatUncertaintyM,
        sourceTier: 'manual_threat',
      },
      threatRateMYr,
      threatAzimuthDeg,
      Math.max(0.4, Number((threatUncertaintyM / 5).toFixed(2)))
    );
  }, [
    draftCentroid,
    threatNameAr,
    threatRegion,
    threatMorph,
    targetNameAr,
    targetType,
    targetLat,
    targetLon,
    targetYear,
    threatUncertaintyM,
    threatRateMYr,
    threatAzimuthDeg,
  ]);

  const handleSaveThreatDune = () => {
    if (!drawMode || !draftCentroid || !onSaveManualThreat) return;
    if (
      draftCentroid.lat < 20 ||
      draftCentroid.lat > 33 ||
      draftCentroid.lon < 23 ||
      draftCentroid.lon > 37
    ) {
      setDrawError('الشكل المرسوم يقع خارج النطاق الجغرافي لمصر (20°–33°N, 23°–37°E).');
      return;
    }

    const geometry: DuneGeometry =
      drawMode === 'polygon'
        ? {
            type: 'Polygon',
            coordinates: [[...drawPoints, drawPoints[0]]],
            geometryTier: 'manual_threat',
            geometryLabelAr: 'مضلع كثيب مهدِّد مرسوم يدوياً فوق الصورة الفضائية',
          }
        : {
            type: 'LineString',
            coordinates: [...drawPoints],
            geometryTier: 'manual_threat',
            geometryLabelAr: 'خط قمة كثيب مهدِّد مرسوم يدوياً فوق الصورة الفضائية',
          };

    const geomMetrics = computeGeometryMetrics(geometry);
    const baseYr = Math.min(baselineYear, targetYear - 5);
    const span = Math.max(1, targetYear - baseYr);
    const prevPt = projectPoint(
      draftCentroid.lat,
      draftCentroid.lon,
      threatRateMYr * span,
      (threatAzimuthDeg + 180) % 360
    );
    const utm = latLonToUTM(draftCentroid.lat, draftCentroid.lon);

    const newSite: DuneSite = {
      id: `manual-threat-${Date.now()}`,
      nameAr: threatNameAr.trim() || 'كثيب مهدِّد محدد يدوياً',
      nameEn: `Manual Threat Watch (${drawMode === 'polygon' ? 'Polygon' : 'Crest'})`,
      region: threatRegion,
      morphology: threatMorph,
      windRegimeAr: 'تقدير يدوي مرجعي حسب اتجاه التهديد المحدد',
      windRegimeEn: 'User-Digitized Threat Vector',
      windwardSlopeDeg: 12,
      slipFaceDeg: 33,
      elevationBaseM: 120,
      sourceTier: 'manual_threat',
      priority: threatPriority,
      isManualThreat: true,
      crsContext: `WGS 84 (${utm.epsg} / UTM ${utm.zone}${utm.hemisphere})`,
      geometry,
      areaM2: geomMetrics.areaM2 ?? undefined,
      crestLengthM: geomMetrics.crestLengthM ?? undefined,
      epochs: [
        {
          year: baseYr,
          lat: Number(prevPt.lat.toFixed(6)),
          lon: Number(prevPt.lon.toFixed(6)),
          crestHeightM: 12.5,
          morphologyProcess: 'migration',
          morphologyNoteAr: 'نقطة مرجعية محسوبة عكسياً من معدل الزحف المقدر للرسم اليدوي.',
          resolutionM: 5,
          sensorSource: 'Manual User Digitization (Back-Projected Baseline)',
          uncertaintyM: Number((threatUncertaintyM * 1.5).toFixed(1)),
          sourceTier: 'manual_threat',
        },
        {
          year: targetYear,
          lat: Number(draftCentroid.lat.toFixed(6)),
          lon: Number(draftCentroid.lon.toFixed(6)),
          crestHeightM: 14.0,
          morphologyProcess: 'migration',
          morphologyNoteAr: `رسم يدوي مباشر فوق الخريطة موجه نحو: ${targetNameAr}.`,
          resolutionM: 3,
          sensorSource: 'Manual User Threat Drawing (Direct Digitization)',
          uncertaintyM: threatUncertaintyM,
          sourceTier: 'manual_threat',
        },
      ],
      nearestInfra: {
        nameAr: targetNameAr.trim() || 'هدف مهدد محدد على الخريطة',
        nameEn: 'User-Bound Threatened Target',
        type: targetType,
        lat: Number(targetLat.toFixed(6)),
        lon: Number(targetLon.toFixed(6)),
      },
      scientificNotesAr:
        'سجل مراقبة حرج مرسوم يدوياً من قبل المستخدم مباشرة فوق صور الأقمار الصناعية ومرتبط بهدف مهدد لحساب مسافة وزمن التداخل.',
    };

    onSaveManualThreat(newSite);
    cancelDraw();
  };

  return (
    <div className="relative flex flex-col bg-[#0E131D] border border-[#252F42] rounded-lg overflow-hidden">
      {/* Map Toolbar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 bg-[#121722] border-b border-[#252F42]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span className="font-semibold text-slate-100">خريطة الأقمار الصناعية والرصد</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span dir="ltr" className="font-mono text-amber-400 tabular-nums">
            {baselineYear} → {targetYear}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Basemap Switcher */}
          <div className="flex items-center gap-1 p-0.5 bg-[#090D14] border border-[#2A364C] rounded">
            <button
              type="button"
              onClick={() => setBasemap('satellite')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                basemap === 'satellite'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Satellite className="w-3.5 h-3.5" />
              <span>أقمار صناعية</span>
            </button>
            <button
              type="button"
              onClick={() => setBasemap('osm_topo')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                basemap === 'osm_topo'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>طبوغرافية</span>
            </button>
            <button
              type="button"
              onClick={() => setBasemap('dark_topo')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                basemap === 'dark_topo'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>داكنة</span>
            </button>
          </div>

          {/* Interactive Hazard Target Tool Toggle */}
          {(onToggleHazardTool || onStartHazardPick || onCancelHazardMode) && (
            <button
              type="button"
              data-testid="toggle-hazard-tool-btn"
              aria-pressed={hazardToolActive}
              onClick={() => {
                if (hazardToolActive || hazardTarget) {
                  handleCancelHazardClick();
                } else {
                  if (drawMode || pickingTargetOnMap) {
                    cancelDraw();
                  }
                  (onStartHazardPick ?? onToggleHazardTool)?.();
                }
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                hazardToolActive
                  ? 'bg-rose-500 text-white border-rose-400'
                  : hazardTarget
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/70 hover:border-amber-300'
                    : 'bg-[#181F2D] text-amber-300 border-amber-500/40 hover:border-amber-400'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>{hazardToolActive ? 'انقر فوق الهدف...' : 'تقييم التهديد'}</span>
            </button>
          )}

          {/* Threat Drawing Buttons */}
          {onSaveManualThreat && (
            <div className="flex items-center gap-1 p-0.5 bg-[#090D14] border border-rose-500/35 rounded">
              <button
                type="button"
                onClick={() => (drawMode === 'polygon' ? cancelDraw() : startDraw('polygon'))}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  drawMode === 'polygon'
                    ? 'bg-rose-500 text-white'
                    : 'text-rose-300 hover:bg-rose-500/15'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>رسم مضلع مهدِّد</span>
              </button>
              <button
                type="button"
                onClick={() => (drawMode === 'linestring' ? cancelDraw() : startDraw('linestring'))}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  drawMode === 'linestring'
                    ? 'bg-rose-500 text-white'
                    : 'text-rose-300 hover:bg-rose-500/15'
                }`}
              >
                <Spline className="w-3.5 h-3.5" />
                <span>رسم خط قمة مهدِّد</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleZoomToSelected}
            title="تكبير مباشر فوق الكثيب المحدد بالصورة الفضائية"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-amber-300 bg-[#181F2D] border border-amber-500/40 rounded hover:border-amber-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>تركيز</span>
          </button>

          <button
            type="button"
            onClick={() => setLayersOpen((v) => !v)}
            aria-expanded={layersOpen}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            <span>الطبقات</span>
          </button>

          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="تكبير الخريطة"
            className="p-1.5 text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-500/50 transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="تصغير الخريطة"
            className="p-1.5 text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-500/50 transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            title="إعادة ضبط الخريطة والاختيارات"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>إعادة ضبط</span>
          </button>
        </div>
      </div>

      {/* Quick One-Click Layer Visibility Strip */}
      <div
        aria-label="التحكم السريع بالطبقات"
        className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 bg-[#0F141E] border-b border-[#20293A] text-[11px]"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={showGeePolygons}
            onClick={() => setShowGeePolygons((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors ${
              showGeePolygons
                ? 'bg-sky-500/15 border-sky-400/60 text-sky-300'
                : 'bg-[#090D14] border-[#252F42] text-slate-500'
            }`}
          >
            مضلعات GEE
          </button>
          <button
            type="button"
            aria-pressed={showManualPolygons}
            onClick={() => setShowManualPolygons((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors ${
              showManualPolygons
                ? 'bg-rose-500/15 border-rose-400/60 text-rose-300'
                : 'bg-[#090D14] border-[#252F42] text-slate-500'
            }`}
          >
            المضلعات اليدوية
          </button>
          <button
            type="button"
            aria-pressed={showWindLayer}
            onClick={() => setShowWindLayer((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors ${
              showWindLayer
                ? 'bg-teal-500/15 border-teal-400/60 text-teal-300'
                : 'bg-[#090D14] border-[#252F42] text-slate-500'
            }`}
          >
            طبقة الرياح
          </button>
          <button
            type="button"
            aria-pressed={showGraticule}
            onClick={() => setShowGraticule((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors ${
              showGraticule
                ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-300'
                : 'bg-[#090D14] border-[#252F42] text-slate-500'
            }`}
          >
            الشبكة
          </button>
          <button
            type="button"
            data-testid="toggle-egypt-border-btn"
            aria-pressed={showEgyptBorder}
            onClick={() => setShowEgyptBorder((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors ${
              showEgyptBorder
                ? 'bg-slate-200/15 border-slate-300/60 text-slate-100'
                : 'bg-[#090D14] border-[#252F42] text-slate-500'
            }`}
          >
            حدود مصر
          </button>
        </div>

        {hasGeeSites && onClearGeeSites && (
          <button
            type="button"
            onClick={onClearGeeSites}
            className="px-2 py-0.5 rounded border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-colors"
          >
            مسح مستخرجات GEE
          </button>
        )}
      </div>

      {/* Active Hazard Mode / Target Banner (in flow above map viewport, never overlapping wind HUD) */}
      {(hazardToolActive || hazardTarget) && !drawMode && (
        <div
          data-testid="hazard-mode-banner"
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3 sm:px-4 py-2 bg-amber-950/45 border-b border-amber-500/40 text-xs text-amber-200"
        >
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <Target className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-relaxed break-words">
              {hazardToolActive
                ? 'وضع تقييم التهديد نشط: انقر فوق أي طريق أو واحة أو منشأة على الخريطة لحساب المسافة وزمن الوصول المتوقع من الكثيب المحدد.'
                : `مسار التهديد نشط نحو: ${hazardTarget?.nameAr ?? ''}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!hazardToolActive && (onStartHazardPick || onToggleHazardTool) && (
              <button
                type="button"
                onClick={() => (onStartHazardPick ?? onToggleHazardTool)?.()}
                className="px-2.5 py-1 bg-[#181F2D] border border-amber-500/40 rounded text-amber-200 hover:border-amber-400 whitespace-nowrap"
              >
                تغيير الهدف
              </button>
            )}
            <button
              type="button"
              data-testid="cancel-hazard-btn"
              onClick={handleCancelHazardClick}
              className="px-2.5 py-1 bg-[#181F2D] border border-[#2A364C] rounded text-slate-200 hover:border-rose-400/60 hover:text-white whitespace-nowrap"
            >
              إلغاء التحديد
            </button>
          </div>
        </div>
      )}

      {/* Active Drawing Control Strip */}
      {drawMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-rose-950/50 border-b border-rose-500/40 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              {pickingTargetOnMap
                ? 'وضع تحديد الهدف المهدَّد: انقر على الخريطة فوق الواحة أو الطريق أو المزرعة.'
                : drawMode === 'polygon'
                  ? 'وضع رسم مضلع مهدِّد: انقر فوق الخريطة لإضافة رؤوس المضلع (3 نقاط على الأقل).'
                  : 'وضع رسم خط قمة مهدِّد: انقر فوق الخريطة لتتبع خط القمة (نقطتان على الأقل).'}
            </span>
            <span dir="ltr" className="font-mono text-amber-300 tabular-nums">
              ({drawPoints.length})
            </span>
            <span className="text-amber-200/90">نقاط</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawPoints((prev) => prev.slice(0, -1))}
              disabled={drawPoints.length === 0 || draftOpen}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[#181F2D] text-slate-200 border border-[#2A364C] rounded disabled:opacity-40"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>تراجع</span>
            </button>
            {!draftOpen && (
              <button
                type="button"
                onClick={finalizeShapePoints}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-rose-500 text-white rounded hover:bg-rose-400"
              >
                <Check className="w-3.5 h-3.5" />
                <span>إنهاء وتوثيق التهديد</span>
              </button>
            )}
            <button
              type="button"
              onClick={cancelDraw}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[#181F2D] text-slate-300 border border-[#2A364C] rounded"
            >
              <X className="w-3.5 h-3.5" />
              <span>إلغاء</span>
            </button>
          </div>
        </div>
      )}

      {drawError && (
        <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/40 text-xs text-rose-300">
          {drawError}
        </div>
      )}

      {/* Collapsible Layer Controls Drawer */}
      {layersOpen && (
        <div className="flex flex-wrap items-center gap-5 px-4 py-2 bg-[#161C29] border-b border-[#252F42] text-xs text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showEgyptBorder}
              onChange={(e) => setShowEgyptBorder(e.target.checked)}
              className="accent-slate-200"
            />
            <span>حدود جمهورية مصر العربية (WGS84)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showGraticule}
              onChange={(e) => setShowGraticule(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>شبكة الإحداثيات (WGS84 / UTM 30°E)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showGeometries}
              onChange={(e) => setShowGeometries(e.target.checked)}
              className="accent-amber-400"
            />
            <span>المضلعات وخطوط القمم (Polygons / Crests)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showVectors}
              onChange={(e) => setShowVectors(e.target.checked)}
              className="accent-amber-400"
            />
            <span>أسهم متجهات الزحف (Drift Vectors)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showRegions}
              onChange={(e) => setShowRegions(e.target.checked)}
              className="accent-amber-400"
            />
            <span>نطاقات الأقاليم الرملية (7)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showInfra}
              onChange={(e) => setShowInfra(e.target.checked)}
              className="accent-emerald-400"
            />
            <span>الطرق والواحات</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showWindLayer}
              onChange={(e) => setShowWindLayer(e.target.checked)}
              className="accent-teal-400"
            />
            <span>طبقة الرياح الحية (Wind Layer)</span>
          </label>
        </div>
      )}

      {/* Leaflet Interactive Map Viewport */}
      <div className="relative isolate z-0 w-full h-[500px] sm:h-[540px] bg-[#090D14] overflow-hidden">
        <div
          ref={containerRef}
          data-testid="egypt-dune-map"
          className="w-full h-full"
        />

        {mapInitError && (
          <div className="absolute inset-0 z-[500] flex items-center justify-center bg-[#090D14]/95 p-6 text-center">
            <div className="max-w-md space-y-2 border border-rose-500/40 bg-[#121722] rounded-lg p-4 text-xs text-rose-300">
              <div className="font-semibold">تعذر تحميل محرك الخريطة التفاعلية</div>
              <div className="text-slate-400">{mapInitError}</div>
            </div>
          </div>
        )}

        {/* Top-Left Compact Live Wind Telemetry HUD (Synced with Inspector, Subordinate to GEE) */}
        {showWindLayer && (
          <div
            data-testid="map-wind-hud"
            className={`absolute top-2 left-2 sm:top-3 sm:left-3 z-[400] px-2 sm:px-2.5 py-1.5 bg-[#0B0E14]/92 border border-[#252F42] rounded text-[11px] text-slate-200 space-y-1 ${
              windHudCollapsed ? 'max-w-[160px]' : 'max-w-[186px] sm:max-w-[236px]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-teal-300">
                <Wind className="w-3.5 h-3.5 shrink-0" />
                <span>الرياح الداعمة</span>
              </div>
              <div className="flex items-center gap-1">
                {!windHudCollapsed && onChangeWindTimeMode && onChangeWindSlotIndex && (
                  <div className="flex items-center gap-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => onChangeWindTimeMode('current')}
                      className={`px-1.5 py-0.5 rounded ${
                        windTimeMode === 'current'
                          ? 'bg-teal-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      الآن
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeWindTimeMode('hourly');
                        onChangeWindSlotIndex(6);
                      }}
                      className={`px-1.5 py-0.5 rounded ${
                        windTimeMode === 'hourly'
                          ? 'bg-teal-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      ساعي
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeWindTimeMode('daily');
                        onChangeWindSlotIndex(1);
                      }}
                      className={`px-1.5 py-0.5 rounded ${
                        windTimeMode === 'daily'
                          ? 'bg-teal-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      يومي
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setWindHudCollapsed((v) => !v)}
                  aria-label={windHudCollapsed ? 'توسيع لوحة الرياح' : 'تصغير لوحة الرياح'}
                  title={windHudCollapsed ? 'توسيع' : 'تصغير'}
                  className="px-1 text-[11px] font-mono text-slate-400 hover:text-white"
                >
                  {windHudCollapsed ? '+' : '−'}
                </button>
              </div>
            </div>

            {!windHudCollapsed && (
              <>
                {windLoading && !selectedSiteWind ? (
                  <div className="text-[10px] text-slate-400">جاري جلب بيانات الرياح الحية...</div>
                ) : (selectedSiteWindForecast && !selectedSiteWindForecast.available) || windError ? (
                  <div className="space-y-1">
                    <div className="text-[10px] text-amber-300">
                      {selectedSiteWindForecast?.errorAr || windError || 'خدمة الرياح غير متاحة حالياً'}
                    </div>
                    {onRetryWind && (
                      <button
                        type="button"
                        onClick={onRetryWind}
                        className="px-2 py-0.5 text-[10px] font-medium bg-[#181F2D] border border-amber-500/40 text-amber-300 rounded hover:border-amber-400"
                      >
                        إعادة المحاولة
                      </button>
                    )}
                  </div>
                ) : selectedSiteWind ? (
                  (() => {
                    const selItem = items.find((i) => i.site.id === selectedSiteId);
                    const duneAz = selItem?.analysis.interval.azimuthDeg ?? 160;
                    const sup = computeWindDriftSupport(
                      selectedSiteWind.speedMs,
                      selectedSiteWind.fromDeg,
                      duneAz,
                      selectedSiteWind.gustsMs
                    );
                    return (
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span dir="ltr" className="font-mono tabular-nums text-teal-300 font-semibold">
                            {selectedSiteWind.speedMs.toFixed(1)} m/s
                          </span>
                          <span className="text-[10px] text-slate-400">{selectedSiteWind.labelAr}</span>
                        </div>
                        <div className="text-[10px] text-slate-300">
                          قادم من{' '}
                          <span dir="ltr" className="font-mono tabular-nums">
                            {Math.round(selectedSiteWind.fromDeg)}°
                          </span>{' '}
                          ({selectedSiteWind.fromCompassAr})
                        </div>
                        <div className="text-[10px] text-cyan-300">
                          متجه إلى{' '}
                          <span dir="ltr" className="font-mono tabular-nums">
                            {Math.round(selectedSiteWind.towardDeg)}°
                          </span>{' '}
                          ({selectedSiteWind.towardCompassAr})
                        </div>
                        {selItem && (
                          <div className="text-[10px] text-slate-400 pt-0.5 border-t border-[#1E2738]">
                            دعم مسار الزحف:{' '}
                            <span dir="ltr" className="font-mono tabular-nums text-teal-300">
                              {sup.driftSupportScore}%
                            </span>{' '}
                            (
                            <span dir="ltr" className="font-mono tabular-nums">
                              Δθ {sup.alignmentDeltaDeg}°
                            </span>
                            )
                          </div>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  <div className="text-[10px] text-slate-400">اختر موقعاً لعرض متجه الرياح</div>
                )}
              </>
            )}
          </div>
        )}

        {/* Bottom Map Overlays: Live Cursor Coordinates + Morphological Legend (Desktop + Mobile Toggle) */}
        <div className="pointer-events-none absolute inset-x-2.5 sm:inset-x-3 bottom-7 sm:bottom-6 z-[400] flex flex-wrap-reverse items-end justify-between gap-2">
          <div className="flex items-center gap-1.5 max-w-full sm:max-w-[54%]">
            <div className="truncate px-2.5 sm:px-3 py-1 sm:py-1.5 bg-[#0B0E14]/92 border border-[#252F42] rounded text-[10px] sm:text-[11px] font-mono text-slate-300 tabular-nums">
              {cursorGeo && cursorUtm ? (
                <div dir="ltr" className="flex items-center gap-2 sm:gap-3 truncate">
                  <span>
                    {cursorGeo.lat.toFixed(5)}°N, {cursorGeo.lon.toFixed(5)}°E
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    |
                  </span>
                  <span className="text-cyan-400">{cursorUtm.formatted}</span>
                  <span aria-hidden="true" className="text-slate-600">
                    |
                  </span>
                  <span className="text-slate-400">Z{zoomLevel}</span>
                </div>
              ) : (
                <span className="text-slate-400">
                  WGS84 / UTM · Z{zoomLevel}
                </span>
              )}
            </div>

            <button
              type="button"
              data-testid="mobile-legend-toggle"
              aria-expanded={mobileLegendOpen}
              onClick={() => setMobileLegendOpen((v) => !v)}
              className="pointer-events-auto sm:hidden px-2 py-1 bg-[#0B0E14]/95 border border-[#2A364C] rounded text-[10px] font-medium text-amber-300 whitespace-nowrap shrink-0"
            >
              {mobileLegendOpen ? 'إخفاء الدليل' : 'دليل الرموز'}
            </button>
          </div>

          <div
            data-testid="map-legend-panel"
            className={`${
              mobileLegendOpen ? 'block pointer-events-auto' : 'hidden'
            } sm:block w-full sm:w-auto sm:max-w-[300px] xl:max-w-[380px] px-3 py-2 bg-[#0B0E14]/94 border border-[#252F42] rounded text-[11px] text-slate-300 space-y-1`}
          >
            <div className="flex items-center justify-between gap-3 text-[10px] font-semibold text-slate-400">
              <span>التصنيف المورفولوجي ومصادر الرصد</span>
              <span className="text-cyan-400 shrink-0">
                {zoomLevel >= 11 ? 'مقياس متري حقيقي' : 'مقياس عرض وطني'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px]">
              {MORPHOLOGY_TYPES.map((m) => (
                <span key={m.id} className="inline-flex items-center gap-1">
                  <span
                    className="inline-block w-2 h-2 rounded-xs"
                    style={{ backgroundColor: m.color }}
                  />
                  <span>{m.nameAr}</span>
                </span>
              ))}
            </div>
            <div className="text-[10px] text-slate-400 leading-snug">
              قرمزي: رسم حرج يدوي · سماوي: GEE · تركواز متقطع: رياح حية · برتقالي: مرجع
            </div>
          </div>
        </div>
      </div>

      {/* Inline Threat Binding & Priority Watch Form (when shape finalized) */}
      {draftOpen && draftCentroid && (
        <div
          data-testid="manual-threat-form"
          className="p-4 bg-[#141925] border-t border-rose-500/40 space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252F42] pb-2">
            <div className="font-semibold text-rose-300">
              توثيق الكثيب المهدِّد وربطه بهدف البنية التحتية (Priority Watch)
            </div>
            <div dir="ltr" className="font-mono text-slate-400 tabular-nums">
              Center: {draftCentroid.lat.toFixed(5)}°N, {draftCentroid.lon.toFixed(5)}°E
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label htmlFor="threat-name" className="block text-[11px] text-slate-400">
                اسم الكثيب المهدِّد
              </label>
              <input
                id="threat-name"
                type="text"
                value={threatNameAr}
                onChange={(e) => setThreatNameAr(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="threat-morph" className="block text-[11px] text-slate-400">
                الشكل المورفولوجي
              </label>
              <select
                id="threat-morph"
                value={threatMorph}
                onChange={(e) => setThreatMorph(e.target.value as DuneMorphology)}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-slate-100"
              >
                {MORPHOLOGY_TYPES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="threat-rate" className="block text-[11px] text-slate-400">
                معدل الزحف المقدر (m/yr)
              </label>
              <input
                id="threat-rate"
                type="number"
                step="0.5"
                min="0.5"
                max="40"
                value={threatRateMYr}
                onChange={(e) => setThreatRateMYr(Number(e.target.value) || 10)}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-amber-300 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="threat-azimuth" className="block text-[11px] text-slate-400">
                السمت المقدر (° من الشمال)
              </label>
              <div className="flex gap-1.5">
                <input
                  id="threat-azimuth"
                  type="number"
                  min="0"
                  max="360"
                  value={threatAzimuthDeg}
                  onChange={(e) => setThreatAzimuthDeg(Number(e.target.value) || 165)}
                  className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-cyan-300 font-mono"
                />
                <button
                  type="button"
                  title="ضبط السمت تلقائياً نحو الهدف المهدد"
                  onClick={() => {
                    const { azimuthDeg } = geodesicDistanceAndAzimuth(
                      draftCentroid.lat,
                      draftCentroid.lon,
                      targetLat,
                      targetLon
                    );
                    setThreatAzimuthDeg(Math.round(azimuthDeg));
                  }}
                  className="px-2 py-1 text-[11px] bg-[#181F2D] border border-cyan-500/40 text-cyan-300 rounded whitespace-nowrap"
                >
                  نحو الهدف
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <label htmlFor="target-name" className="block text-[11px] text-slate-400">
                الهدف المهدَّد (واحة / طريق / مزرعة)
              </label>
              <input
                id="target-name"
                type="text"
                value={targetNameAr}
                onChange={(e) => setTargetNameAr(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="target-type" className="block text-[11px] text-slate-400">
                نوع الهدف
              </label>
              <select
                id="target-type"
                value={targetType}
                onChange={(e) =>
                  setTargetType(
                    e.target.value as 'highway' | 'oasis_wells' | 'agriculture' | 'railway'
                  )
                }
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-slate-100"
              >
                <option value="oasis_wells">آبار / واحة</option>
                <option value="highway">طريق أسفلتي</option>
                <option value="agriculture">أرض زراعية / استصلاح</option>
                <option value="railway">خط سكة حديد</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="target-lat" className="block text-[11px] text-slate-400">
                خط عرض الهدف (°N)
              </label>
              <input
                id="target-lat"
                type="number"
                step="0.0001"
                value={targetLat}
                onChange={(e) => setTargetLat(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-slate-200 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="target-lon" className="block text-[11px] text-slate-400">
                خط طول الهدف (°E)
              </label>
              <input
                id="target-lon"
                type="number"
                step="0.0001"
                value={targetLon}
                onChange={(e) => setTargetLon(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 bg-[#090D14] border border-[#252F42] rounded text-slate-200 font-mono"
              />
            </div>

            <div>
              <button
                type="button"
                onClick={() => setPickingTargetOnMap((v) => !v)}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border font-medium transition-colors ${
                  pickingTargetOnMap
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-[#181F2D] text-amber-300 border-amber-500/40 hover:border-amber-400'
                }`}
              >
                <Target className="w-3.5 h-3.5" />
                <span>{pickingTargetOnMap ? 'انقر فوق الهدف بالخريطة...' : 'تحديد الهدف على الخريطة'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-2 border-t border-[#252F42]">
            <div className="sm:col-span-2 flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
              {draftRiskPreview && (
                <>
                  <span>
                    المسافة للهدف:{' '}
                    <strong dir="ltr" className="font-mono text-rose-300">
                      {draftRiskPreview.distanceM} ± {draftRiskPreview.distanceUncertaintyM} m
                    </strong>
                  </span>
                  <span>
                    الاتجاه النسبي:{' '}
                    <strong dir="ltr" className="font-mono text-cyan-300">
                      {draftRiskPreview.bearingToInfraDeg}°
                    </strong>
                  </span>
                  <span>
                    التداخل المتوقع:{' '}
                    <strong dir="ltr" className="font-mono text-amber-300">
                      {draftRiskPreview.estimatedYearsToImpact !== null
                        ? `~${draftRiskPreview.estimatedYearsToImpact} ± ${draftRiskPreview.timeToImpactUncertaintyYr} yr`
                        : 'السمت لا يواجه الهدف مباشرة'}
                    </strong>
                  </span>
                </>
              )}
              <label className="inline-flex items-center gap-1.5">
                <span className="text-slate-400">الأولوية:</span>
                <select
                  value={threatPriority}
                  onChange={(e) => setThreatPriority(e.target.value as MonitoringPriority)}
                  className="px-2 py-0.5 bg-[#090D14] border border-[#252F42] rounded text-rose-300"
                >
                  <option value="critical">قصوى — مراقبة حرجة (Critical)</option>
                  <option value="high">مرتفعة (High)</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-slate-400">±m:</span>
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={threatUncertaintyM}
                  onChange={(e) => setThreatUncertaintyM(Number(e.target.value) || 4)}
                  className="w-14 px-1.5 py-0.5 bg-[#090D14] border border-[#252F42] rounded font-mono text-slate-200"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={cancelDraw}
                className="px-3 py-1.5 bg-[#181F2D] text-slate-300 border border-[#2A364C] rounded"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveThreatDune}
                className="px-4 py-1.5 font-semibold bg-rose-500 text-white rounded hover:bg-rose-400"
              >
                حفظ بأولوية قصوى (Critical Watch)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

