'use client';

import { MicIcon, SparklesIcon, SquareIcon } from 'lucide-react';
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
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';

import {
  buildGuidedPaceSchedule,
  evaluateGuidedFrame,
  TEMPO_PRESETS,
} from '../lib/guided-pace-engine';
import {
  type LiveVoiceFrame,
  type MadAudioCaptureHandle,
  startMadAudioCapture,
} from '../lib/mad-audio-engine';
import { mergeVerseTargetsByFocus } from '../lib/mad-target-display';
import { MUSHAF_FONT_CLASS, type MushafFontId } from '../lib/mushaf-layout';
import type {
  LabFocusFilter,
  LiveMadMeterEvent,
  MadLabVerseData,
  MadZone,
} from '../types';
import { MadVerseDisplay } from './mad-verse-display';

type MadGuidedStageProps = Readonly<{
  verse: MadLabVerseData;
  focusFilter: LabFocusFilter;
  mushafFont: MushafFontId;
  isAnalyzing: boolean;
  onAuditRecordedWav: (wavBlob: Blob) => void;
}>;

const WINDOW_AHEAD_MS = 3200;
const WINDOW_BEHIND_MS = 800;

const METER_BAR_CLASS: Readonly<Record<LiveMadMeterEvent['zone'], string>> = {
  yellow: 'bg-amber-400',
  green: 'bg-emerald-500',
  red: 'bg-rose-500',
  info: 'bg-sky-500/70',
};

export function MadGuidedStage({
  verse,
  focusFilter,
  mushafFont,
  isAnalyzing,
  onAuditRecordedWav,
}: MadGuidedStageProps) {
  const t = useTranslations('mad_lab');
  const [harakatMs, setHarakatMs] = useState<number>(200);
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [recordedWav, setRecordedWav] = useState<Blob | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [meterEvent, setMeterEvent] = useState<LiveMadMeterEvent>({
    targetKey: null,
    label: null,
    ruleCode: null,
    elapsedMs: 0,
    elapsedHarakat: 0,
    expectedMinHarakat: null,
    expectedMaxHarakat: null,
    fillRatio: 0,
    isVoiced: false,
    status: 'idle',
    zone: 'info',
  });

  const captureRef = useRef<MadAudioCaptureHandle | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const voiceRef = useRef<LiveVoiceFrame>({
    rmsDb: -120,
    zcr: 0,
    isVoiced: false,
    voiceHoldMs: 0,
  });
  const cueZonesRef = useRef<Record<string, MadZone>>({});
  const [cueZones, setCueZones] = useState<Record<string, MadZone>>({});

  const visibleTargets = useMemo(
    () => mergeVerseTargetsByFocus(verse, focusFilter),
    [verse, focusFilter],
  );

  const schedule = useMemo(
    () => buildGuidedPaceSchedule(visibleTargets, harakatMs),
    [visibleTargets, harakatMs],
  );

  function stopLoopAndCapture(keepBlob: boolean): void {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const handle = captureRef.current;
    captureRef.current = null;
    setIsRunning(false);
    if (!handle) return;
    if (!keepBlob) {
      handle.cancel();
      return;
    }
    void handle.stop().then((result) => {
      setRecordedWav(result.blob);
    });
  }

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      captureRef.current?.cancel();
      captureRef.current = null;
    };
  }, []);

  async function handleStart(): Promise<void> {
    setMicError(null);
    setRecordedWav(null);
    cueZonesRef.current = {};
    setCueZones({});
    voiceRef.current = { rmsDb: -120, zcr: 0, isVoiced: false, voiceHoldMs: 0 };

    try {
      const handle = await startMadAudioCapture({
        onVoiceFrame: (frame) => {
          voiceRef.current = frame;
        },
      });
      captureRef.current = handle;
      startTimeRef.current = performance.now();
      setIsRunning(true);

      const tick = (now: number): void => {
        const nextElapsed = now - startTimeRef.current;
        setElapsedMs(nextElapsed);
        const voice = voiceRef.current;
        const ev = evaluateGuidedFrame(
          schedule,
          nextElapsed,
          voice.isVoiced,
          voice.voiceHoldMs,
        );
        setMeterEvent(ev);
        if (ev.targetKey && ev.isVoiced && ev.zone !== 'info') {
          const prev = cueZonesRef.current[ev.targetKey];
          if (ev.zone === 'red' || prev !== 'red') {
            cueZonesRef.current[ev.targetKey] = ev.zone;
            setCueZones({ ...cueZonesRef.current });
          }
        }
        if (nextElapsed >= schedule.totalDurationMs) {
          stopLoopAndCapture(true);
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (error: unknown) {
      setMicError(
        error instanceof Error ? error.message : t('errors.mic_denied'),
      );
    }
  }

  const windowStart = elapsedMs - WINDOW_BEHIND_MS;
  const windowSpan = WINDOW_BEHIND_MS + WINDOW_AHEAD_MS;
  const playheadPct = (WINDOW_BEHIND_MS / windowSpan) * 100;

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">{t('guided.title')}</CardTitle>
            <CardDescription>{t('guided.description')}</CardDescription>
          </div>
          <Badge variant="outline">{t('guided.live_badge')}</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {TEMPO_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              type="button"
              size="sm"
              disabled={isRunning}
              variant={harakatMs === preset.harakatMs ? 'default' : 'outline'}
              onClick={() => setHarakatMs(preset.harakatMs)}
            >
              {t(`guided.presets.${preset.id}`)} ({preset.harakatMs}ms)
            </Button>
          ))}
          <div className="flex min-w-44 flex-1 items-center gap-3 ps-2">
            <Slider
              disabled={isRunning}
              min={120}
              max={320}
              step={10}
              value={[harakatMs]}
              onValueChange={(vals) => {
                const next = vals[0];
                if (typeof next === 'number') setHarakatMs(next);
              }}
            />
            <span className="w-16 font-mono text-xs text-muted-foreground">
              {harakatMs} ms/h
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        <MadVerseDisplay
          verseKey={verse.verseKey}
          surahName={verse.surahName}
          ayahRange={verse.ayahRange}
          arabicTextNormalized={verse.arabicTextNormalized}
          words={verse.words}
          targets={visibleTargets}
          zoneByTargetKey={cueZones}
          selectedTargetKey={null}
          activeTargetKey={meterEvent.targetKey}
          mushafFont={mushafFont}
        />

        {/* Guided mad duration timeline track */}
        <div className="space-y-2">
          <div className="relative h-28 w-full overflow-hidden rounded-lg border bg-slate-950">
            {/* Playhead line */}
            <div
              className="absolute inset-y-0 z-20 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]"
              style={{ left: `${playheadPct}%` }}
            />
            {/* Sweet-spot cue blocks */}
            {schedule.cues.map((cue) => {
              const leftPct = ((cue.startMs - windowStart) / windowSpan) * 100;
              const widthPct = ((cue.endMs - cue.startMs) / windowSpan) * 100;
              const overflowPct =
                ((cue.overflowEndMs - cue.endMs) / windowSpan) * 100;
              if (leftPct + widthPct + overflowPct < -5 || leftPct > 105) {
                return null;
              }
              const isCurrent = meterEvent.targetKey === cue.targetKey;
              return (
                <div
                  key={cue.targetKey}
                  className="absolute top-1/2 flex -translate-y-1/2 items-center"
                  style={{
                    left: `${leftPct}%`,
                    width: `${widthPct + overflowPct}%`,
                  }}
                >
                  <div
                    className={cn(
                      'flex h-12 items-center justify-center rounded-s-md border border-emerald-300/70 bg-emerald-500/80 px-2 text-xs font-semibold text-white transition-transform',
                      isCurrent && 'ring-2 ring-white',
                    )}
                    style={{
                      width: `${(widthPct / (widthPct + overflowPct)) * 100}%`,
                    }}
                  >
                    <span
                      dir="rtl"
                      lang="ar"
                      className={cn(
                        'truncate text-lg',
                        MUSHAF_FONT_CLASS[mushafFont],
                      )}
                    >
                      {verse.words[cue.wordIndex] ?? cue.surfaceText}
                    </span>
                    <span className="ms-1.5 font-mono text-[10px] opacity-90">
                      {cue.minHarakat === cue.maxHarakat
                        ? `${cue.minHarakat}h`
                        : `${cue.minHarakat}-${cue.maxHarakat}h`}
                    </span>
                  </div>
                  <div
                    className="h-12 rounded-e-md border border-s-0 border-rose-300/50 bg-rose-500/35"
                    style={{
                      width: `${(overflowPct / (widthPct + overflowPct)) * 100}%`,
                    }}
                  />
                </div>
              );
            })}
            <div className="pointer-events-none absolute start-3 bottom-1.5 text-[10px] text-slate-300">
              {t('guided.legend')}
            </div>
          </div>

          {/* Live hold gauge */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">
                {meterEvent.targetKey
                  ? t('guided.active_target', {
                      label: meterEvent.label ?? meterEvent.targetKey,
                      harakat: meterEvent.elapsedHarakat.toFixed(1),
                    })
                  : t('guided.hold_meter_idle', {
                      harakat: meterEvent.elapsedHarakat.toFixed(1),
                    })}
              </span>
              <Badge
                variant={
                  meterEvent.zone === 'red' ? 'destructive' : 'secondary'
                }
              >
                {t(`zones.${meterEvent.zone}`)}
              </Badge>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
              <m.div
                className={cn(
                  'h-full rounded-full transition-colors',
                  METER_BAR_CLASS[meterEvent.zone],
                )}
                animate={{
                  width: `${Math.round(meterEvent.fillRatio * 100)}%`,
                }}
                transition={{ duration: 0.05, ease: 'linear' }}
              />
            </div>
          </div>
        </div>

        {micError ? (
          <p role="alert" className="text-sm text-destructive">
            {micError}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          {isRunning ? (
            <Button
              type="button"
              variant="destructive"
              onClick={() => stopLoopAndCapture(true)}
            >
              <SquareIcon className="me-1.5 size-4" />
              {t('guided.stop')}
            </Button>
          ) : (
            <Button type="button" onClick={() => void handleStart()}>
              <MicIcon className="me-1.5 size-4" />
              {t('guided.start')}
            </Button>
          )}
          {recordedWav && !isRunning ? (
            <Button
              type="button"
              variant="secondary"
              disabled={isAnalyzing}
              onClick={() => onAuditRecordedWav(recordedWav)}
            >
              <SparklesIcon className="me-1.5 size-4" />
              {isAnalyzing ? t('free.analyzing') : t('guided.audit_with_ai')}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
