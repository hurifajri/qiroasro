'use client';

import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  InfoIcon,
  XCircleIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
import { MUSHAF_FONT_CLASS, type MushafFontId } from '../lib/mushaf-layout';
import type { MadLabFeedbackRecord, MadTargetAnalysis } from '../types';

type MadFeedbackPanelProps = Readonly<{
  sessionId: string;
  target: MadTargetAnalysis;
  fullWord: string;
  mushafFont: MushafFontId;
  existing: MadLabFeedbackRecord | null;
  onSaved: (record: MadLabFeedbackRecord) => void;
}>;

const HARAKAT_CHOICES = [1, 2, 3, 4, 5, 6] as const;

export function MadFeedbackPanel({
  sessionId,
  target,
  fullWord,
  mushafFont,
  existing,
  onSaved,
}: MadFeedbackPanelProps) {
  const t = useTranslations('mad_lab');
  const [agreesWithAi, setAgreesWithAi] = useState<boolean>(
    existing?.agreesWithAi ?? true,
  );
  const [harakat, setHarakat] = useState<number | null>(
    existing?.teacherPerceivedHarakat ?? null,
  );
  const [note, setNote] = useState<string>(existing?.note ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  async function handleSave(): Promise<void> {
    setIsSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      const response = await fetch(
        `/api/pilot/mad-lab/sessions/${encodeURIComponent(sessionId)}/feedback`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetKey: target.target_key,
            agreesWithAi,
            teacherPerceivedHarakat: harakat,
            note: note.trim().length > 0 ? note.trim() : null,
          }),
        },
      );
      const data = (await response.json()) as
        MadLabFeedbackRecord | { error?: string };
      if (!response.ok || !('id' in data)) {
        setError(
          'error' in data && data.error ? data.error : t('feedback.save_error'),
        );
        return;
      }
      onSaved(data);
      setSavedNotice(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('feedback.save_error'));
    } finally {
      setIsSaving(false);
    }
  }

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

  return (
    <Card className="lg:sticky lg:top-4">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{t('feedback.title')}</CardTitle>
          <Badge variant={target.zone === 'red' ? 'destructive' : 'secondary'}>
            {zoneLabel}
          </Badge>
        </div>
        <CardDescription>
          <span
            dir="rtl"
            lang="ar"
            className={cn(
              'text-xl text-foreground',
              MUSHAF_FONT_CLASS[mushafFont],
            )}
          >
            {fullWord}
          </span>{' '}
          · {target.label} · {target.rule_code ?? ''}
          {isGhunnah && target.ghunnah_level ? (
            <Badge variant="outline" className="ms-1.5 text-[10px]">
              {t(`ghunnah_levels.${target.ghunnah_level}`)}
            </Badge>
          ) : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-0.5">
              <p className="text-muted-foreground">
                {t('results.ai_metric_title')}
              </p>
              <p className="text-sm font-semibold text-foreground">
                {aiHarakat !== null ? `~${aiHarakat} h` : '—'}
              </p>
              <p className="font-mono text-[11px] text-muted-foreground">
                {target.duration_ms !== null
                  ? `${Math.round(target.duration_ms)} ms`
                  : '—'}
                {aiRatio !== null ? ` · ${aiRatio}×` : ''}
              </p>
            </div>
            <div className="space-y-0.5 border-s ps-2.5">
              <p className="text-muted-foreground">
                {t('results.expected_metric_title')}
              </p>
              <p className="text-sm font-semibold text-foreground">
                {isIdzhar
                  ? t('results.expected_idzhar')
                  : `${expectedHarakat} h`}
              </p>
              <p className="font-mono text-[11px] text-muted-foreground">
                {target.baseline_ms !== null
                  ? `base ${Math.round(target.baseline_ms)} ms`
                  : '—'}
              </p>
            </div>
          </div>
          <p className="border-t pt-2 text-[11px] leading-relaxed text-muted-foreground">
            {t('results.ratio_explainer')}
          </p>
        </div>

        {borderlineKey ? (
          <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs leading-relaxed text-amber-950 dark:text-amber-100">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span>{t(`borderline_notes.${borderlineKey}`)}</span>
          </div>
        ) : null}

        {infoNoteKey ? (
          <div className="flex items-start gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs leading-relaxed text-sky-950 dark:text-sky-100">
            <InfoIcon className="mt-0.5 size-4 shrink-0" />
            <span>{t(`info_notes.${infoNoteKey}`)}</span>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant={agreesWithAi ? 'default' : 'outline'}
            onClick={() => setAgreesWithAi(true)}
          >
            <CheckCircle2Icon className="me-1.5 size-4" />
            {t('feedback.agree')}
          </Button>
          <Button
            type="button"
            variant={!agreesWithAi ? 'destructive' : 'outline'}
            onClick={() => setAgreesWithAi(false)}
          >
            <XCircleIcon className="me-1.5 size-4" />
            {t('feedback.disagree')}
          </Button>
        </div>

        <div className="space-y-2">
          <Label>{t('feedback.harakat_label')}</Label>
          <div className="grid grid-cols-6 gap-1.5">
            {HARAKAT_CHOICES.map((val) => (
              <Button
                key={val}
                type="button"
                size="sm"
                variant={harakat === val ? 'default' : 'outline'}
                onClick={() => setHarakat(harakat === val ? null : val)}
              >
                {val}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mad-feedback-note">{t('feedback.note_label')}</Label>
          <Textarea
            id="mad-feedback-note"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('feedback.note_placeholder')}
          />
        </div>

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
        {savedNotice ? (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">
            {t('feedback.saved')}
          </p>
        ) : null}

        <Button
          type="button"
          className="w-full"
          disabled={isSaving}
          onClick={() => void handleSave()}
        >
          {isSaving ? t('feedback.saving') : t('feedback.save')}
        </Button>
      </CardContent>
    </Card>
  );
}
