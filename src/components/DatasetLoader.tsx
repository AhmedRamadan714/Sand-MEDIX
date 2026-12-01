import React, { useState } from 'react';
import { DuneSite } from '../types/dune';
import { parseCSVToDuneSites, parseGeoJSONToDuneSites } from '../utils/geomorphology';
import {
  buildKhargaDakhlaReferenceCSV,
  buildKhargaDakhlaReferenceGeoJSON,
  KHARGA_DAKHLA_DATASET_META,
  KHARGA_DAKHLA_REFERENCE_SITES,
} from '../data/khargaDakhlaReference';
import { SourceTierLabel } from './DataTierText';
import {
  DEFAULT_LOADER_DRAFT,
  type LoaderDraftState,
} from '../utils/sessionPersistence';
import { Upload, Trash2, CheckCircle2, AlertTriangle, Download, BookOpen, Compass } from 'lucide-react';

interface DatasetLoaderProps {
  importedSites: DuneSite[];
  onAddImportedSites: (sites: DuneSite[]) => void;
  onClearImportedSites: () => void;
  onInspectSite: (id: string) => void;
  draftState?: LoaderDraftState;
  onChangeDraftState?: (next: LoaderDraftState) => void;
}

const SAMPLE_GEOJSON = JSON.stringify(
  {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          nameAr: 'مضلع كثيب سهل قروين المستورد (Polygon)',
          nameEn: 'Qarawin Imported Barchan Polygon',
          region: 'farafra',
          morphology: 'barchan',
          baselineYear: 2016,
          year: 2024,
          annualRateMYr: 12.6,
          azimuthDeg: 152,
          resolutionM: 3,
          uncertaintyM: 2.0,
          sensorSource: 'PlanetScope 3m Verified',
          infraNameAr: 'طريق الفرافرة – الواحات البحرية',
          infraType: 'highway',
          infraLat: 27.082,
          infraLon: 28.114,
          notes: 'مضلع جسم كثيب هلالي مستورد لرصد المساحة والزحف فوق الصور الفضائية.',
        },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [28.1112, 27.0872],
              [28.1121, 27.0871],
              [28.1129, 27.0863],
              [28.1132, 27.0853],
              [28.1125, 27.0858],
              [28.1118, 27.086],
              [28.1112, 27.0856],
              [28.1107, 27.0851],
              [28.1109, 27.0864],
              [28.1112, 27.0872],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: {
          nameAr: 'خط قمة غرد شرق سيوة المستورد (LineString)',
          nameEn: 'East Siwa Imported Seif Crest',
          region: 'siwa',
          morphology: 'linear',
          baselineYear: 2015,
          year: 2024,
          annualRateMYr: 4.1,
          azimuthDeg: 162,
          resolutionM: 10,
          uncertaintyM: 4.0,
          sensorSource: 'Sentinel-2 10m Verified',
          notes: 'خط قمة سيفي مستورد لحساب الطول الجيوديسي ومقارنته بالصورة الفضائية.',
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [25.721, 29.062],
            [25.7235, 29.054],
            [25.7252, 29.046],
            [25.7271, 29.038],
          ],
        },
      },
    ],
  },
  null,
  2
);

const SAMPLE_CSV = `name_ar,name_en,region,morphology,lat,lon,baseline_year,year,rate_m_yr,azimuth,resolution_m,uncertainty_m,sensor,infra_name,infra_type,infra_lat,infra_lon,notes
كثيب بالوظة الساحلي المستورد,Baluza Coastal Imported Transverse,north_sinai,transverse,31.012,32.685,2018,2024,9.8,118,10,3.5,Sentinel-2 Verified,طريق القنطرة – العريش,highway,31.008,32.691,تقدم جبهة رملية مستعرضة مرصودة في شمال سيناء`;

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const DatasetLoader: React.FC<DatasetLoaderProps> = ({
  importedSites,
  onAddImportedSites,
  onClearImportedSites,
  onInspectSite,
  draftState,
  onChangeDraftState,
}) => {
  const [internalDraft, setInternalDraft] = useState<LoaderDraftState>(DEFAULT_LOADER_DRAFT);
  const draft = draftState ?? internalDraft;
  const updateDraft = (patch: Partial<LoaderDraftState>) => {
    const next = { ...draft, ...patch };
    if (onChangeDraftState) {
      onChangeDraftState(next);
    } else {
      setInternalDraft(next);
    }
  };

  const format = draft.format;
  const rawText = draft.rawText;
  const errors = draft.errors;
  const statusMessage = draft.statusMessage;

  const setFormat = (f: 'geojson' | 'csv') => updateDraft({ format: f });
  const setRawText = (txt: string) => updateDraft({ rawText: txt });
  const setErrors = (errs: string[]) => updateDraft({ errors: errs });
  const setStatusMessage = (msg: string | null) => updateDraft({ statusMessage: msg });

  const khargaPackLoadedCount = KHARGA_DAKHLA_REFERENCE_SITES.filter((refSite) =>
    importedSites.some((s) => s.id === refSite.id)
  ).length;

  const handleLoadKhargaDakhlaPack = () => {
    onAddImportedSites(KHARGA_DAKHLA_REFERENCE_SITES);
    updateDraft({
      errors: [],
      statusMessage: `تم إدراج حزمة ممر الخارجة والداخلة المرجعية (${KHARGA_DAKHLA_REFERENCE_SITES.length} مواقع) بوسم «Literature-Calibrated Reference Dataset — Kharga/Dakhla Corridor».`,
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const nextFormat: 'geojson' | 'csv' = file.name.toLowerCase().endsWith('.csv')
      ? 'csv'
      : 'geojson';
    const reader = new FileReader();
    reader.onload = () => {
      updateDraft({
        format: nextFormat,
        rawText: String(reader.result ?? ''),
        errors: [],
        statusMessage: `تم تحميل الملف "${file.name}" في المحرر. اضغط "تحقق ودمج البيانات" لإدراجه.`,
      });
    };
    reader.readAsText(file);
  };

  const handleParseAndImport = () => {
    if (!rawText.trim()) {
      updateDraft({
        statusMessage: null,
        errors: ['يرجى لصق محتوى GeoJSON أو CSV أو رفع ملف قبل التحقق.'],
      });
      return;
    }

    const result =
      format === 'geojson'
        ? parseGeoJSONToDuneSites(rawText)
        : parseCSVToDuneSites(rawText);

    if (result.sites.length > 0) {
      onAddImportedSites(result.sites);
      const hasLit = result.sites.some((s) => s.sourceTier === 'literature_reference');
      updateDraft({
        errors: result.errors,
        statusMessage: hasLit
          ? `تم التحقق بنجاح وإدراج ${result.sites.length} موقع كبيانات مرجعية معايرة بالأدبيات العلمية.`
          : `تم التحقق بنجاح وإدراج ${result.sites.length} موقع كبيانات مستوردة موثقة (Verified Import).`,
      });
    } else {
      updateDraft({
        errors: result.errors,
        statusMessage: null,
      });
    }
  };

  return (
    <section className="space-y-6">
      {/* Dedicated Kharga / Dakhla Literature-Calibrated Reference Dataset Card */}
      <div className="bg-[#121722] border border-violet-500/40 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#252F42] pb-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <BookOpen className="w-4 h-4 text-violet-300 shrink-0" />
              <h2 className="text-base font-semibold text-slate-100">
                {KHARGA_DAKHLA_DATASET_META.titleAr}
              </h2>
            </div>
            <div dir="ltr" className="text-xs font-mono text-violet-300 text-right">
              {KHARGA_DAKHLA_DATASET_META.titleEn}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed pt-1">
              {KHARGA_DAKHLA_DATASET_META.disclaimerAr}
            </p>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {KHARGA_DAKHLA_DATASET_META.literatureBasisAr}
            </p>
          </div>
          <SourceTierLabel tier="literature_reference" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#0B0E14] border border-[#20293A] rounded p-3 text-xs">
          <div>
            <div className="text-slate-400 text-[11px]">عدد الكثبان والممرات</div>
            <div className="text-slate-100 mt-0.5">
              <span dir="ltr" className="font-mono tabular-nums">10</span> مواقع (9 مضلعات + خط قمة)
            </div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">نطاق سرعة الزحف</div>
            <div dir="ltr" className="font-mono text-amber-300 tabular-nums mt-0.5 text-right">
              8.9 – 17.4 m/yr
            </div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">الاتجاه السائد</div>
            <div className="text-cyan-300 mt-0.5">
              <span dir="ltr" className="font-mono tabular-nums">160°–191°</span> (جنوب / جنوب شرق / جنوب غرب)
            </div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">حالة الإدراج الحالية</div>
            <div className="text-violet-300 mt-0.5">
              {khargaPackLoadedCount === 10
                ? 'مدرجة بالكامل (10/10)'
                : `${khargaPackLoadedCount}/10 مدرج`}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleLoadKhargaDakhlaPack}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-violet-500 text-slate-950 rounded hover:bg-violet-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>
              {khargaPackLoadedCount === 10
                ? 'تحديث حزمة الخارجة/الداخلة في المرصد (10 مواقع)'
                : 'استيراد حزمة الخارجة والداخلة مباشرة (10 مواقع)'}
            </span>
          </button>

          {khargaPackLoadedCount > 0 && (
            <button
              type="button"
              onClick={() => onInspectSite(KHARGA_DAKHLA_REFERENCE_SITES[0].id)}
              className="px-3 py-2 text-xs font-medium text-amber-300 bg-[#181F2D] border border-amber-500/40 rounded hover:border-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              فتح وفحص على الخريطة الفضائية
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              updateDraft({
                format: 'geojson',
                rawText: buildKhargaDakhlaReferenceGeoJSON(),
                errors: [],
                statusMessage:
                  'تم تحميل حزمة ممر الخارجة/الداخلة في المحرر بصيغة GeoJSON لمعاينتها أو تعديلها قبل الدمج.',
              });
            }}
            className="px-3 py-2 text-xs font-medium text-violet-300 bg-[#181F2D] border border-[#2A364C] rounded hover:border-violet-400/60 transition-colors whitespace-nowrap shrink-0"
          >
            معاينة GeoJSON في المحرر
          </button>

          <button
            type="button"
            onClick={() =>
              triggerDownload(
                buildKhargaDakhlaReferenceGeoJSON(),
                'kharga-dakhla-literature-reference-10sites.geojson',
                'application/geo+json;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>تحميل GeoJSON (10 مواقع)</span>
          </button>

          <button
            type="button"
            onClick={() =>
              triggerDownload(
                buildKhargaDakhlaReferenceCSV(),
                'kharga-dakhla-literature-reference-10sites.csv',
                'text/csv;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>تحميل CSV (10 مواقع)</span>
          </button>
        </div>
      </div>

      <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#252F42] pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              محمل البيانات الموثقة (Verified GeoJSON / CSV Dataset Loader)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              استيراد إحداثيات الكثبان وسلاسل الزمن الميدانية أو الفضائية (WGS84). يتم وسم السجلات المستوردة بوضوح لتمييزها عن بيانات خط الأساس التأسيسية والمرجعية.
            </p>
          </div>
          <SourceTierLabel tier="verified_import" />
        </div>

        {/* Format Tabs & Sample Loaders */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-[#20293A] rounded">
            <button
              type="button"
              onClick={() => setFormat('geojson')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                format === 'geojson'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              GeoJSON (RFC 7946)
            </button>
            <button
              type="button"
              onClick={() => setFormat('csv')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                format === 'csv'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              جدول CSV (WGS84)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                updateDraft({ format: 'geojson', rawText: SAMPLE_GEOJSON, errors: [] });
              }}
              className="px-3 py-1.5 text-xs font-medium text-cyan-300 bg-[#181F2D] border border-[#2A364C] rounded hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
            >
              تعبئة نموذج GeoJSON
            </button>
            <button
              type="button"
              onClick={() => {
                updateDraft({ format: 'csv', rawText: SAMPLE_CSV, errors: [] });
              }}
              className="px-3 py-1.5 text-xs font-medium text-cyan-300 bg-[#181F2D] border border-[#2A364C] rounded hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
            >
              تعبئة نموذج CSV
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#181F2D] border border-[#2A364C] rounded hover:border-amber-500/50 cursor-pointer transition-colors whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>رفع ملف (.geojson / .csv)</span>
              <input
                type="file"
                accept=".json,.geojson,.csv"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* Raw Input Editor */}
        <div className="space-y-2">
          <label htmlFor="dataset-raw-input" className="block text-xs text-slate-300">
            محتوى البيانات ({format === 'geojson' ? 'GeoJSON FeatureCollection / Feature' : 'CSV بأعمدة lat, lon'})
          </label>
          <textarea
            id="dataset-raw-input"
            dir="ltr"
            rows={10}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={
              format === 'geojson'
                ? '{ "type": "FeatureCollection", "features": [...] }'
                : 'name_ar,region,morphology,lat,lon,year,rate_m_yr,azimuth...'
            }
            className="w-full p-3 bg-[#090D14] border border-[#252F42] rounded font-mono text-xs text-slate-200 focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleParseAndImport}
            className="px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
          >
            تحقق ودمج البيانات في المرصد
          </button>
          <span className="text-xs text-slate-500">
            نطاق التحقق الجغرافي المفروض: مصر (20°–33°N, 23°–37°E) · WGS84
          </span>
        </div>

        {statusMessage && (
          <div className="flex items-center gap-2 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded text-xs text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errors.length > 0 && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded text-xs text-rose-300 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>ملاحظات وأخطاء التحقق ({errors.length}):</span>
            </div>
            <ul className="list-disc list-inside space-y-0.5">
              {errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Active Imported Sites Table */}
      <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            السجلات المضافة والمدمجة حالياً ({importedSites.length})
          </h3>
          {importedSites.length > 0 && (
            <button
              type="button"
              onClick={onClearImportedSites}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-rose-300 bg-[#181F2D] border border-rose-500/30 rounded hover:bg-rose-500/10 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>مسح الإضافات</span>
            </button>
          )}
        </div>

        {importedSites.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-[#252F42] rounded">
            لا توجد سجلات مضافة حالياً. يمكنك استيراد «حزمة ممر الخارجة والداخلة المرجعية» أعلاه بضغطة واحدة أو رفع ملف GeoJSON / CSV.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#20293A] rounded">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#0B0E14] text-slate-400 border-b border-[#20293A]">
                <tr>
                  <th className="py-2 px-3 font-medium">الموقع</th>
                  <th className="py-2 px-3 font-medium">تصنيف المصدر</th>
                  <th className="py-2 px-3 font-medium">الهندسة (Geometry)</th>
                  <th className="py-2 px-3 font-medium">المساحة / الطول</th>
                  <th className="py-2 px-3 font-medium">نظام الإحداثيات (UTM)</th>
                  <th className="py-2 px-3 font-medium">الإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2535]">
                {importedSites.map((s) => (
                  <tr key={s.id} className="hover:bg-[#171E2C]">
                    <td className="py-2 px-3 font-medium text-slate-100">{s.nameAr}</td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <SourceTierLabel tier={s.sourceTier} />
                    </td>
                    <td className="py-2 px-3 text-slate-300 font-mono text-[11px]">
                      {s.geometry ? s.geometry.type : 'Point'}
                    </td>
                    <td dir="ltr" className="py-2 px-3 font-mono text-amber-300 tabular-nums text-right">
                      {s.areaM2
                        ? `${s.areaM2.toLocaleString('en-US')} m²`
                        : s.crestLengthM
                          ? `${s.crestLengthM.toLocaleString('en-US')} m`
                          : '—'}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-400">{s.crsContext}</td>
                    <td className="py-2 px-3">
                      <button
                        type="button"
                        onClick={() => onInspectSite(s.id)}
                        className="text-amber-400 hover:underline font-medium whitespace-nowrap"
                      >
                        عرض على الخريطة
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
