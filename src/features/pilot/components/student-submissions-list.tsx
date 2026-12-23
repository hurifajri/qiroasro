'use client';

import { PlayIcon, Trash2Icon } from 'lucide-react';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useRouter } from '@/i18n/navigation';

import type { StudentSubmissionItem } from '../services/student-portal';
import { StudentFeedbackCard } from './student-feedback-card';

type StudentSubmissionsListProps = Readonly<{
  submissions: readonly StudentSubmissionItem[];
}>;

async function deleteSubmissionRequest(
  submissionId: string,
  fallbackError: string,
): Promise<Readonly<{ ok: true }> | Readonly<{ ok: false; error: string }>> {
  const res = await fetch(`/api/pilot/submissions/${submissionId}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const json = (await res.json()) as { error?: string };
    return { ok: false, error: json.error ?? fallbackError };
  }
  return { ok: true };
}

export function StudentSubmissionsList({
  submissions,
}: StudentSubmissionsListProps) {
  const t = useTranslations('pilot_classes.submissions');
  const router = useRouter();
  const [audioUrls, setAudioUrls] = useState<Readonly<Record<string, string>>>(
    {},
  );
  const retriedIdsRef = useRef<Set<string>>(new Set());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadAudioUrl = async (submissionId: string) => {
    setErrorMessage(null);
    const res = await fetch(`/api/pilot/submissions/${submissionId}/audio-url`);
    const json = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !json.url) {
      setErrorMessage(json.error ?? t('playback_error'));
      return;
    }
    const freshUrl = json.url;
    setAudioUrls((prev) => ({ ...prev, [submissionId]: freshUrl }));
  };

  const handleAudioError = async (submissionId: string) => {
    if (retriedIdsRef.current.has(submissionId)) {
      setErrorMessage(t('playback_error'));
      return;
    }
    retriedIdsRef.current.add(submissionId);
    await loadAudioUrl(submissionId);
  };

  const handleDelete = async (submissionId: string) => {
    setErrorMessage(null);
    setDeletingId(submissionId);
    const result = await deleteSubmissionRequest(
      submissionId,
      t('delete_error'),
    );
    setDeletingId(null);
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    router.refresh();
  };

  if (submissions.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {t('empty')}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {errorMessage && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      )}
      {submissions.map((sub) => {
        const audioUrl = audioUrls[sub.id];
        return (
          <Card key={sub.id}>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    {sub.assignmentTitle}
                  </CardTitle>
                  <CardDescription>{sub.className}</CardDescription>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline">{t(`status_${sub.status}`)}</Badge>
                  {sub.teacherReview && (
                    <Badge variant="default">{t('reviewed_badge')}</Badge>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {audioUrl && (
                <audio
                  controls
                  src={audioUrl}
                  onError={() => void handleAudioError(sub.id)}
                  className="w-full"
                />
              )}
              {sub.teacherReview && (
                <StudentFeedbackCard
                  submissionId={sub.id}
                  review={sub.teacherReview}
                />
              )}
              <div className="flex flex-wrap gap-2">
                {sub.status === 'ready_for_review' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => void loadAudioUrl(sub.id)}
                    className="min-h-11 flex-1 sm:flex-none"
                  >
                    <PlayIcon className="size-4" />
                    {audioUrl ? t('refresh_audio') : t('play_audio')}
                  </Button>
                )}
                <Dialog>
                  <DialogTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="min-h-11 flex-1 text-destructive sm:flex-none"
                    >
                      <Trash2Icon className="size-4" />
                      {t('delete_button')}
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{t('delete_dialog_title')}</DialogTitle>
                      <DialogDescription>
                        {t('delete_dialog_description')}
                      </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={deletingId === sub.id}
                        onClick={() => void handleDelete(sub.id)}
                      >
                        {deletingId === sub.id
                          ? t('deleting')
                          : t('delete_confirm')}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
