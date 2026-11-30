import React, { useState } from 'react';
import { DuneSite, SiteComputedAnalysis } from '../types/dune';
import { parseApiJsonResponse } from '../utils/apiResponse';
import { AlertCircle, Loader2, Sparkles } from 'lucide-react';

interface SiteWithAnalysis {
  site: DuneSite;
  analysis: SiteComputedAnalysis;
}

interface GeminiAnalystProps {
  items: SiteWithAnalysis[];
  selectedSiteId: string;
  baselineYear: number;
  targetYear: number;
}

interface StructuredAnalysisResponse {
  executiveSummaryAr: string;
  migrationDynamicsAr: string[];
  infrastructureExposureAr: string[];
  explicitAssumptionsAndUncertaintyAr: string[];
  recommendedMitigationAr: string[];
}

export const GeminiAnalyst: React.FC<GeminiAnalystProps> = ({
  items,
  selectedSiteId,
  baselineYear,
  targetYear,
}) => {
  const [scope, setScope] = useState<'all_active' | 'selected_only'>('all_active');
  const [question, setQuestion] = useState<string>(
    'حلل التباين المكاني في معدلات الزحف السنوي بين الواحات وبحر الرمال الأعظم وشمال سيناء، وحدد المواقع ذات الأولوية القصوى لحماية الطرق والآبار مع بيان حدود عدم اليقين.'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    model: string;
    generatedAt: string;
    analysis: StructuredAnalysisResponse;
  } | null>(null);

  const activeItems =
    scope === 'selected_only'
      ? items.filter((i) => i.site.id === selectedSiteId)
      : items;

  const verifiedCount = activeItems.filter(
    (i) => i.analysis.effectiveSourceTier === 'verified_import'
  ).length;
  const geeAndManualCount = activeItems.filter(
    (i) =>
      i.analysis.effectiveSourceTier === 'gee_extraction' ||
      i.analysis.effectiveSourceTier === 'manual_threat' ||
      i.site.priority === 'critical'
  ).length;
  const litRefCount = activeItems.filter(
    (i) => i.analysis.effectiveSourceTier === 'literature_reference'
  ).length;
  const seedCount = activeItems.filter(
    (i) => i.analysis.effectiveSourceTier === 'curated_seed'
  ).length;
  const projCount = activeItems.filter(
    (i) => i.analysis.effectiveSourceTier === 'modeled_projection'
  ).length;

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const sitesSummary = activeItems.map(({ site, analysis }) => ({
        id: site.id,
        nameAr: site.nameAr,
        nameEn: site.nameEn,
        region: site.region,
        morphology: site.morphology,
        sourceTier: analysis.effectiveSourceTier,
        priority: site.priority ?? 'normal',
        crs: site.crsContext,
        utm: analysis.utmCurrent.formatted,
        baselineYear: analysis.baselineEpoch.year,
        targetYear: analysis.targetEpoch.year,
        resolutionM: analysis.targetEpoch.resolutionM,
        uncertaintyM: analysis.targetEpoch.uncertaintyM,
        displacementM: analysis.interval.displacementM,
        annualRateMYr: analysis.interval.annualRateMYr,
        rateUncertaintyMYr: analysis.interval.rateUncertaintyMYr,
        azimuthDeg: analysis.interval.azimuthDeg,
        directionalShiftDeg: analysis.directionalShiftDeg,
        crestHeightM: analysis.targetEpoch.crestHeightM,
        nearestInfra: site.nearestInfra.nameAr,
        infraType: site.nearestInfra.type,
        distanceToInfraM: analysis.risk.distanceM,
        distanceUncertaintyM: analysis.risk.distanceUncertaintyM,
        bearingToInfraDeg: analysis.risk.bearingToInfraDeg,
        riskLevel: analysis.risk.labelAr,
        estimatedYearsToImpact: analysis.risk.estimatedYearsToImpact,
        timeToImpactUncertaintyYr: analysis.risk.timeToImpactUncertaintyYr,
      }));

      const resp = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope,
          question,
          baselineYear,
          targetYear,
          sitesSummary,
        }),
      });

      const parsed = await parseApiJsonResponse<{
        model: string;
        generatedAt: string;
        analysis: StructuredAnalysisResponse;
      }>(resp, '/api/analyze');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorMessage || `فشل طلب التحليل (HTTP ${resp.status}).`);
        return;
      }

      setResult(parsed.data);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر الاتصال بخادم التحليل الجيومورفولوجي.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#252F42] pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              محلل الجيومورفولوجيا الريحية (Gemini Geomorphology Analyst)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              تحليل علمي مقيد حصراً بالبيانات النشطة الحالية، مع توثيق فئة المصدر وحدود عدم اليقين دون أي افتراضات استشعارية غير متصلة.
            </p>
          </div>
        </div>

        {/* Active Context Transparency Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 bg-[#0B0E14] border border-[#20293A] rounded p-3 text-xs">
          <div>
            <div className="text-slate-400 text-[11px]">النطاق الزمني</div>
            <div className="font-mono text-amber-300 tabular-nums mt-0.5">
              {baselineYear} → {targetYear}
            </div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">مرجعية تأسيسية</div>
            <div className="font-mono text-cyan-300 tabular-nums mt-0.5">{seedCount} مواقع</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">معايرة بالأدبيات</div>
            <div className="font-mono text-violet-300 tabular-nums mt-0.5">{litRefCount} مواقع</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">مستوردة موثقة</div>
            <div className="font-mono text-emerald-300 tabular-nums mt-0.5">{verifiedCount} مواقع</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">GEE / مراقبة حرجة</div>
            <div className="font-mono text-rose-300 tabular-nums mt-0.5">{geeAndManualCount} مواقع</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">إسقاطات منمذجة</div>
            <div className="font-mono text-amber-300 tabular-nums mt-0.5">{projCount} مواقع</div>
          </div>
        </div>

        {/* Scope & Prompt Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="analyst-scope" className="block text-xs text-slate-300">
              نطاق التحليل
            </label>
            <select
              id="analyst-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as 'all_active' | 'selected_only')}
              className="w-full px-3 py-2 bg-[#090D14] border border-[#252F42] rounded text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="all_active">كافة المواقع المصفاة ({items.length})</option>
              <option value="selected_only">الموقع المحدد فقط</option>
            </select>
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label htmlFor="analyst-question" className="block text-xs text-slate-300">
              السؤال الجيومورفولوجي / الهندسي
            </label>
            <input
              id="analyst-question"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="w-full px-3 py-2 bg-[#090D14] border border-[#252F42] rounded text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={loading || activeItems.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{loading ? 'جارٍ تشغيل التحليل العلمي...' : 'تشغيل التحليل الجيومورفولوجي'}</span>
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 bg-rose-500/10 border border-rose-500/30 rounded text-xs text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Structured Analysis Readout */}
      {result && (
        <div className="bg-[#121722] border border-[#252F42] rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252F42] pb-3 text-xs text-slate-400">
            <span className="font-semibold text-slate-100">تقرير التحليل الجيومورفولوجي</span>
            <span className="font-mono tabular-nums">
              {result.model} · {new Date(result.generatedAt).toLocaleString('ar-EG')}
            </span>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold text-amber-300">الملخص التنفيذي</h3>
            <p className="text-sm text-slate-200 leading-relaxed">
              {result.analysis.executiveSummaryAr}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-[#20293A]">
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-cyan-300">
                ديناميكية الزحف والتحولات المورفولوجية
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside leading-relaxed">
                {result.analysis.migrationDynamicsAr?.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-rose-300">
                مخاطر التعرض للبنية التحتية والطرق والواحات
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside leading-relaxed">
                {result.analysis.infrastructureExposureAr?.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-amber-300">
                الافتراضات الصريحة وحدود عدم اليقين (±)
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside leading-relaxed">
                {result.analysis.explicitAssumptionsAndUncertaintyAr?.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-emerald-300">
                التوصيات الهندسية وإجراءات التخفيف
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside leading-relaxed">
                {result.analysis.recommendedMitigationAr?.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
