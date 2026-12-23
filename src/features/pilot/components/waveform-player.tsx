'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import WaveSurfer from 'wavesurfer.js';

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
  url: string;
  expiresInSec: number;
}>;

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const min = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${min}:${String(rem).padStart(2, '0')}`;
}

async function fetchSubmissionAudioUrl(
  submissionId: string,
): Promise<AudioUrlPayload> {
  const response = await fetch(
    `/api/pilot/submissions/${encodeURIComponent(submissionId)}/audio-url`,
    { cache: 'no-store' },
  );
  const data = (await response.json()) as {
    url?: string;
    expiresInSec?: number;
    error?: string;
  };
  if (!response.ok || !data.url) {
    throw new Error(data.error ?? 'Failed to obtain presigned audio URL.');
  }
  return {
    url: data.url,
    expiresInSec:
      typeof data.expiresInSec === 'number' ? data.expiresInSec : 600,
  };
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

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(
    durationMsHint ? durationMsHint / 1000 : 0,
  );
  const [decodeFailed, setDecodeFailed] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const onPlayingChangeRef = useRef(onPlayingChange);
  const onTimeUpdateMsRef = useRef(onTimeUpdateMs);
  useEffect(() => {
    onPlayingChangeRef.current = onPlayingChange;
    onTimeUpdateMsRef.current = onTimeUpdateMs;
  }, [onPlayingChange, onTimeUpdateMs]);

  const {
    data: audioPayload,
    isPending: isUrlLoading,
    isError: isUrlError,
    refetch,
  } = useQuery({
    queryKey: ['pilot-audio-url', submissionId, reloadNonce],
    queryFn: () => fetchSubmissionAudioUrl(submissionId),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: isPlaying
      ? false
      : (query) => {
          const ttlSec = query.state.data?.expiresInSec ?? 600;
          return Math.max(30_000, (ttlSec - 60) * 1000);
        },
  });

  const activeUrl = audioPayload?.url ?? null;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !activeUrl) return;

    const ws = WaveSurfer.create({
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
    waveSurferRef.current = ws;

    const triggerRetryOrFail = () => {
      if (!hasRetriedRef.current) {
        hasRetriedRef.current = true;
        setReloadNonce((n) => n + 1);
        return;
      }
      setDecodeFailed(true);
    };

    ws.on('ready', (dur: number) => {
      hasRetriedRef.current = false;
      setDurationSec(dur);
      setIsReady(true);
      setDecodeFailed(false);
    });

    ws.on('play', () => {
      setIsPlaying(true);
      onPlayingChangeRef.current(true);
    });

    ws.on('pause', () => {
      setIsPlaying(false);
      onPlayingChangeRef.current(false);
    });

    ws.on('finish', () => {
      setIsPlaying(false);
      onPlayingChangeRef.current(false);
    });

    ws.on('timeupdate', (sec: number) => {
      setCurrentSec(sec);
      onTimeUpdateMsRef.current(Math.max(0, Math.round(sec * 1000)));
    });

    ws.on('error', () => {
      triggerRetryOrFail();
    });

    void ws.load(activeUrl).catch(() => {
      triggerRetryOrFail();
    });

    return () => {
      onPlayingChangeRef.current(false);
      ws.destroy();
      if (waveSurferRef.current === ws) {
        waveSurferRef.current = null;
      }
    };
  }, [activeUrl]);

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
    setIsReady(false);
    setDecodeFailed(false);
    void refetch();
  }

  const hasError = isUrlError || decodeFailed;
  const isLoading = !hasError && (isUrlLoading || !isReady);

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

        {isLoading ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('player.loading')}
          </p>
        ) : null}

        {hasError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
            <p role="alert" className="text-xs text-destructive">
              {t('player.load_error')}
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
