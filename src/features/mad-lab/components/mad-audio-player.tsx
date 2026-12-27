'use client';

import { PauseIcon, PlayIcon, RotateCcwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import WaveSurfer from 'wavesurfer.js';

import { Button } from '@/components/ui/button';

export type MadSegmentPlaybackRequest = Readonly<{
  startMs: number;
  endMs: number;
  nonce: number;
}>;

type PlaybackPaddingMode = 'tight' | 'context';

type MadAudioPlayerProps = Readonly<{
  audioUrl: string;
  durationMsHint: number | null;
  segmentRequest: MadSegmentPlaybackRequest | null;
  onRefreshUrl?: () => void;
}>;

const PADDING_MS_BY_MODE: Readonly<
  Record<PlaybackPaddingMode, Readonly<{ start: number; end: number }>>
> = {
  tight: { start: 60, end: 15 },
  context: { start: 200, end: 200 },
};

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const min = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${min}:${String(rem).padStart(2, '0')}`;
}

function computeOverlayBounds(
  segmentRequest: MadSegmentPlaybackRequest | null,
  durationSec: number,
): Readonly<{ leftPct: number; widthPct: number }> | null {
  if (!segmentRequest || durationSec <= 0) {
    return null;
  }
  const totalMs = durationSec * 1000;
  const startMs = Math.max(0, Math.min(totalMs, segmentRequest.startMs));
  const endMs = Math.max(startMs, Math.min(totalMs, segmentRequest.endMs));
  const leftPct = (startMs / totalMs) * 100;
  const widthPct = Math.max(0.4, ((endMs - startMs) / totalMs) * 100);
  return { leftPct, widthPct: Math.min(widthPct, 100 - leftPct) };
}

export function MadAudioPlayer({
  audioUrl,
  durationMsHint,
  segmentRequest,
  onRefreshUrl,
}: MadAudioPlayerProps) {
  const t = useTranslations('mad_lab');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const waveSurferRef = useRef<WaveSurfer | null>(null);
  const stopAtSecRef = useRef<number | null>(null);
  const stopRafRef = useRef<number | null>(null);
  const stopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paddingModeRef = useRef<PlaybackPaddingMode>('tight');

  const [paddingMode, setPaddingMode] = useState<PlaybackPaddingMode>('tight');
  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(
    durationMsHint ? durationMsHint / 1000 : 0,
  );
  const [loadFailed, setLoadFailed] = useState(false);

  const clearStopTimers = useCallback((): void => {
    if (stopRafRef.current !== null) {
      cancelAnimationFrame(stopRafRef.current);
      stopRafRef.current = null;
    }
    if (stopTimeoutRef.current !== null) {
      clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
  }, []);

  const schedulePreciseStop = useCallback(
    (ws: WaveSurfer, targetEndSec: number): void => {
      clearStopTimers();
      stopAtSecRef.current = targetEndSec;

      const checkStop = (): void => {
        if (stopAtSecRef.current === null) return;
        if (ws.getCurrentTime() >= stopAtSecRef.current) {
          stopAtSecRef.current = null;
          clearStopTimers();
          ws.pause();
          return;
        }
        stopRafRef.current = requestAnimationFrame(checkStop);
      };
      stopRafRef.current = requestAnimationFrame(checkStop);

      const remainingMs = Math.max(
        0,
        (targetEndSec - ws.getCurrentTime()) * 1000,
      );
      stopTimeoutRef.current = setTimeout(() => {
        if (stopAtSecRef.current === null) return;
        stopAtSecRef.current = null;
        clearStopTimers();
        ws.pause();
      }, remainingMs + 10);
    },
    [clearStopTimers],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !audioUrl) return;

    const ws = WaveSurfer.create({
      container,
      height: 72,
      waveColor: '#94a3b8',
      progressColor: '#059669',
      cursorColor: '#0f172a',
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
      normalize: true,
    });
    waveSurferRef.current = ws;

    ws.on('ready', (dur: number) => {
      setDurationSec(dur);
      setIsReady(true);
      setLoadFailed(false);
    });
    ws.on('play', () => setIsPlaying(true));
    ws.on('pause', () => {
      clearStopTimers();
      setIsPlaying(false);
    });
    ws.on('finish', () => {
      stopAtSecRef.current = null;
      clearStopTimers();
      setIsPlaying(false);
    });
    ws.on('timeupdate', (sec: number) => {
      setCurrentSec(sec);
    });
    ws.on('error', () => setLoadFailed(true));

    void ws.load(audioUrl).catch(() => setLoadFailed(true));

    return () => {
      stopAtSecRef.current = null;
      clearStopTimers();
      ws.destroy();
      if (waveSurferRef.current === ws) {
        waveSurferRef.current = null;
      }
    };
  }, [audioUrl, clearStopTimers]);

  useEffect(() => {
    if (!segmentRequest || !isReady) return;
    const ws = waveSurferRef.current;
    if (!ws) return;
    const pad = PADDING_MS_BY_MODE[paddingModeRef.current];
    const totalDur = ws.getDuration();
    const startSec = Math.max(0, (segmentRequest.startMs - pad.start) / 1000);
    const endSec = Math.min(totalDur, (segmentRequest.endMs + pad.end) / 1000);
    ws.setTime(startSec);
    if (endSec > startSec) {
      schedulePreciseStop(ws, endSec);
    } else {
      stopAtSecRef.current = null;
      clearStopTimers();
    }
    void ws.play();
  }, [clearStopTimers, isReady, schedulePreciseStop, segmentRequest]);

  function handleSelectPaddingMode(next: PlaybackPaddingMode): void {
    paddingModeRef.current = next;
    setPaddingMode(next);
  }

  function handleTogglePlay(): void {
    const ws = waveSurferRef.current;
    if (!ws || !isReady) return;
    stopAtSecRef.current = null;
    clearStopTimers();
    void ws.playPause();
  }

  const overlay = computeOverlayBounds(segmentRequest, durationSec);

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <div dir="ltr" className="relative w-full">
        <div
          ref={containerRef}
          aria-label={t('player.waveform_aria')}
          className="w-full"
        />
        {overlay ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-10 border-x border-emerald-600/80 bg-emerald-500/20"
            style={{
              left: `${overlay.leftPct}%`,
              width: `${overlay.widthPct}%`,
            }}
          />
        ) : null}
      </div>

      {loadFailed ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
          <span>{t('player.load_error')}</span>
          {onRefreshUrl ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRefreshUrl}
            >
              <RotateCcwIcon className="me-1.5 size-3.5" />
              {t('player.retry')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!isReady}
              onClick={handleTogglePlay}
            >
              {isPlaying ? (
                <PauseIcon className="me-1.5 size-4" />
              ) : (
                <PlayIcon className="me-1.5 size-4" />
              )}
              {isPlaying ? t('player.pause') : t('player.play')}
            </Button>
            <div className="inline-flex rounded-md border bg-background p-0.5">
              <Button
                type="button"
                size="sm"
                className="h-7 px-2 text-xs"
                variant={paddingMode === 'tight' ? 'default' : 'ghost'}
                onClick={() => handleSelectPaddingMode('tight')}
              >
                {t('player.mode_tight')}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 px-2 text-xs"
                variant={paddingMode === 'context' ? 'default' : 'ghost'}
                onClick={() => handleSelectPaddingMode('context')}
              >
                {t('player.mode_context')}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
            {segmentRequest ? (
              <span>
                {t('player.ai_span_hint', {
                  startMs: Math.round(segmentRequest.startMs),
                  endMs: Math.round(segmentRequest.endMs),
                })}
              </span>
            ) : null}
            <span>
              {formatSec(currentSec)} / {formatSec(durationSec)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
