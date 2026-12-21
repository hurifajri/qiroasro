'use client';

import {
  CheckCircle2Icon,
  MicIcon,
  RotateCcwIcon,
  SquareIcon,
  UploadCloudIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { getLocaleDir } from '@/i18n/locale';
import { useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';

import {
  type BrowserAudioRecorder,
  createBrowserAudioRecorder,
  type RecordedAudioResult,
} from '../lib/audio-recorder';
import type { StudentAssignmentItem } from '../services/student-portal';
import { InAppBrowserBanner } from './in-app-browser-banner';

type AudioRecorderCardProps = Readonly<{
  assignment: StudentAssignmentItem;
  maxAudioBytes: number;
}>;

type RecorderPhase =
  'idle' | 'recording' | 'preview' | 'uploading' | 'confirming' | 'uploaded';

function formatTimer(elapsedSec: number): string {
  const mins = Math.floor(elapsedSec / 60)
    .toString()
    .padStart(2, '0');
  const secs = (elapsedSec % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

export function AudioRecorderCard({
  assignment,
  maxAudioBytes,
}: AudioRecorderCardProps) {
  const t = useTranslations('pilot_classes.recorder');
  const locale = useLocale() as Locale;
  const dir = getLocaleDir(locale);
  const router = useRouter();
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [preferWavFallback, setPreferWavFallback] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recorded, setRecorded] = useState<RecordedAudioResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showMicFallback, setShowMicFallback] = useState(false);

  const recorderRef = useRef<BrowserAudioRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recorderRef.current?.cancel();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const clearPreview = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setRecorded(null);
    setElapsedSec(0);
    setErrorMessage(null);
    setPhase('idle');
  };

  const handleStartRecording = async () => {
    setErrorMessage(null);
    setShowMicFallback(false);

    try {
      const recorder = await createBrowserAudioRecorder({ preferWavFallback });
      recorderRef.current = recorder;
      setElapsedSec(0);
      setPhase('recording');
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch (error: unknown) {
      setShowMicFallback(true);
      setErrorMessage(
        error instanceof Error ? error.message : t('mic_error_generic'),
      );
      setPhase('idle');
    }
  };

  const handleStopRecording = async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const active = recorderRef.current;
    recorderRef.current = null;
    if (!active) return;

    try {
      const result = await active.stop();
      if (result.blob.size > maxAudioBytes) {
        setErrorMessage(
          t('size_exceeded', {
            maxMb: (maxAudioBytes / 1_048_576).toFixed(1),
          }),
        );
      }
      setRecorded(result);
      setPreviewUrl(URL.createObjectURL(result.blob));
      setPhase('preview');
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : t('mic_error_generic'),
      );
      setPhase('idle');
    }
  };

  const handleUpload = async () => {
    if (!recorded) return;
    if (recorded.blob.size > maxAudioBytes) {
      setErrorMessage(
        t('size_exceeded', { maxMb: (maxAudioBytes / 1_048_576).toFixed(1) }),
      );
      return;
    }

    setErrorMessage(null);
    setPhase('uploading');

    try {
      const createRes = await fetch('/api/pilot/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment.id,
          mimeType: recorded.mimeType,
          durationMs: recorded.durationMs,
        }),
      });
      const createJson = (await createRes.json()) as {
        submissionId?: string;
        uploadUrl?: string;
        mimeType?: string;
        error?: string;
      };
      if (!createRes.ok || !createJson.submissionId || !createJson.uploadUrl) {
        throw new Error(createJson.error ?? t('upload_failed'));
      }

      const signedMime = createJson.mimeType ?? recorded.mimeType;
      const putRes = await fetch(createJson.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': signedMime },
        body: recorded.blob,
      });
      if (!putRes.ok) {
        throw new Error(t('upload_failed'));
      }

      setPhase('confirming');
      const confirmRes = await fetch(
        `/api/pilot/submissions/${createJson.submissionId}/confirm`,
        { method: 'POST' },
      );
      const confirmJson = (await confirmRes.json()) as {
        ok?: boolean;
        error?: string;
      };
      if (!confirmRes.ok || !confirmJson.ok) {
        throw new Error(confirmJson.error ?? t('upload_failed'));
      }

      setPhase('uploaded');
      router.refresh();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : t('upload_failed'),
      );
      setPhase('preview');
    }
  };

  let submitLabel = t('submit');
  if (phase === 'uploading') {
    submitLabel = t('uploading');
  } else if (phase === 'confirming') {
    submitLabel = t('confirming');
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{assignment.title}</CardTitle>
            <CardDescription>
              {assignment.className} · {assignment.surahName} (
              {assignment.ayahRange})
            </CardDescription>
          </div>
          <Badge variant="secondary">
            {t('assess_count', { count: assignment.assessTargetCount })}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div
          dir="rtl"
          lang="ar"
          className="rounded-xl border bg-muted/40 p-4 text-center font-arabic text-2xl leading-[2.2]"
        >
          {assignment.arabicTextNormalized}
        </div>

        {showMicFallback && <InAppBrowserBanner showMicFallback />}

        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <Label
            htmlFor="wav-fallback"
            className="text-xs text-muted-foreground"
          >
            {t('wav_fallback_label')}
          </Label>
          <Switch
            id="wav-fallback"
            dir={dir}
            checked={preferWavFallback}
            onCheckedChange={setPreferWavFallback}
            disabled={phase === 'recording' || phase === 'uploading'}
          />
        </div>

        <div className="flex flex-col items-center gap-3 rounded-xl border p-5">
          <p className="font-mono text-2xl font-semibold tabular-nums">
            {formatTimer(elapsedSec)}
          </p>

          {phase === 'idle' && (
            <Button
              type="button"
              size="lg"
              onClick={handleStartRecording}
              className="min-h-14 min-w-44 rounded-full text-base"
            >
              <MicIcon className="size-5" />
              {t('start')}
            </Button>
          )}

          {phase === 'recording' && (
            <Button
              type="button"
              variant="destructive"
              size="lg"
              onClick={handleStopRecording}
              className="min-h-14 min-w-44 rounded-full text-base"
            >
              <SquareIcon className="size-5" />
              {t('stop')}
            </Button>
          )}

          {(phase === 'preview' ||
            phase === 'uploading' ||
            phase === 'confirming') &&
            previewUrl &&
            recorded && (
              <div className="flex w-full flex-col gap-3">
                <audio controls src={previewUrl} className="w-full" />
                <p className="text-center text-xs text-muted-foreground">
                  {recorded.mimeType} · {(recorded.blob.size / 1024).toFixed(0)}{' '}
                  KB / {(maxAudioBytes / 1_048_576).toFixed(1)} MB
                </p>
              </div>
            )}

          {phase === 'uploaded' && (
            <div className="flex flex-col items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2Icon className="size-8" />
              <p className="text-sm font-medium">{t('upload_success')}</p>
            </div>
          )}
        </div>

        {errorMessage && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage}
          </p>
        )}
      </CardContent>

      {(phase === 'preview' ||
        phase === 'uploading' ||
        phase === 'confirming' ||
        phase === 'uploaded') && (
        <CardFooter className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={clearPreview}
            disabled={phase === 'uploading' || phase === 'confirming'}
            className="min-h-11 flex-1"
          >
            <RotateCcwIcon className="size-4" />
            {t('re_record')}
          </Button>
          {phase !== 'uploaded' && (
            <Button
              type="button"
              size="lg"
              onClick={handleUpload}
              disabled={
                phase === 'uploading' ||
                phase === 'confirming' ||
                !recorded ||
                recorded.blob.size > maxAudioBytes
              }
              className="min-h-11 flex-1"
            >
              <UploadCloudIcon className="size-4" />
              {submitLabel}
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
