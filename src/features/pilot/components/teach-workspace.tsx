'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { ReviewWorkspaceData } from '@/features/pilot/services/reviews';
import { submitReviewAction } from '@/features/pilot/services/teach-actions';
import { Link, useRouter } from '@/i18n/navigation';

import { ReviewChecklist } from './review-checklist';
import { SubmittedReviewSummary } from './submitted-review-summary';
import { WaveformPlayer } from './waveform-player';

type TeachWorkspaceProps = Readonly<{
  data: ReviewWorkspaceData;
}>;

export function TeachWorkspace({ data }: TeachWorkspaceProps) {
  const t = useTranslations('pilot_teach');
  const router = useRouter();
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const currentTimeMsRef = useRef(0);

  const isBlockedByTerms =
    !data.hasTeacherTerms || data.isDraftBlockedInProduction;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {data.submission.assignmentTitle}
            </h1>
            <Badge variant="secondary">{data.reviewerRole}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {data.submission.className} · {data.verse.surahName} (
            {data.verse.ayahRange})
          </p>
        </div>
        <Button asChild variant="outline" className="min-h-11">
          <Link href="/teach">{t('back_to_dashboard')}</Link>
        </Button>
      </div>

      {isBlockedByTerms ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {data.isDraftBlockedInProduction
            ? t('terms.draft_blocked_production')
            : t('terms.required_before_submit')}
        </div>
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              {t('workspace.verse_title')}
            </CardTitle>
            <Badge variant="outline">
              {t('coverage.badge', {
                testable: data.coverage.testableCheckCount,
                total: data.coverage.checks.length,
              })}
            </Badge>
          </div>
          <CardDescription>
            {t('coverage.assess_summary', {
              count: data.coverage.assessTotalCount,
            })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p
            dir="rtl"
            className="rounded-md border bg-muted/20 p-4 text-start font-serif text-2xl leading-loose"
          >
            {data.verse.arabicTextNormalized}
          </p>
        </CardContent>
      </Card>

      <WaveformPlayer
        submissionId={data.submission.id}
        durationMsHint={data.submission.durationMs}
        onPlayingChange={setIsPlayingAudio}
        onTimeUpdateMs={(ms) => {
          currentTimeMsRef.current = ms;
        }}
      />

      {data.ownSubmittedReview ? (
        <SubmittedReviewSummary
          submissionId={data.submission.id}
          targets={data.targets}
          ownReview={data.ownSubmittedReview}
          peerReview={data.peerSubmittedReview}
        />
      ) : (
        <ReviewChecklist
          submissionId={data.submission.id}
          reviewerRole={data.reviewerRole}
          targets={data.targets}
          initialDraftVoiceNotePresent={data.draftVoiceNotePresent}
          isBlockedByTerms={isBlockedByTerms}
          isPlayingAudio={isPlayingAudio}
          getCurrentAudioTimeMs={() => currentTimeMsRef.current}
          onSubmitReview={submitReviewAction}
          onSubmitted={() => {
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
