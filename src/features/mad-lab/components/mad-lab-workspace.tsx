'use client';

import { ArrowLeftIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Link } from '@/i18n/navigation';

import { useMushafFont } from '../lib/mushaf-font-store';
import type { MushafFontId } from '../lib/mushaf-layout';
import type {
  LabFocusFilter,
  MadLabFeedbackRecord,
  MadLabSessionDetail,
  MadLabSessionSummary,
  MadLabWorkspaceData,
} from '../types';
import { MadFreeStage } from './mad-free-stage';
import { MadGuidedStage } from './mad-guided-stage';
import { MadHistoryCard } from './mad-history-card';

type MadLabWorkspaceProps = Readonly<{
  data: MadLabWorkspaceData;
}>;

function buildSummaryFromDetail(
  detail: MadLabSessionDetail,
): MadLabSessionSummary {
  let scoredCount = 0;
  let greenCount = 0;
  let yellowCount = 0;
  let redCount = 0;
  for (const target of detail.analysis.targets) {
    if (!target.scored) continue;
    scoredCount += 1;
    if (target.zone === 'green') greenCount += 1;
    if (target.zone === 'yellow') yellowCount += 1;
    if (target.zone === 'red') redCount += 1;
  }
  return {
    id: detail.id,
    pilotVerseId: detail.pilotVerseId,
    verseKey: detail.verseKey,
    surahName: detail.surahName,
    ayahRange: detail.ayahRange,
    mode: detail.mode,
    modelLabel: detail.modelLabel,
    baselineMethod: detail.baselineMethod,
    baselineMs: detail.baselineMs,
    audioDurationMs: detail.audioDurationMs,
    processingMs: detail.processingMs,
    scoredCount,
    greenCount,
    yellowCount,
    redCount,
    feedbackCount: detail.feedback.length,
    createdAt: detail.createdAt,
  };
}

export function MadLabWorkspace({ data }: MadLabWorkspaceProps) {
  const t = useTranslations('mad_lab');
  const [mushafFont, setMushafFont] = useMushafFont();
  const [selectedVerseId, setSelectedVerseId] = useState<string>(
    data.verses[0]?.id ?? '',
  );
  const [focusFilter, setFocusFilter] = useState<LabFocusFilter>('both');
  const [activeTab, setActiveTab] = useState<string>('guided');
  const [activeSession, setActiveSession] =
    useState<MadLabSessionDetail | null>(null);
  const [recentSessions, setRecentSessions] = useState<
    readonly MadLabSessionSummary[]
  >(data.recentSessions);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const selectedVerse = useMemo(
    () =>
      data.verses.find((v) => v.id === selectedVerseId) ??
      data.verses[0] ??
      null,
    [data.verses, selectedVerseId],
  );

  async function submitWavForAnalysis(
    wavBlob: Blob,
    mode: 'guided_pace' | 'free_ai',
  ): Promise<void> {
    if (!selectedVerse) return;
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setActiveTab('free');

    try {
      const form = new FormData();
      form.append('audio', wavBlob, 'recording.wav');
      form.append('pilotVerseId', selectedVerse.id);
      form.append('baselineMethod', 'auto_clip');
      form.append('mode', mode);

      const response = await fetch('/api/pilot/mad-lab/analyze', {
        method: 'POST',
        body: form,
      });
      const payload = (await response.json()) as
        MadLabSessionDetail | { error?: string };
      if (!response.ok || !('analysis' in payload)) {
        setAnalyzeError(
          'error' in payload && payload.error
            ? payload.error
            : t('errors.analyze_failed'),
        );
        return;
      }

      setActiveSession(payload);
      const summary = buildSummaryFromDetail(payload);
      setRecentSessions((prev) => [
        summary,
        ...prev.filter((item) => item.id !== summary.id),
      ]);
    } catch (error: unknown) {
      setAnalyzeError(
        error instanceof Error ? error.message : t('errors.analyze_failed'),
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  async function loadSession(sessionId: string): Promise<void> {
    setAnalyzeError(null);
    const response = await fetch(
      `/api/pilot/mad-lab/sessions/${encodeURIComponent(sessionId)}`,
      { cache: 'no-store' },
    );
    const payload = (await response.json()) as
      MadLabSessionDetail | { error?: string };
    if (!response.ok || !('analysis' in payload)) {
      setAnalyzeError(
        'error' in payload && payload.error
          ? payload.error
          : t('errors.analyze_failed'),
      );
      return;
    }
    setSelectedVerseId(payload.pilotVerseId);
    setActiveSession(payload);
    setActiveTab('free');
  }

  async function deleteSession(sessionId: string): Promise<string | null> {
    try {
      const response = await fetch(
        `/api/pilot/mad-lab/sessions/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        return payload.error ?? t('history.delete_error');
      }
      setRecentSessions((prev) => prev.filter((item) => item.id !== sessionId));
      setActiveSession((prev) => (prev?.id === sessionId ? null : prev));
      return null;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : t('history.delete_error');
    }
  }

  function handleFeedbackSaved(record: MadLabFeedbackRecord): void {
    setActiveSession((prev) => {
      if (prev?.id !== record.sessionId) return prev;
      const others = prev.feedback.filter(
        (item) => item.targetKey !== record.targetKey,
      );
      const nextFeedback = [...others, record];
      const nextDetail = { ...prev, feedback: nextFeedback };
      const summary = buildSummaryFromDetail(nextDetail);
      setRecentSessions((list) =>
        list.map((item) => (item.id === summary.id ? summary : item)),
      );
      return nextDetail;
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {t('title')}
            </h1>
            <Badge variant="secondary">{t('beta_badge')}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Button asChild variant="outline" className="min-h-11">
          <Link href="/teach">
            <ArrowLeftIcon className="me-1.5 size-4" />
            {t('back_to_teach')}
          </Link>
        </Button>
      </div>

      {!selectedVerse ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t('empty_verses_title')}
            </CardTitle>
            <CardDescription>{t('empty_verses_description')}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={selectedVerse.id}
              onValueChange={(nextId) => {
                setSelectedVerseId(nextId);
                setActiveSession(null);
              }}
            >
              <SelectTrigger className="w-full sm:w-80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {data.verses.map((verse) => (
                  <SelectItem key={verse.id} value={verse.id}>
                    {verse.surahName} ({verse.ayahRange}) ·{' '}
                    {verse.targets.length} mad · {verse.ghunnahTargets.length}{' '}
                    ghunnah
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div
              role="group"
              aria-label={t('focus.label')}
              className="flex items-center gap-1 rounded-md border bg-muted/30 p-0.5"
            >
              {(['mad', 'ghunnah', 'both'] as const).map((option) => (
                <Button
                  key={option}
                  type="button"
                  size="sm"
                  variant={focusFilter === option ? 'default' : 'ghost'}
                  className="h-8 px-2.5 text-xs"
                  onClick={() => setFocusFilter(option)}
                >
                  {t(`focus.${option}`)}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {t('mushaf.font_label')}
              </span>
              <Select
                value={mushafFont}
                onValueChange={(next) => setMushafFont(next as MushafFontId)}
              >
                <SelectTrigger className="w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="kfgqpc_hafs">
                    {t('mushaf.font_kfgqpc_hafs')}
                  </SelectItem>
                  <SelectItem value="amiri_quran">
                    {t('mushaf.font_amiri_quran')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="flex flex-wrap">
              <TabsTrigger value="guided">{t('tabs.guided')}</TabsTrigger>
              <TabsTrigger value="free">{t('tabs.free')}</TabsTrigger>
              <TabsTrigger value="streaming" disabled>
                {t('tabs.streaming')}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="guided" className="mt-4">
              <MadGuidedStage
                verse={selectedVerse}
                focusFilter={focusFilter}
                mushafFont={mushafFont}
                isAnalyzing={isAnalyzing}
                onAuditRecordedWav={(blob) =>
                  void submitWavForAnalysis(blob, 'guided_pace')
                }
              />
            </TabsContent>

            <TabsContent value="free" className="mt-4">
              <MadFreeStage
                verse={selectedVerse}
                focusFilter={focusFilter}
                mushafFont={mushafFont}
                session={activeSession}
                isAnalyzing={isAnalyzing}
                analyzeError={analyzeError}
                onAnalyzeWav={(blob) =>
                  void submitWavForAnalysis(blob, 'free_ai')
                }
                onRefreshSession={(id) => void loadSession(id)}
                onFeedbackSaved={handleFeedbackSaved}
              />
            </TabsContent>
          </Tabs>

          {recentSessions.length > 0 ? (
            <MadHistoryCard
              sessions={recentSessions}
              activeSessionId={activeSession?.id ?? null}
              onSelectSession={(id) => void loadSession(id)}
              onDeleteSession={deleteSession}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
