'use client';

import { MicIcon, SquareIcon } from 'lucide-react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';

import {
  type LiveVoiceFrame,
  type MadAudioCaptureHandle,
  startMadAudioCapture,
} from '../lib/mad-audio-engine';
import {
  filterAnalysisTargetsByFocus,
  mergeVerseTargetsByFocus,
} from '../lib/mad-target-display';
import {
  buildSingleTargetWordSegments,
  type MushafFontId,
} from '../lib/mushaf-layout';
import type {
  LabFocusFilter,
  MadLabSessionDetail,
  MadLabVerseData,
  MadTargetAnalysis,
  MadZone,
} from '../types';
import {
  MadAudioPlayer,
  type MadSegmentPlaybackRequest,
} from './mad-audio-player';
import { MadFeedbackPanel } from './mad-feedback-panel';
import { MadTargetResultCard } from './mad-target-result-card';
import { MadVerseDisplay } from './mad-verse-display';

type MadFreeStageProps = Readonly<{
  verse: MadLabVerseData;
  focusFilter: LabFocusFilter;
  mushafFont: MushafFontId;
  session: MadLabSessionDetail | null;
  isAnalyzing: boolean;
  analyzeError: string | null;
  onAnalyzeWav: (wavBlob: Blob) => void;
  onRefreshSession: (sessionId: string) => void;
  onFeedbackSaved: (feedback: MadLabSessionDetail['feedback'][number]) => void;
}>;

const HOLD_PREVIEW_MAX_HARAKAT = 6;
const HOLD_REFERENCE_MS = 200;

function computeLiveHoldTone(harakat: number): string {
  if (harakat > 3.5) return 'bg-rose-500';
  if (harakat >= 1.5) return 'bg-emerald-500';
  return 'bg-amber-400';
}

export function MadFreeStage({
  verse,
  focusFilter,
  mushafFont,
  session,
  isAnalyzing,
  analyzeError,
  onAnalyzeWav,
  onRefreshSession,
  onFeedbackSaved,
}: MadFreeStageProps) {
  const t = useTranslations('mad_lab');
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [liveFrame, setLiveFrame] = useState<LiveVoiceFrame>({
    rmsDb: -120,
    zcr: 0,
    isVoiced: false,
    voiceHoldMs: 0,
  });
  const [selectedTargetKey, setSelectedTargetKey] = useState<string | null>(
    null,
  );
  const [segmentRequest, setSegmentRequest] =
    useState<MadSegmentPlaybackRequest | null>(null);
  const captureRef = useRef<MadAudioCaptureHandle | null>(null);

  useEffect(() => {
    return () => {
      captureRef.current?.cancel();
      captureRef.current = null;
    };
  }, []);

  const allTargets = useMemo(
    () => session?.analysis.targets ?? [],
    [session?.analysis.targets],
  );
  const targets = useMemo(
    () => filterAnalysisTargetsByFocus(allTargets, focusFilter),
    [allTargets, focusFilter],
  );
  const verseTargets = useMemo(
    () => mergeVerseTargetsByFocus(verse, focusFilter),
    [verse, focusFilter],
  );
  const maxDurationMs = useMemo(() => {
    const vals = targets
      .map((item) => item.duration_ms ?? 0)
      .filter((v) => v > 0);
    return vals.length > 0 ? Math.max(...vals, 600) : 600;
  }, [targets]);

  const zoneByTargetKey = useMemo(() => {
    const map: Record<string, MadZone> = {};
    for (const item of targets) {
      map[item.target_key] = item.zone;
    }
    return map;
  }, [targets]);

  const feedbackByKey = useMemo(() => {
    const map: Record<string, MadLabSessionDetail['feedback'][number]> = {};
    for (const fb of session?.feedback ?? []) {
      map[fb.targetKey] = fb;
    }
    return map;
  }, [session?.feedback]);

  const activeTarget: MadTargetAnalysis | null = useMemo(() => {
    if (targets.length === 0) return null;
    return (
      targets.find((item) => item.target_key === selectedTargetKey) ??
      targets[0] ??
      null
    );
  }, [selectedTargetKey, targets]);

  async function handleStartRecord(): Promise<void> {
    setMicError(null);
    try {
      const handle = await startMadAudioCapture({
        onVoiceFrame: (frame) => setLiveFrame(frame),
      });
      captureRef.current = handle;
      setIsRecording(true);
    } catch (error: unknown) {
      setMicError(
        error instanceof Error ? error.message : t('errors.mic_denied'),
      );
    }
  }

  async function handleStopAndAnalyze(): Promise<void> {
    const handle = captureRef.current;
    captureRef.current = null;
    setIsRecording(false);
    if (!handle) return;
    const { blob } = await handle.stop();
    onAnalyzeWav(blob);
  }

  function handleSelectAndPlay(target: MadTargetAnalysis): void {
    setSelectedTargetKey(target.target_key);
    if (target.start_ms !== null && target.end_ms !== null) {
      setSegmentRequest({
        startMs: target.start_ms,
        endMs: target.end_ms,
        nonce: Date.now(),
      });
    }
  }

  const holdHarakat = liveFrame.isVoiced
    ? liveFrame.voiceHoldMs / HOLD_REFERENCE_MS
    : 0;
  const holdPct = Math.min(100, (holdHarakat / HOLD_PREVIEW_MAX_HARAKAT) * 100);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">{t('free.title')}</CardTitle>
              <CardDescription>{t('free.description')}</CardDescription>
            </div>
            <Badge variant="outline">{t('free.model_badge')}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <MadVerseDisplay
            verseKey={verse.verseKey}
            surahName={verse.surahName}
            ayahRange={verse.ayahRange}
            arabicTextNormalized={verse.arabicTextNormalized}
            words={verse.words}
            targets={verseTargets}
            zoneByTargetKey={isRecording ? {} : zoneByTargetKey}
            selectedTargetKey={
              isRecording ? null : (activeTarget?.target_key ?? null)
            }
            activeTargetKey={null}
            mushafFont={mushafFont}
            onSelectTarget={
              isRecording
                ? undefined
                : (key) => {
                    const found = targets.find(
                      (item) => item.target_key === key,
                    );
                    if (found) handleSelectAndPlay(found);
                    else setSelectedTargetKey(key);
                  }
            }
          />

          {/* Live hold gauge during free recording */}
          {isRecording ? (
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">
                  {t('free.live_hold_label', {
                    harakat: holdHarakat.toFixed(1),
                  })}
                </span>
                <span className="font-mono text-muted-foreground">
                  {Math.round(liveFrame.voiceHoldMs)} ms
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                <m.div
                  className={cn(
                    'h-full rounded-full transition-colors',
                    computeLiveHoldTone(holdHarakat),
                  )}
                  animate={{ width: `${holdPct}%` }}
                  transition={{ duration: 0.05, ease: 'linear' }}
                />
              </div>
            </div>
          ) : null}

          {micError ? (
            <p role="alert" className="text-sm text-destructive">
              {micError}
            </p>
          ) : null}
          {analyzeError ? (
            <p role="alert" className="text-sm text-destructive">
              {analyzeError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            {isRecording ? (
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleStopAndAnalyze()}
              >
                <SquareIcon className="me-1.5 size-4" />
                {t('free.stop_and_analyze')}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={isAnalyzing}
                onClick={() => void handleStartRecord()}
              >
                <MicIcon className="me-1.5 size-4" />
                {isAnalyzing ? t('free.analyzing') : t('free.start_record')}
              </Button>
            )}
            {session ? (
              <span className="text-xs text-muted-foreground">
                {t('free.session_meta', {
                  model: session.modelLabel ?? 'v_final',
                  baseline: session.baselineMs ?? 0,
                  refs: session.analysis.reference_count,
                  procSec: ((session.processingMs ?? 0) / 1000).toFixed(1),
                })}
              </span>
            ) : null}
          </div>

          {session?.audioUrl ? (
            <MadAudioPlayer
              audioUrl={session.audioUrl}
              durationMsHint={session.audioDurationMs}
              segmentRequest={segmentRequest}
              onRefreshUrl={() => onRefreshSession(session.id)}
            />
          ) : null}
        </CardContent>
      </Card>

      {session ? (
        <div className="grid gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle className="text-base">{t('results.title')}</CardTitle>
              <CardDescription>{t('results.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {targets.map((target) => (
                <MadTargetResultCard
                  key={target.target_key}
                  target={target}
                  wordSegments={buildSingleTargetWordSegments({
                    arabicTextNormalized: verse.arabicTextNormalized,
                    words: verse.words,
                    target,
                  })}
                  mushafFont={mushafFont}
                  maxDurationMs={maxDurationMs}
                  isSelected={activeTarget?.target_key === target.target_key}
                  feedback={feedbackByKey[target.target_key] ?? null}
                  onSelect={handleSelectAndPlay}
                />
              ))}
            </CardContent>
          </Card>

          <div className="lg:col-span-2">
            {activeTarget ? (
              <MadFeedbackPanel
                key={`${session.id}-${activeTarget.target_key}`}
                sessionId={session.id}
                target={activeTarget}
                fullWord={
                  verse.words[activeTarget.word_index] ??
                  activeTarget.target_surface_text
                }
                mushafFont={mushafFont}
                existing={feedbackByKey[activeTarget.target_key] ?? null}
                onSaved={onFeedbackSaved}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
