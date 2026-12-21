'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type WaveSurfer from 'wavesurfer.js';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type WaveformPlayerProps = Readonly<{
  submissionId: string;
  durationMsHint: number | null;
  onPlayingChange: (isPlaying: boolean) => void;
  onTimeUpdateMs: (ms: number) => void;
}>;

type AudioUrlPayload = Readonly<{
  url?: string;
  expiresInSec?: number;
  error?: string;
}>;

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const min = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${min}:${String(rem).padStart(2, '0')}`;
}

export function WaveformPlayer({
  submissionId,
  durationMsHint,
  onPlayingChange,
  onTimeUpdateMs,
}: WaveformPlayerProps) {
  const t = useTranslations('pilot_teach');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const waveSurferRef = useRef<WaveSurfer | null>(null);
  const hasRetriedRef = useRef(false);
  const isPlayingRef = useRef(false);
  const refreshTimerRef = useRef<number | null>(null);
  const reloadTokenRef = useRef(0);

  const [isReady, setIsReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(
    durationMsHint ? durationMsHint / 1000 : 0,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const onPlayingChangeRef = useRef(onPlayingChange);
  const onTimeUpdateMsRef = useRef(onTimeUpdateMs);
  useEffect(() => {
    onPlayingChangeRef.current = onPlayingChange;
    onTimeUpdateMsRef.current = onTimeUpdateMs;
  }, [onPlayingChange, onTimeUpdateMs]);

  useEffect(() => {
    let cancelled = false;
    let instance: WaveSurfer | null = null;
    const token = reloadTokenRef.current + 1;
    reloadTokenRef.current = token;

    const clearRefreshTimer = () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };

    const fetchFreshAudioUrl = async (): Promise<AudioUrlPayload> => {
      const response = await fetch(
        `/api/pilot/submissions/${encodeURIComponent(submissionId)}/audio-url`,
        { cache: 'no-store' },
      );
      const data = (await response.json()) as AudioUrlPayload;
      if (!response.ok || !data.url) {
        throw new Error(data.error ?? 'Failed to obtain presigned audio URL.');
      }
      return data;
    };

    const loadWithUrl = async (
      ws: WaveSurfer,
      url: string,
      expiresInSec: number | undefined,
    ) => {
      if (cancelled) return;
      clearRefreshTimer();
      const ttlSec = typeof expiresInSec === 'number' ? expiresInSec : 600;
      const refreshDelayMs = Math.max(30_000, (ttlSec - 60) * 1000);
      refreshTimerRef.current = window.setTimeout(() => {
        if (!cancelled && !isPlayingRef.current) {
          setReloadNonce((n) => n + 1);
        }
      }, refreshDelayMs);
      await ws.load(url);
    };

    const boot = async () => {
      const container = containerRef.current;
      if (!container) return;

      try {
        const [{ default: WaveSurferLib }, initialPayload] = await Promise.all([
          import('wavesurfer.js'),
          fetchFreshAudioUrl(),
        ]);
        if (cancelled || reloadTokenRef.current !== token) return;

        instance = WaveSurferLib.create({
          container,
          height: 84,
          waveColor: '#94a3b8',
          progressColor: '#0f766e',
          cursorColor: '#0f172a',
          barWidth: 2,
          barGap: 2,
          barRadius: 2,
          normalize: true,
        });
        waveSurferRef.current = instance;

        instance.on('ready', (dur: number) => {
          if (cancelled) return;
          hasRetriedRef.current = false;
          setDurationSec(dur);
          setIsReady(true);
          setIsLoading(false);
          setErrorMessage(null);
        });

        instance.on('play', () => {
          isPlayingRef.current = true;
          setIsPlaying(true);
          onPlayingChangeRef.current(true);
        });

        instance.on('pause', () => {
          isPlayingRef.current = false;
          setIsPlaying(false);
          onPlayingChangeRef.current(false);
        });

        instance.on('finish', () => {
          isPlayingRef.current = false;
          setIsPlaying(false);
          onPlayingChangeRef.current(false);
        });

        instance.on('timeupdate', (sec: number) => {
          if (cancelled) return;
          setCurrentSec(sec);
          onTimeUpdateMsRef.current(Math.max(0, Math.round(sec * 1000)));
        });

        instance.on('error', () => {
          if (cancelled || !instance) return;
          // Treat load failure as possible expired presigned URL: refresh & retry ONCE.
          if (!hasRetriedRef.current) {
            hasRetriedRef.current = true;
            void fetchFreshAudioUrl()
              .then(async (fresh) => {
                if (cancelled || !instance || !fresh.url) return;
                await loadWithUrl(instance, fresh.url, fresh.expiresInSec);
              })
              .catch(() => {
                if (cancelled) return;
                setIsLoading(false);
                setErrorMessage(t('player.load_error'));
              });
            return;
          }
          setIsLoading(false);
          setErrorMessage(t('player.load_error'));
        });

        await loadWithUrl(
          instance,
          initialPayload.url ?? '',
          initialPayload.expiresInSec,
        );
      } catch {
        if (cancelled) return;
        setIsLoading(false);
        setErrorMessage(t('player.load_error'));
      }
    };

    void boot();

    return () => {
      cancelled = true;
      clearRefreshTimer();
      isPlayingRef.current = false;
      onPlayingChangeRef.current(false);
      if (instance) {
        instance.destroy();
      }
      if (waveSurferRef.current === instance) {
        waveSurferRef.current = null;
      }
    };
  }, [submissionId, reloadNonce, t]);

  function handlePlayPause() {
    const ws = waveSurferRef.current;
    if (!ws || !isReady) return;
    void ws.playPause();
  }

  function handleSeekBy(deltaSec: number) {
    const ws = waveSurferRef.current;
    if (!ws || !isReady) return;
    const target = Math.max(
      0,
      Math.min(ws.getDuration(), ws.getCurrentTime() + deltaSec),
    );
    ws.setTime(target);
  }

  function handleManualRetry() {
    hasRetriedRef.current = false;
    setIsLoading(true);
    setIsReady(false);
    setErrorMessage(null);
    setReloadNonce((n) => n + 1);
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t('player.title')}</CardTitle>
          <span className="font-mono text-xs text-muted-foreground">
            {formatSec(currentSec)} / {formatSec(durationSec)}
          </span>
        </div>
        <CardDescription>{t('player.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div
          ref={containerRef}
          aria-label={t('player.waveform_aria')}
          className="min-h-21 w-full rounded-md border bg-muted/20 p-2"
        />

        {isLoading && !errorMessage ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('player.loading')}
          </p>
        ) : null}

        {errorMessage ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
            <p role="alert" className="text-xs text-destructive">
              {errorMessage}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              onClick={handleManualRetry}
            >
              {t('player.retry')}
            </Button>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={!isReady}
            className="min-h-11 min-w-24"
            onClick={handlePlayPause}
          >
            {isPlaying ? t('player.pause') : t('player.play')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!isReady}
            className="min-h-11"
            onClick={() => {
              handleSeekBy(-3);
            }}
          >
            {t('player.back_3s')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!isReady}
            className="min-h-11"
            onClick={() => {
              handleSeekBy(3);
            }}
          >
            {t('player.forward_3s')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
