'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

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
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { TeachDashboardData } from '@/features/pilot/services/reviews';
import {
  createAssignmentAction,
  createClassAction,
  grantTeacherTermsAction,
} from '@/features/pilot/services/teach-actions';
import { Link, useRouter } from '@/i18n/navigation';

type TeachDashboardProps = Readonly<{
  data: TeachDashboardData;
}>;

function formatShortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

function TeacherTermsCard({
  termsCopy,
  isDraftBlockedInProduction,
  termsAccepted,
  termsError,
  isPending,
  onTermsAcceptedChange,
  onAccept,
}: Readonly<{
  termsCopy: TeachDashboardData['teacherTermsCopy'];
  isDraftBlockedInProduction: boolean;
  termsAccepted: boolean;
  termsError: string | null;
  isPending: boolean;
  onTermsAcceptedChange: (checked: boolean) => void;
  onAccept: () => void;
}>) {
  const t = useTranslations('pilot_teach');

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t('terms.title')}</CardTitle>
          {termsCopy.status === 'draft' ? (
            <Badge variant="outline">{t('terms.draft_badge')}</Badge>
          ) : null}
        </div>
        <CardDescription>{t('terms.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
          {termsCopy.canonicalText}
        </p>
        {isDraftBlockedInProduction ? (
          <p role="alert" className="text-sm text-destructive">
            {t('terms.draft_blocked_production')}
          </p>
        ) : (
          <label className="flex items-start gap-3 text-sm">
            <Checkbox
              checked={termsAccepted}
              onCheckedChange={(checked) => {
                onTermsAcceptedChange(checked === true);
              }}
            />
            <span>{t('terms.checkbox_label')}</span>
          </label>
        )}
        {termsError ? (
          <p role="alert" className="text-sm text-destructive">
            {termsError}
          </p>
        ) : null}
      </CardContent>
      <CardFooter>
        <Button
          type="button"
          disabled={isPending || !termsAccepted || isDraftBlockedInProduction}
          className="min-h-11"
          onClick={onAccept}
        >
          {t('terms.accept_button')}
        </Button>
      </CardFooter>
    </Card>
  );
}

function ReviewQueueCard({
  userRole,
  queue,
}: Readonly<{
  userRole: TeachDashboardData['userRole'];
  queue: TeachDashboardData['queue'];
}>) {
  const t = useTranslations('pilot_teach');

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('queue.title')}</CardTitle>
        <CardDescription>
          {userRole === 'assessor'
            ? t('queue.assessor_description')
            : t('queue.teacher_description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('queue.empty')}</p>
        ) : (
          <ul className="space-y-2">
            {queue.map((item) => (
              <li
                key={item.submissionId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{item.assignmentTitle}</span>
                    <Badge variant="outline" className="font-mono text-xs">
                      #{formatShortId(item.submissionId)}
                    </Badge>
                    {item.hasDraftReview ? (
                      <Badge variant="secondary">
                        {t('queue.draft_badge')}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.className} · {item.surahName} ({item.ayahRange})
                  </p>
                </div>
                <Button asChild className="min-h-11">
                  <Link href={`/teach/review/${item.submissionId}`}>
                    {item.hasDraftReview
                      ? t('queue.resume_button')
                      : t('queue.review_button')}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function ClassesSummaryList({
  userRole,
  classes,
}: Readonly<{
  userRole: TeachDashboardData['userRole'];
  classes: TeachDashboardData['classes'];
}>) {
  const t = useTranslations('pilot_teach');

  if (classes.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">{t('classes.empty')}</p>
    );
  }

  return (
    <div className="space-y-3">
      {classes.map((cls) => (
        <div key={cls.id} className="space-y-3 rounded-md border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-medium">{cls.name}</h3>
              {cls.inviteCode ? (
                <p className="font-mono text-xs text-muted-foreground">
                  {t('classes.invite_code', { code: cls.inviteCode })}
                </p>
              ) : null}
            </div>
            {userRole === 'teacher' ? (
              <Button asChild variant="outline" className="min-h-11">
                <Link href={`/teach/classes/${cls.id}/profile`}>
                  {t('classes.edit_profile_link')}
                </Link>
              </Button>
            ) : null}
          </div>
          {cls.assignments.length > 0 ? (
            <ul className="space-y-2">
              {cls.assignments.map((assignment) => (
                <li
                  key={assignment.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-medium text-foreground">
                      {assignment.title}
                    </p>
                    <p className="text-muted-foreground">
                      {assignment.surahName} ({assignment.ayahRange})
                    </p>
                  </div>
                  <Badge variant="outline">
                    {t('coverage.badge', {
                      testable: assignment.coverage.testableCheckCount,
                      total: assignment.coverage.checks.length,
                    })}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function CreateClassForm({
  newClassName,
  isPending,
  classError,
  classMessage,
  onNameChange,
  onSubmit,
}: Readonly<{
  newClassName: string;
  isPending: boolean;
  classError: string | null;
  classMessage: string | null;
  onNameChange: (value: string) => void;
  onSubmit: () => void;
}>) {
  const t = useTranslations('pilot_teach');

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">{t('classes.create_title')}</h3>
      <Input
        value={newClassName}
        onChange={(event) => {
          onNameChange(event.target.value);
        }}
        placeholder={t('classes.create_placeholder')}
      />
      <Button
        type="button"
        disabled={isPending || !newClassName.trim()}
        className="min-h-11 w-full"
        onClick={onSubmit}
      >
        {t('classes.create_button')}
      </Button>
      {classError ? (
        <p role="alert" className="text-xs text-destructive">
          {classError}
        </p>
      ) : null}
      {classMessage ? (
        <p role="status" className="text-xs text-foreground">
          {classMessage}
        </p>
      ) : null}
    </div>
  );
}

function CreateAssignmentForm({
  classes,
  pilotVerses,
  selectedClassId,
  selectedVerseId,
  assignmentTitle,
  isPending,
  assignmentError,
  assignmentMessage,
  onClassChange,
  onVerseChange,
  onTitleChange,
  onSubmit,
}: Readonly<{
  classes: TeachDashboardData['classes'];
  pilotVerses: TeachDashboardData['pilotVerses'];
  selectedClassId: string;
  selectedVerseId: string;
  assignmentTitle: string;
  isPending: boolean;
  assignmentError: string | null;
  assignmentMessage: string | null;
  onClassChange: (value: string) => void;
  onVerseChange: (value: string) => void;
  onTitleChange: (value: string) => void;
  onSubmit: () => void;
}>) {
  const t = useTranslations('pilot_teach');
  const selectedVerse = pilotVerses.find((v) => v.id === selectedVerseId);

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">{t('assignments.create_title')}</h3>
      {classes.length === 0 || pilotVerses.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t('assignments.prerequisites_missing')}
        </p>
      ) : (
        <>
          <select
            aria-label={t('assignments.class_label')}
            value={selectedClassId}
            onChange={(event) => {
              onClassChange(event.target.value);
            }}
            className="min-h-11 w-full rounded-md border bg-background px-3 text-sm"
          >
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('assignments.verse_label')}
            value={selectedVerseId}
            onChange={(event) => {
              onVerseChange(event.target.value);
            }}
            className="min-h-11 w-full rounded-md border bg-background px-3 text-sm"
          >
            {pilotVerses.map((v) => (
              <option key={v.id} value={v.id}>
                {v.surahName} ({v.ayahRange}) — {v.verseKey}
              </option>
            ))}
          </select>
          {selectedVerse ? (
            <p className="text-xs text-muted-foreground">
              {t('coverage.preview', {
                assessCount: selectedVerse.coverage.assessTotalCount,
                testable: selectedVerse.coverage.testableCheckCount,
                total: selectedVerse.coverage.checks.length,
              })}
            </p>
          ) : null}
          <Input
            value={assignmentTitle}
            onChange={(event) => {
              onTitleChange(event.target.value);
            }}
            placeholder={t('assignments.title_placeholder')}
          />
          <Button
            type="button"
            disabled={isPending || !assignmentTitle.trim()}
            className="min-h-11 w-full"
            onClick={onSubmit}
          >
            {t('assignments.create_button')}
          </Button>
        </>
      )}
      {assignmentError ? (
        <p role="alert" className="text-xs text-destructive">
          {assignmentError}
        </p>
      ) : null}
      {assignmentMessage ? (
        <p role="status" className="text-xs text-foreground">
          {assignmentMessage}
        </p>
      ) : null}
    </div>
  );
}

function SubmittedReviewsCard({
  submittedReviews,
}: Readonly<{
  submittedReviews: TeachDashboardData['submittedReviews'];
}>) {
  const t = useTranslations('pilot_teach');
  if (submittedReviews.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('submitted_list.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {submittedReviews.map((item) => (
            <li
              key={item.reviewId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
            >
              <div>
                <p className="font-medium">{item.assignmentTitle}</p>
                <p className="text-xs text-muted-foreground">
                  {item.className} · {item.verseKey} ·{' '}
                  {t('submitted.duration_label', {
                    seconds: item.reviewDurationSec,
                  })}
                </p>
              </div>
              <Button asChild variant="outline" className="min-h-11">
                <Link href={`/teach/review/${item.submissionId}`}>
                  {t('submitted_list.view_button')}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function TeachDashboard({ data }: TeachDashboardProps) {
  const t = useTranslations('pilot_teach');
  const locale = useLocale();
  const router = useRouter();

  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);

  const [newClassName, setNewClassName] = useState('');
  const [classError, setClassError] = useState<string | null>(null);
  const [classMessage, setClassMessage] = useState<string | null>(null);

  const [selectedClassId, setSelectedClassId] = useState(
    data.classes[0]?.id ?? '',
  );
  const [selectedVerseId, setSelectedVerseId] = useState(
    data.pilotVerses[0]?.id ?? '',
  );
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [assignmentMessage, setAssignmentMessage] = useState<string | null>(
    null,
  );

  const [isPending, startTransition] = useTransition();

  function handleAcceptTerms() {
    setTermsError(null);
    startTransition(async () => {
      const result = await grantTeacherTermsAction({
        accepted: termsAccepted,
        locale,
      });
      if (!result.ok) {
        setTermsError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function handleCreateClass() {
    setClassError(null);
    setClassMessage(null);
    startTransition(async () => {
      const result = await createClassAction({ name: newClassName });
      if (!result.ok) {
        setClassError(result.error);
        return;
      }
      setNewClassName('');
      setClassMessage(
        t('classes.created_success', {
          name: result.data.name,
          code: result.data.inviteCode,
        }),
      );
      setSelectedClassId(result.data.id);
      router.refresh();
    });
  }

  function handleCreateAssignment() {
    setAssignmentError(null);
    setAssignmentMessage(null);
    startTransition(async () => {
      const result = await createAssignmentAction({
        classId: selectedClassId,
        pilotVerseId: selectedVerseId,
        title: assignmentTitle,
      });
      if (!result.ok) {
        setAssignmentError(result.error);
        return;
      }
      setAssignmentTitle('');
      setAssignmentMessage(
        t('assignments.created_success', { title: result.data.title }),
      );
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {t('title')}
            </h1>
            <Badge variant="secondary">{data.userRole}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/teach/mad-lab">{t('mad_lab_link')}</Link>
          </Button>
          {data.isPilotAdmin ? (
            <Button asChild variant="outline" className="min-h-11">
              <Link href="/teach/admin/exports">{t('exports.link_label')}</Link>
            </Button>
          ) : null}
        </div>
      </div>

      {!data.hasTeacherTerms ? (
        <TeacherTermsCard
          termsCopy={data.teacherTermsCopy}
          isDraftBlockedInProduction={data.isDraftBlockedInProduction}
          termsAccepted={termsAccepted}
          termsError={termsError}
          isPending={isPending}
          onTermsAcceptedChange={setTermsAccepted}
          onAccept={handleAcceptTerms}
        />
      ) : null}

      <ReviewQueueCard userRole={data.userRole} queue={data.queue} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('classes.title')}</CardTitle>
          <CardDescription>
            {data.userRole === 'teacher'
              ? t('classes.teacher_description')
              : t('classes.assessor_description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ClassesSummaryList userRole={data.userRole} classes={data.classes} />

          {data.userRole === 'teacher' ? (
            <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
              <CreateClassForm
                newClassName={newClassName}
                isPending={isPending}
                classError={classError}
                classMessage={classMessage}
                onNameChange={setNewClassName}
                onSubmit={handleCreateClass}
              />

              <CreateAssignmentForm
                classes={data.classes}
                pilotVerses={data.pilotVerses}
                selectedClassId={selectedClassId}
                selectedVerseId={selectedVerseId}
                assignmentTitle={assignmentTitle}
                isPending={isPending}
                assignmentError={assignmentError}
                assignmentMessage={assignmentMessage}
                onClassChange={setSelectedClassId}
                onVerseChange={setSelectedVerseId}
                onTitleChange={setAssignmentTitle}
                onSubmit={handleCreateAssignment}
              />
            </div>
          ) : null}
        </CardContent>
      </Card>

      <SubmittedReviewsCard submittedReviews={data.submittedReviews} />
    </div>
  );
}
