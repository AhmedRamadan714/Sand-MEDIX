import React from 'react';
import { DataSourceTier, MonitoringPriority, RiskLevel } from '../types/dune';

export function SourceTierLabel({ tier }: { tier: DataSourceTier }) {
  const map: Record<DataSourceTier, { glyph: string; text: string; colorClass: string }> = {
    verified_import: {
      glyph: '◆',
      text: 'بيانات مستوردة موثقة (Verified Import)',
      colorClass: 'text-emerald-400',
    },
    gee_extraction: {
      glyph: '◈',
      text: 'استخراج فضائي آلي (GEE Satellite Extraction)',
      colorClass: 'text-sky-300',
    },
    manual_threat: {
      glyph: '⚑',
      text: 'رسم يدوي حرج (Manual Threat Drawing)',
      colorClass: 'text-rose-400',
    },
    literature_reference: {
      glyph: '◈',
      text: 'مرجع معاير بالأدبيات (Literature-Calibrated Reference)',
      colorClass: 'text-violet-300',
    },
    curated_seed: {
      glyph: '●',
      text: 'بيانات مرجعية تأسيسية (Curated Seed)',
      colorClass: 'text-cyan-400',
    },
    modeled_projection: {
      glyph: '▲',
      text: 'تقدير تحليلي منمذج (Modeled Projection)',
      colorClass: 'text-amber-400',
    },
  };
  const cfg = map[tier];
  return (
    <span className={`inline-flex items-start gap-1.5 text-xs font-medium leading-snug ${cfg.colorClass}`}>
      <span aria-hidden="true" className="text-[10px] shrink-0 mt-0.5">
        {cfg.glyph}
      </span>
      <span className="break-words">{cfg.text}</span>
    </span>
  );
}

export function PriorityBadge({ priority }: { priority?: MonitoringPriority }) {
  if (priority !== 'critical' && priority !== 'high') return null;
  const isCritical = priority === 'critical';
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
        isCritical ? 'text-rose-300' : 'text-amber-300'
      }`}
    >
      <span aria-hidden="true">{isCritical ? '⚑' : '▲'}</span>
      <span>{isCritical ? 'أولوية قصوى — مراقبة حرجة' : 'أولوية مرتفعة'}</span>
    </span>
  );
}

export function RiskLevelLabel({ level, labelAr }: { level: RiskLevel; labelAr: string }) {
  const map: Record<RiskLevel, { glyph: string; colorClass: string }> = {
    critical: { glyph: '✖', colorClass: 'text-rose-400' },
    high: { glyph: '▲', colorClass: 'text-amber-400' },
    moderate: { glyph: '◆', colorClass: 'text-sky-400' },
    low: { glyph: '●', colorClass: 'text-emerald-400' },
  };
  const cfg = map[level];
  return (
    <span className={`inline-flex items-start gap-1.5 text-xs font-medium leading-snug ${cfg.colorClass}`}>
      <span aria-hidden="true" className="text-[10px] shrink-0 mt-0.5">
        {cfg.glyph}
      </span>
      <span className="break-words">{labelAr}</span>
    </span>
  );
}
