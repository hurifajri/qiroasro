'use client';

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
import type {
  ReviewerAssessTarget,
  SubmittedReviewReadonly,
} from '@/features/pilot/services/reviews';

type SubmittedReviewSummaryProps = Readonly<{
  submissionId: string;
  targets: readonly ReviewerAssessTarget[];
  ownReview: SubmittedReviewReadonly;
  peerReview: SubmittedReviewReadonly | null;
}>;

function formatMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function formatHarakatLabel(value: number | null): string {
  if (value === null) return '-';
  return value === 7 ? '7+' : String(value);
}

function ReviewDetailCard({
  title,
  submissionId,
  targets,
  review,
}: Readonly<{
  title: string;
  submissionId: string;
  targets: readonly ReviewerAssessTarget[];
  review: SubmittedReviewReadonly;
}>) {
  const t = useTranslations('pilot_teach');
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const targetById = new Map(targets.map((item) => [item.id, item]));

  async function handleLoadVoiceNote() {
    setVoiceError(null);
    try {
      const response = await fetch(
        `/api/pilot/reviews/${encodeURIComponent(submissionId)}/voice-note?role=${encodeURIComponent(review.reviewerRole)}`,
        { cache: 'no-store' },
      );
      const payload = (await response.json()) as {
        url?: string;
        error?: string;
      };
      if (!response.ok || !payload.url) {
        setVoiceError(payload.error ?? t('submitted.voice_note_error'));
        return;
      }
      setVoiceUrl(payload.url);
    } catch {
      setVoiceError(t('submitted.voice_note_error'));
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{title}</CardTitle>
          <Badge variant="secondary">{review.reviewerRole}</Badge>
        </div>
        <CardDescription>
          {t('submitted.duration_label', {
            seconds: review.reviewDurationSec,
          })}
          {review.durationCapped ? ` (${t('submitted.duration_capped')})` : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <h3 className="text-sm font-medium">
            {t('submitted.assessments_heading')}
          </h3>
          <ul className="space-y-2">
            {review.assessments.map((item) => {
              const target = targetById.get(item.targetItemId);
              const harakatLabel = formatHarakatLabel(item.perceivedHarakat);
              return (
                <li
                  key={item.targetItemId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">
                      {target?.label ?? item.targetItemId}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {target?.ruleCode ?? item.targetType}
                      {target ? ` · ${target.targetSurfaceText}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.targetType === 'mad' ? (
                      <Badge variant="outline">{harakatLabel}</Badge>
                    ) : null}
                    <Badge variant="secondary">{item.verdict}</Badge>
                    <Badge variant="outline">{item.truthClass}</Badge>
                    {item.differsFromProfile === true ? (
                      <Badge variant="outline">
                        {t('submitted.differs_from_profile')}
                      </Badge>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">
            {t('submitted.session_checks_heading')}
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {review.sessionChecks.map((check) => (
              <li
                key={check.checkCode}
                className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
              >
                <span className="font-mono">{check.checkCode}</span>
                <Badge variant="outline">{check.derivedVerdict}</Badge>
              </li>
            ))}
          </ul>
        </div>

        {review.manualNotes.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">
              {t('submitted.manual_notes_heading')}
            </h3>
            <ul className="space-y-2">
              {review.manualNotes.map((note) => (
                <li key={note.id} className="rounded-md border p-3 text-sm">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-mono">
                      {formatMs(note.timestampMs)}
                    </span>
                    <Badge variant="outline">{note.category}</Badge>
                    {note.ruleCode ? (
                      <span className="font-mono">{note.ruleCode}</span>
                    ) : null}
                  </div>
                  <p>{note.noteText}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {review.overallNote ? (
          <div className="space-y-1">
            <h3 className="text-sm font-medium">
              {t('submitted.overall_note_heading')}
            </h3>
            <p className="rounded-md border bg-muted/40 p-3 text-sm">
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
                void handleLoadVoiceNote();
              }}
            >
              {t('submitted.play_voice_note')}
            </Button>
            {voiceUrl ? (
              <audio
                controls
                src={voiceUrl}
                className="w-full"
                onError={() => {
                  setVoiceError(t('submitted.voice_note_error'));
                }}
              />
            ) : null}
            {voiceError ? (
              <p role="alert" className="text-xs text-destructive">
                {voiceError}
              </p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function SubmittedReviewSummary({
  submissionId,
  targets,
  ownReview,
  peerReview,
}: SubmittedReviewSummaryProps) {
  const t = useTranslations('pilot_teach');

  return (
    <div className="space-y-4">
      <div
        role="status"
        className="rounded-md border bg-muted/40 p-4 text-sm text-foreground"
      >
        <p className="font-medium">{t('submitted.locked_banner')}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {peerReview
            ? t('submitted.peer_available')
            : t('submitted.peer_waiting')}
        </p>
      </div>

      <ReviewDetailCard
        title={t('submitted.own_heading')}
        submissionId={submissionId}
        targets={targets}
        review={ownReview}
      />

      {peerReview ? (
        <ReviewDetailCard
          title={t('submitted.peer_heading')}
          submissionId={submissionId}
          targets={targets}
          review={peerReview}
        />
      ) : null}
    </div>
  );
}
