'use client';

import { useTranslations } from 'next-intl';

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
import { Textarea } from '@/components/ui/textarea';
import type { ReviewerAssessTarget } from '@/features/pilot/services/reviews';
import { RULE_CODES, type RuleCode } from '@/lib/tajwid-rules';

export type HarakatChoice = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type DraftItemState = Readonly<{
  state: 'assessed' | 'unsure' | 'not_assessed';
  perceivedHarakat: HarakatChoice | null;
  makhrajSifatVerdict: 'ok' | 'makhraj_error' | 'sifat_error' | null;
}>;

export type ManualNoteCategory = 'makhraj' | 'sifat' | 'mad' | 'other';

export type DraftManualNote = Readonly<{
  id: string;
  timestampMs: number;
  category: ManualNoteCategory;
  ruleCode: RuleCode | null;
  noteText: string;
}>;

export type ChecklistDraft = Readonly<{
  items: Readonly<Record<string, DraftItemState>>;
  manualNotes: readonly DraftManualNote[];
  overallNote: string;
}>;

const HARAKAT_CHOICES: readonly HarakatChoice[] = [1, 2, 3, 4, 5, 6, 7];

function formatMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function formatRawValue(
  target: ReviewerAssessTarget,
  entry: DraftItemState | undefined,
  unsureLabel: string,
  notAssessedLabel: string,
): string {
  if (!entry || entry.state === 'not_assessed') {
    return notAssessedLabel;
  }
  if (entry.state === 'unsure') {
    return unsureLabel;
  }
  if (target.type === 'mad') {
    if (entry.perceivedHarakat === null) return notAssessedLabel;
    return entry.perceivedHarakat === 7 ? '7+' : String(entry.perceivedHarakat);
  }
  return entry.makhrajSifatVerdict ?? 'ok';
}

export function ReviewConfirmationCard({
  targets,
  draft,
  voiceNoteUploaded,
  activeSec,
  submitError,
  isPending,
  isBlockedByTerms,
  onBackToEdit,
  onSubmitFinal,
}: Readonly<{
  targets: readonly ReviewerAssessTarget[];
  draft: ChecklistDraft;
  voiceNoteUploaded: boolean;
  activeSec: number;
  submitError: string | null;
  isPending: boolean;
  isBlockedByTerms: boolean;
  onBackToEdit: () => void;
  onSubmitFinal: () => void;
}>) {
  const t = useTranslations('pilot_teach');

  return (
    <Card data-testid="review-confirmation-summary">
      <CardHeader>
        <CardTitle className="text-base">{t('confirm.title')}</CardTitle>
        <CardDescription>{t('confirm.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-2">
          {targets.map((target) => (
            <li
              key={target.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
            >
              <div>
                <p className="font-medium">{target.label}</p>
                <p className="text-xs text-muted-foreground">
                  {target.ruleCode} · {target.targetSurfaceText}
                </p>
              </div>
              <Badge variant="outline">
                {formatRawValue(
                  target,
                  draft.items[target.id],
                  t('checklist.unsure'),
                  t('checklist.not_assessed'),
                )}
              </Badge>
            </li>
          ))}
        </ul>

        <div className="space-y-1 rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
          <p>{t('confirm.notes_count', { count: draft.manualNotes.length })}</p>
          <p>
            {t('confirm.voice_note_status', {
              status: voiceNoteUploaded
                ? t('confirm.present')
                : t('confirm.none'),
            })}
          </p>
          <p>{t('confirm.active_seconds', { seconds: activeSec })}</p>
        </div>

        {submitError ? (
          <p role="alert" className="text-sm text-destructive">
            {submitError}
          </p>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-wrap justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={onBackToEdit}
        >
          {t('confirm.back_to_edit')}
        </Button>
        <Button
          type="button"
          disabled={isPending || isBlockedByTerms}
          className="min-h-11"
          onClick={onSubmitFinal}
        >
          {isPending ? t('confirm.submitting') : t('confirm.submit_final')}
        </Button>
      </CardFooter>
    </Card>
  );
}

/** Strictly anti-anchoring target card: every unselected harakat button `1..7+` has identical neutral styling. */
export function TargetItemCard({
  target,
  entry,
  onUpdate,
}: Readonly<{
  target: ReviewerAssessTarget;
  entry: DraftItemState | undefined;
  onUpdate: (value: DraftItemState) => void;
}>) {
  const t = useTranslations('pilot_teach');

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{target.label}</CardTitle>
          <Badge variant="outline" className="font-mono text-xs">
            {target.ruleCode}
          </Badge>
        </div>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <span dir="rtl" className="text-base text-foreground">
            {target.targetSurfaceText}
          </span>
          <span className="text-xs">#{target.wordIndex}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {target.type === 'mad' ? (
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={target.label}
          >
            {HARAKAT_CHOICES.map((num) => {
              const isSelected =
                entry?.state === 'assessed' && entry.perceivedHarakat === num;
              return (
                <Button
                  key={num}
                  type="button"
                  variant={isSelected ? 'default' : 'outline'}
                  aria-pressed={isSelected}
                  className="min-h-11 min-w-11"
                  onClick={() => {
                    onUpdate({
                      state: 'assessed',
                      perceivedHarakat: num,
                      makhrajSifatVerdict: null,
                    });
                  }}
                >
                  {num === 7 ? '7+' : String(num)}
                </Button>
              );
            })}
          </div>
        ) : (
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={target.label}
          >
            {(['ok', 'makhraj_error', 'sifat_error'] as const).map((choice) => {
              const isSelected =
                entry?.state === 'assessed' &&
                entry.makhrajSifatVerdict === choice;
              return (
                <Button
                  key={choice}
                  type="button"
                  variant={isSelected ? 'default' : 'outline'}
                  aria-pressed={isSelected}
                  className="min-h-11"
                  onClick={() => {
                    onUpdate({
                      state: 'assessed',
                      perceivedHarakat: null,
                      makhrajSifatVerdict: choice,
                    });
                  }}
                >
                  {t(`checklist.ms_${choice}`)}
                </Button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={entry?.state === 'unsure' ? 'default' : 'outline'}
            aria-pressed={entry?.state === 'unsure'}
            className="min-h-11"
            onClick={() => {
              onUpdate({
                state: 'unsure',
                perceivedHarakat: null,
                makhrajSifatVerdict: null,
              });
            }}
          >
            {t('checklist.unsure')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={
              !entry || entry.state === 'not_assessed' ? 'secondary' : 'outline'
            }
            aria-pressed={!entry || entry.state === 'not_assessed'}
            className="min-h-11"
            onClick={() => {
              onUpdate({
                state: 'not_assessed',
                perceivedHarakat: null,
                makhrajSifatVerdict: null,
              });
            }}
          >
            {t('checklist.not_assessed')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function ManualNotesCard({
  manualNotes,
  noteTimestampMs,
  noteCategory,
  noteRuleCode,
  noteText,
  onCaptureTimestamp,
  onCategoryChange,
  onRuleCodeChange,
  onNoteTextChange,
  onAddNote,
  onRemoveNote,
}: Readonly<{
  manualNotes: readonly DraftManualNote[];
  noteTimestampMs: number;
  noteCategory: ManualNoteCategory;
  noteRuleCode: string;
  noteText: string;
  onCaptureTimestamp: () => void;
  onCategoryChange: (value: ManualNoteCategory) => void;
  onRuleCodeChange: (value: string) => void;
  onNoteTextChange: (value: string) => void;
  onAddNote: () => void;
  onRemoveNote: (noteId: string) => void;
}>) {
  const t = useTranslations('pilot_teach');

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {t('checklist.manual_notes_title')}
        </CardTitle>
        <CardDescription>
          {t('checklist.manual_notes_description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={onCaptureTimestamp}
          >
            {t('checklist.tap_current_time')} ({formatMs(noteTimestampMs)})
          </Button>
          <select
            aria-label={t('checklist.note_category_label')}
            value={noteCategory}
            onChange={(event) => {
              onCategoryChange(
                event.target.value as 'makhraj' | 'sifat' | 'mad' | 'other',
              );
            }}
            className="min-h-11 rounded-md border bg-background px-3 text-sm"
          >
            <option value="mad">mad</option>
            <option value="makhraj">makhraj</option>
            <option value="sifat">sifat</option>
            <option value="other">other</option>
          </select>
          <select
            aria-label={t('checklist.note_rule_label')}
            value={noteRuleCode}
            onChange={(event) => {
              onRuleCodeChange(event.target.value);
            }}
            className="min-h-11 rounded-md border bg-background px-3 text-sm"
          >
            <option value="">{t('checklist.note_rule_optional')}</option>
            {RULE_CODES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>
        <Textarea
          value={noteText}
          onChange={(event) => {
            onNoteTextChange(event.target.value);
          }}
          placeholder={t('checklist.note_placeholder')}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={onAddNote}
        >
          {t('checklist.add_note')}
        </Button>

        {manualNotes.length > 0 ? (
          <ul className="space-y-2 pt-2">
            {manualNotes.map((note) => (
              <li
                key={note.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-mono">
                      {formatMs(note.timestampMs)}
                    </span>
                    <Badge variant="outline">{note.category}</Badge>
                    {note.ruleCode ? (
                      <span className="font-mono">{note.ruleCode}</span>
                    ) : null}
                  </div>
                  <p>{note.noteText}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  onClick={() => {
                    onRemoveNote(note.id);
                  }}
                >
                  {t('checklist.remove_note')}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function VoiceAndOverallCard({
  isRecordingVoice,
  voiceNoteUploaded,
  voiceNoteMessage,
  voiceNoteError,
  overallNote,
  isBlockedByTerms,
  onStartVoice,
  onStopVoice,
  onOverallNoteChange,
  onReviewSummary,
}: Readonly<{
  isRecordingVoice: boolean;
  voiceNoteUploaded: boolean;
  voiceNoteMessage: string | null;
  voiceNoteError: string | null;
  overallNote: string;
  isBlockedByTerms: boolean;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onOverallNoteChange: (value: string) => void;
  onReviewSummary: () => void;
}>) {
  const t = useTranslations('pilot_teach');

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {t('checklist.voice_and_overall_title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {isRecordingVoice ? (
            <Button
              type="button"
              variant="destructive"
              className="min-h-11"
              onClick={onStopVoice}
            >
              {t('checklist.voice_note_stop_upload')}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={isBlockedByTerms}
              className="min-h-11"
              onClick={onStartVoice}
            >
              {voiceNoteUploaded
                ? t('checklist.voice_note_replace')
                : t('checklist.voice_note_record')}
            </Button>
          )}
          {voiceNoteUploaded ? (
            <Badge variant="secondary">
              {t('checklist.voice_note_present_badge')}
            </Badge>
          ) : null}
        </div>
        {voiceNoteMessage ? (
          <p role="status" className="text-xs text-muted-foreground">
            {voiceNoteMessage}
          </p>
        ) : null}
        {voiceNoteError ? (
          <p role="alert" className="text-xs text-destructive">
            {voiceNoteError}
          </p>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="overall-note-input" className="text-sm font-medium">
            {t('checklist.overall_note_label')}
          </label>
          <Textarea
            id="overall-note-input"
            value={overallNote}
            onChange={(event) => {
              onOverallNoteChange(event.target.value);
            }}
            placeholder={t('checklist.overall_note_placeholder')}
          />
        </div>
      </CardContent>
      <CardFooter>
        <Button
          type="button"
          disabled={isBlockedByTerms}
          className="min-h-11 w-full sm:w-auto"
          onClick={onReviewSummary}
        >
          {t('checklist.review_summary_button')}
        </Button>
      </CardFooter>
    </Card>
  );
}
