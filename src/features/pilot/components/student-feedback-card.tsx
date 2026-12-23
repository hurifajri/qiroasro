'use client';

import { ExternalLinkIcon, PlayIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';

import type { StudentFeedbackStatus } from '../lib/student-feedback';
import type { StudentTeacherReview } from '../services/student-portal';

type StudentFeedbackCardProps = Readonly<{
  submissionId: string;
  review: StudentTeacherReview;
}>;

function formatMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function formatHarakat(value: number): string {
  return value === 7 ? '7+' : String(value);
}

function statusBadgeVariant(
  status: StudentFeedbackStatus,
): 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'ok': {
      return 'default';
    }
    case 'valid_differs_from_class': {
      return 'secondary';
    }
    case 'needs_improvement': {
      return 'destructive';
    }
    case 'not_assessed':
    case 'unsure': {
      return 'outline';
    }
  }
}

export function StudentFeedbackCard({
  submissionId,
  review,
}: StudentFeedbackCardProps) {
  const t = useTranslations('pilot_classes.feedback');
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const hasRetriedVoiceRef = useRef(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const loadVoiceNote = async () => {
    setVoiceError(null);
    const res = await fetch(
      `/api/pilot/reviews/${encodeURIComponent(submissionId)}/voice-note`,
      { cache: 'no-store' },
    );
    const payload = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !payload.url) {
      setVoiceError(payload.error ?? t('voice_note_error'));
      return;
    }
    setVoiceUrl(payload.url);
  };

  const handleVoiceError = async () => {
    if (hasRetriedVoiceRef.current) {
      setVoiceError(t('voice_note_error'));
      return;
    }
    hasRetriedVoiceRef.current = true;
    await loadVoiceNote();
  };

  const visibleChecks = review.sessionChecks.filter(
    (c) => c.derivedVerdict !== 'not_applicable',
  );

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3"
      data-testid="student-feedback-card"
    >
      <h3 className="text-sm font-semibold">{t('heading')}</h3>

      {review.overallNote ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            {t('overall_note_heading')}
          </p>
          <p className="rounded-md bg-muted p-2.5 text-sm">
            {review.overallNote}
          </p>
        </div>
      ) : null}

      {review.hasVoiceNote ? (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            onClick={() => {
              hasRetriedVoiceRef.current = false;
              void loadVoiceNote();
            }}
          >
            <PlayIcon className="size-4" />
            {voiceUrl ? t('refresh_voice_note') : t('load_voice_note')}
          </Button>
          {voiceUrl ? (
            <audio
              controls
              src={voiceUrl}
              className="w-full"
              onError={() => void handleVoiceError()}
            />
          ) : null}
          {voiceError ? (
            <p role="alert" className="text-xs text-destructive">
              {voiceError}
            </p>
          ) : null}
        </div>
      ) : null}

      {review.items.length > 0 ? (
        <ul className="space-y-2">
          {review.items.map((item) => (
            <li
              key={item.targetItemId}
              data-feedback-status={item.feedbackStatus}
              className="flex flex-col gap-2 rounded-md border bg-background p-3 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-medium">{item.label}</p>
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span lang="ar" dir="rtl" className="font-arabic text-base">
                      {item.targetSurfaceText}
                    </span>
                    <span className="font-mono">{item.ruleCode}</span>
                  </p>
                </div>
                <Badge variant={statusBadgeVariant(item.feedbackStatus)}>
                  {t(`status_${item.feedbackStatus}`)}
                </Badge>
              </div>

              {item.targetType === 'mad' && item.perceivedHarakat !== null ? (
                <p className="text-xs text-muted-foreground">
                  {item.classStandardHarakat !== null
                    ? t('heard_vs_standard', {
                        heard: formatHarakat(item.perceivedHarakat),
                        standard: formatHarakat(item.classStandardHarakat),
                      })
                    : t('heard_only', {
                        heard: formatHarakat(item.perceivedHarakat),
                      })}
                </p>
              ) : null}

              {item.referenceUrl ? (
                <div>
                  <Link
                    href={item.referenceUrl}
                    className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {t('open_reference')}
                    <ExternalLinkIcon className="size-3.5" />
                  </Link>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {visibleChecks.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            {t('session_checks_heading')}
          </p>
          <ul className="space-y-1.5">
            {visibleChecks.map((check) => (
              <li
                key={check.checkCode}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-xs"
              >
                <Link
                  href={check.referenceUrl}
                  className="inline-flex items-center gap-1 font-mono text-primary underline-offset-4 hover:underline"
                >
                  {check.checkCode}
                  <ExternalLinkIcon className="size-3" />
                </Link>
                <Badge
                  variant={
                    check.derivedVerdict === 'violated'
                      ? 'destructive'
                      : 'outline'
                  }
                >
                  {t(`verdict_${check.derivedVerdict}`)}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {review.manualNotes.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            {t('manual_notes_heading')}
          </p>
          <ul className="space-y-1.5">
            {review.manualNotes.map((note) => (
              <li
                key={note.id}
                className="space-y-1 rounded-md border bg-background p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span className="font-mono">
                    {formatMs(note.timestampMs)}
                  </span>
                  <Badge variant="outline">{note.category}</Badge>
                  {note.referenceUrl && note.ruleCode ? (
                    <Link
                      href={note.referenceUrl}
                      className="inline-flex items-center gap-1 font-mono text-primary underline-offset-4 hover:underline"
                    >
                      {note.ruleCode}
                      <ExternalLinkIcon className="size-3" />
                    </Link>
                  ) : null}
                </div>
                <p className="text-sm">{note.noteText}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
