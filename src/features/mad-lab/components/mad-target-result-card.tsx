'use client';

import { AlertTriangleIcon, InfoIcon, PlayIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment } from 'react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

import {
  formatAiHarakat,
  formatAiRatio,
  formatExpectedHarakat,
  isGhunnahTarget,
  isIdzharRule,
  isWaqafFlexibleRule,
  resolveBorderlineHintKey,
  resolveCalibratedHarakat,
  resolveInfoNoteKey,
} from '../lib/mad-target-display';
import {
  MAD_SEGMENT_TEXT_COLOR,
  MUSHAF_FONT_CLASS,
  type MushafFontId,
  type MushafWordSegment,
} from '../lib/mushaf-layout';
import type {
  MadLabFeedbackRecord,
  MadTargetAnalysis,
  MadZone,
} from '../types';

type MadTargetResultCardProps = Readonly<{
  target: MadTargetAnalysis;
  wordSegments: readonly MushafWordSegment[];
  mushafFont: MushafFontId;
  maxDurationMs: number;
  isSelected: boolean;
  feedback: MadLabFeedbackRecord | null;
  onSelect: (target: MadTargetAnalysis) => void;
}>;

const BAR_CLASS_BY_ZONE: Readonly<Record<MadZone, string>> = {
  green: 'bg-emerald-500',
  yellow: 'bg-amber-400',
  red: 'bg-rose-500',
  abstain: 'bg-muted-foreground/40',
  info: 'bg-sky-500/75',
};

function formatDurationSummary(
  target: Pick<MadTargetAnalysis, 'duration_ms' | 'baseline_ms'>,
  formatPair: (durMs: number, baseMs: number) => string,
): string {
  if (target.duration_ms !== null && target.baseline_ms !== null) {
    return formatPair(
      Math.round(target.duration_ms),
      Math.round(target.baseline_ms),
    );
  }
  if (target.duration_ms !== null) {
    return `${Math.round(target.duration_ms)} ms`;
  }
  return '—';
}

function TargetWordSegments({
  segments,
  zone,
}: Readonly<{
  segments: readonly MushafWordSegment[];
  zone: MadZone;
}>) {
  return (
    <>
      {segments.map((segment, segIdx) => {
        if (segment.kind === 'plain') {
          return <Fragment key={`p-${segIdx}`}>{segment.text}</Fragment>;
        }
        return (
          <span
            key={`${segment.targetKey}-${segIdx}`}
            className={MAD_SEGMENT_TEXT_COLOR[zone]}
          >
            {segment.text}
          </span>
        );
      })}
    </>
  );
}

export function MadTargetResultCard({
  target,
  wordSegments,
  mushafFont,
  maxDurationMs,
  isSelected,
  feedback,
  onSelect,
}: MadTargetResultCardProps) {
  const t = useTranslations('mad_lab');
  const dur = target.duration_ms ?? 0;
  const widthPct = dur > 0 ? Math.max(4, (dur / maxDurationMs) * 100) : 0;
  const aiRatio = formatAiRatio(target.ratio);
  const aiHarakat = formatAiHarakat(resolveCalibratedHarakat(target));
  const expectedHarakat = formatExpectedHarakat(target);
  const isWaqafFlexible = isWaqafFlexibleRule(target.rule_code);
  const isGhunnah = isGhunnahTarget(target);
  const isIdzhar = isIdzharRule(target.rule_code);
  const infoNoteKey = resolveInfoNoteKey(target);
  const borderlineKey = resolveBorderlineHintKey(target);
  const zoneLabel =
    isWaqafFlexible && target.zone === 'info'
      ? t('zones.info_waqaf')
      : t(`zones.${target.zone}`);
  let expectedLabel = t('results.expected_harakat', {
    harakat: expectedHarakat,
  });
  if (isWaqafFlexible) {
    expectedLabel = t('results.expected_waqaf_harakat', {
      harakat: expectedHarakat,
    });
  } else if (isIdzhar) {
    expectedLabel = t('results.expected_idzhar');
  }
  const msSummary = formatDurationSummary(target, (durMs, baseMs) =>
    t('results.ms_summary', { durMs, baseMs }),
  );

  return (
    <button
      type="button"
      onClick={() => onSelect(target)}
      className={cn(
        'w-full space-y-2 rounded-lg border p-3 text-start transition-colors hover:bg-muted/40',
        isSelected && 'border-primary bg-muted/30',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <PlayIcon className="size-3.5 text-muted-foreground" />
          <span
            dir="rtl"
            lang="ar"
            className={cn('text-xl', MUSHAF_FONT_CLASS[mushafFont])}
          >
            <TargetWordSegments segments={wordSegments} zone={target.zone} />
          </span>
          <span className="text-muted-foreground">{target.label}</span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {target.rule_code ?? ''}
          </span>
          {isGhunnah && target.ghunnah_level ? (
            <Badge variant="outline" className="text-[10px]">
              {t(`ghunnah_levels.${target.ghunnah_level}`)}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {feedback ? (
            <Badge variant="outline">
              {feedback.agreesWithAi
                ? t('feedback.agreed_badge')
                : t('feedback.disagreed_badge')}
            </Badge>
          ) : null}
          <Badge variant={target.zone === 'red' ? 'destructive' : 'secondary'}>
            {zoneLabel}
          </Badge>
        </div>
      </div>

      <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            'h-full rounded-full transition-all',
            BAR_CLASS_BY_ZONE[target.zone],
          )}
          style={{ width: `${widthPct}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">
          {aiHarakat !== null
            ? t('results.ai_harakat', { harakat: aiHarakat })
            : t('results.ai_harakat_empty')}
        </span>
        <span className="text-muted-foreground">{expectedLabel}</span>
      </div>

      <div className="flex flex-wrap justify-between font-mono text-[11px] text-muted-foreground">
        <span>{msSummary}</span>
        <span>{aiRatio !== null ? `${aiRatio}×` : '—'}</span>
      </div>

      {borderlineKey ? (
        <p className="flex items-start gap-1.5 rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-950 dark:text-amber-100">
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
          <span>{t(`borderline_notes.${borderlineKey}`)}</span>
        </p>
      ) : null}

      {infoNoteKey ? (
        <p className="flex items-start gap-1.5 rounded-md bg-sky-500/10 px-2 py-1.5 text-[11px] leading-snug text-sky-950 dark:text-sky-100">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
          <span>{t(`info_notes.${infoNoteKey}`)}</span>
        </p>
      ) : null}
    </button>
  );
}
