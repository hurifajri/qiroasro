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

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = String(totalSeconds % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

async function uploadRecordedSubmission(
  input: Readonly<{
    assignmentId: string;
    recorded: RecordedAudioResult;
    fallbackError: string;
    onConfirming: () => void;
  }>,
): Promise<Readonly<{ ok: true }> | Readonly<{ ok: false; error: string }>> {
  try {
    const createRes = await fetch('/api/pilot/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assignmentId: input.assignmentId,
        mimeType: input.recorded.mimeType,
        durationMs: input.recorded.durationMs,
      }),
    });
    const createJson = (await createRes.json()) as {
      submissionId?: string;
      uploadUrl?: string;
      mimeType?: string;
      error?: string;
    };
    if (!createRes.ok || !createJson.submissionId || !createJson.uploadUrl) {
      return { ok: false, error: createJson.error ?? input.fallbackError };
    }

    const signedMime = createJson.mimeType ?? input.recorded.mimeType;
    const putRes = await fetch(createJson.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': signedMime },
      body: input.recorded.blob,
    });
    if (!putRes.ok) {
      return { ok: false, error: input.fallbackError };
    }

    input.onConfirming();
    const confirmRes = await fetch(
      `/api/pilot/submissions/${createJson.submissionId}/confirm`,
      { method: 'POST' },
    );
    const confirmJson = (await confirmRes.json()) as {
      ok?: boolean;
      error?: string;
    };
    if (!confirmRes.ok || !confirmJson.ok) {
      return { ok: false, error: confirmJson.error ?? input.fallbackError };
    }

    return { ok: true };
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : input.fallbackError,
    };
  }
}

async function stopActiveRecorder(
  active: BrowserAudioRecorder,
  fallbackError: string,
): Promise<
  | Readonly<{ ok: true; data: RecordedAudioResult }>
  | Readonly<{ ok: false; error: string }>
> {
  try {
    const data = await active.stop();
    return { ok: true, data };
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : fallbackError,
    };
  }
}

async function startActiveRecorder(
  preferWavFallback: boolean,
  fallbackError: string,
): Promise<
  | Readonly<{ ok: true; recorder: BrowserAudioRecorder }>
  | Readonly<{ ok: false; error: string }>
> {
  try {
    const recorder = await createBrowserAudioRecorder({ preferWavFallback });
    return { ok: true, recorder };
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : fallbackError,
    };
  }
}

function RecorderStage({
  phase,
  elapsedSec,
  previewUrl,
  recorded,
  maxAudioBytes,
  onStart,
  onStop,
}: Readonly<{
  phase: RecorderPhase;
  elapsedSec: number;
  previewUrl: string | null;
  recorded: RecordedAudioResult | null;
  maxAudioBytes: number;
  onStart: () => void;
  onStop: () => void;
}>) {
  const t = useTranslations('pilot_classes.recorder');
  const isPreviewing =
    phase === 'preview' || phase === 'uploading' || phase === 'confirming';

  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border p-5">
      <p className="font-mono text-2xl font-semibold tabular-nums">
        {formatTimer(elapsedSec)}
      </p>

      {phase === 'idle' && (
        <Button
          type="button"
          size="lg"
          onClick={onStart}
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
          onClick={onStop}
          className="min-h-14 min-w-44 rounded-full text-base"
        >
          <SquareIcon className="size-5" />
          {t('stop')}
        </Button>
      )}

      {isPreviewing && previewUrl && recorded && (
        <div className="flex w-full flex-col gap-3">
          <audio controls src={previewUrl} className="w-full" />
          <p className="text-center text-xs text-muted-foreground">
            {recorded.mimeType} · {(recorded.blob.size / 1024).toFixed(0)} KB /{' '}
            {(maxAudioBytes / 1_048_576).toFixed(1)} MB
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
  );
}

function RecorderFooter({
  phase,
  recorded,
  maxAudioBytes,
  onClear,
  onUpload,
}: Readonly<{
  phase: RecorderPhase;
  recorded: RecordedAudioResult | null;
  maxAudioBytes: number;
  onClear: () => void;
  onUpload: () => void;
}>) {
  const t = useTranslations('pilot_classes.recorder');
  const isBusy = phase === 'uploading' || phase === 'confirming';
  const showFooter = phase === 'preview' || isBusy || phase === 'uploaded';
  if (!showFooter) return null;

  let submitLabel = t('submit');
  if (phase === 'uploading') submitLabel = t('uploading');
  else if (phase === 'confirming') submitLabel = t('confirming');

  return (
    <CardFooter className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        size="lg"
        onClick={onClear}
        disabled={isBusy}
        className="min-h-11 flex-1"
      >
        <RotateCcwIcon className="size-4" />
        {t('re_record')}
      </Button>
      {phase !== 'uploaded' && (
        <Button
          type="button"
          size="lg"
          onClick={onUpload}
          disabled={isBusy || !recorded || recorded.blob.size > maxAudioBytes}
          className="min-h-11 flex-1"
        >
          <UploadCloudIcon className="size-4" />
          {submitLabel}
        </Button>
      )}
    </CardFooter>
  );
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
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recorderRef.current?.cancel();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const clearPreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setRecorded(null);
    setElapsedSec(0);
    setErrorMessage(null);
    setPhase('idle');
  };

  const handleStartRecording = async () => {
    setErrorMessage(null);
    setShowMicFallback(false);

    const started = await startActiveRecorder(
      preferWavFallback,
      t('mic_error_generic'),
    );
    if (!started.ok) {
      setShowMicFallback(true);
      setErrorMessage(started.error);
      setPhase('idle');
      return;
    }

    recorderRef.current = started.recorder;
    setElapsedSec(0);
    setPhase('recording');
    timerRef.current = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  };

  const handleStopRecording = async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const active = recorderRef.current;
    recorderRef.current = null;
    if (!active) return;

    const stopped = await stopActiveRecorder(active, t('mic_error_generic'));
    if (!stopped.ok) {
      setErrorMessage(stopped.error);
      setPhase('idle');
      return;
    }

    if (stopped.data.blob.size > maxAudioBytes) {
      setErrorMessage(
        t('size_exceeded', {
          maxMb: (maxAudioBytes / 1_048_576).toFixed(1),
        }),
      );
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    const nextPreviewUrl = URL.createObjectURL(stopped.data.blob);
    previewUrlRef.current = nextPreviewUrl;
    setRecorded(stopped.data);
    setPreviewUrl(nextPreviewUrl);
    setPhase('preview');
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
    const result = await uploadRecordedSubmission({
      assignmentId: assignment.id,
      recorded,
      fallbackError: t('upload_failed'),
      onConfirming: () => setPhase('confirming'),
    });

    if (!result.ok) {
      setErrorMessage(result.error);
      setPhase('preview');
      return;
    }

    setPhase('uploaded');
    router.refresh();
  };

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

        <RecorderStage
          phase={phase}
          elapsedSec={elapsedSec}
          previewUrl={previewUrl}
          recorded={recorded}
          maxAudioBytes={maxAudioBytes}
          onStart={() => void handleStartRecording()}
          onStop={() => void handleStopRecording()}
        />

        {errorMessage && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage}
          </p>
        )}
      </CardContent>

      <RecorderFooter
        phase={phase}
        recorded={recorded}
        maxAudioBytes={maxAudioBytes}
        onClear={clearPreview}
        onUpload={() => void handleUpload()}
      />
    </Card>
  );
}
