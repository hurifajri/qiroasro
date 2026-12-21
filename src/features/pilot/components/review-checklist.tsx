'use client';

import { useTranslations } from 'next-intl';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';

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
import {
  type ActiveTimerState,
  advanceActiveTimer,
  createActiveTimerState,
  getActiveDurationSeconds,
  recordTimerInteraction,
  updateTimerFlags,
} from '@/features/pilot/lib/active-timer';
import {
  type BrowserAudioRecorder,
  createBrowserAudioRecorder,
} from '@/features/pilot/lib/audio-recorder';
import type {
  ReviewerAssessTarget,
  SubmitReviewInput,
} from '@/features/pilot/services/reviews';
import type { ActionResult } from '@/features/pilot/services/student-actions';
import { RULE_CODES, type RuleCode } from '@/lib/tajwid-rules';

function getCurrentMs(): number {
  return Date.now();
}

function buildManualNoteId(count: number): string {
  return `${Date.now()}-${count}`;
}

type HarakatChoice = 1 | 2 | 3 | 4 | 5 | 6 | 7;
type DraftItemState = Readonly<{
  state: 'assessed' | 'unsure' | 'not_assessed';
  perceivedHarakat: HarakatChoice | null;
  makhrajSifatVerdict: 'ok' | 'makhraj_error' | 'sifat_error' | null;
}>;

type DraftManualNote = Readonly<{
  id: string;
  timestampMs: number;
  category: 'makhraj' | 'sifat' | 'mad' | 'other';
  ruleCode: RuleCode | null;
  noteText: string;
}>;

type ChecklistDraft = Readonly<{
  items: Readonly<Record<string, DraftItemState>>;
  manualNotes: readonly DraftManualNote[];
  overallNote: string;
}>;

const HARAKAT_CHOICES: readonly HarakatChoice[] = [1, 2, 3, 4, 5, 6, 7];
const EMPTY_DRAFT: ChecklistDraft = {
  items: {},
  manualNotes: [],
  overallNote: '',
};

const draftListeners = new Map<string, Set<() => void>>();

function subscribeDraft(storageKey: string, listener: () => void): () => void {
  const listeners = draftListeners.get(storageKey) ?? new Set<() => void>();
  listeners.add(listener);
  draftListeners.set(storageKey, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      draftListeners.delete(storageKey);
    }
  };
}

function readRawDraft(storageKey: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function writeRawDraft(storageKey: string, next: ChecklistDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  const listeners = draftListeners.get(storageKey);
  if (listeners) {
    for (const listener of listeners) {
      listener();
    }
  }
}

function clearRawDraft(storageKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // Ignore storage quota errors
  }
  const listeners = draftListeners.get(storageKey);
  if (listeners) {
    for (const listener of listeners) {
      listener();
    }
  }
}

function parseDraft(raw: string | null): ChecklistDraft {
  if (!raw) return EMPTY_DRAFT;
  try {
    const parsed = JSON.parse(raw) as Partial<ChecklistDraft>;
    return {
      items:
        parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
      manualNotes: Array.isArray(parsed.manualNotes) ? parsed.manualNotes : [],
      overallNote:
        typeof parsed.overallNote === 'string' ? parsed.overallNote : '',
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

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

type SubmitReviewFn = (input: SubmitReviewInput) => Promise<
  ActionResult<{
    reviewId: string;
    reviewDurationSec: number;
    durationCapped: boolean;
  }>
>;

type ReviewChecklistProps = Readonly<{
  submissionId: string;
  reviewerRole: 'teacher' | 'assessor';
  targets: readonly ReviewerAssessTarget[];
  initialDraftVoiceNotePresent: boolean;
  isBlockedByTerms: boolean;
  isPlayingAudio: boolean;
  getCurrentAudioTimeMs: () => number;
  onSubmitReview: SubmitReviewFn;
  initialMode?: 'edit' | 'confirm';
  onSubmitted?: () => void;
}>;

/**
 * Strictly anti-anchoring 1-tap checklist & raw-value confirmation summary.
 * - Zero expected harakat values, zero derived verdicts, zero warnings before Submit.
 * - Every harakat button `1..7+` renders with identical neutral styling when unselected.
 */
export function ReviewChecklist({
  submissionId,
  reviewerRole,
  targets,
  initialDraftVoiceNotePresent,
  isBlockedByTerms,
  isPlayingAudio,
  getCurrentAudioTimeMs,
  onSubmitReview,
  initialMode = 'edit',
  onSubmitted,
}: ReviewChecklistProps) {
  const t = useTranslations('pilot_teach');
  const storageKey = `qiroasro:pilot-review-draft:${submissionId}:${reviewerRole}`;

  const rawDraft = useSyncExternalStore(
    (listener) => subscribeDraft(storageKey, listener),
    () => readRawDraft(storageKey),
    () => null,
  );
  const draft = parseDraft(rawDraft);

  const [mode, setMode] = useState<'edit' | 'confirm'>(initialMode);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeSec, setActiveSec] = useState(0);
  const [noteTimestampMs, setNoteTimestampMs] = useState<number>(0);
  const [noteCategory, setNoteCategory] = useState<
    'makhraj' | 'sifat' | 'mad' | 'other'
  >('mad');
  const [noteRuleCode, setNoteRuleCode] = useState<string>('');
  const [noteText, setNoteText] = useState('');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceNoteUploaded, setVoiceNoteUploaded] = useState(
    initialDraftVoiceNotePresent,
  );
  const [voiceNoteMessage, setVoiceNoteMessage] = useState<string | null>(null);
  const [voiceNoteError, setVoiceNoteError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const timerRef = useRef<ActiveTimerState | null>(null);
  const recorderRef = useRef<BrowserAudioRecorder | null>(null);

  useEffect(() => {
    const ensureTimer = () => {
      timerRef.current ??= createActiveTimerState(getCurrentMs());
      return timerRef.current;
    };

    const syncFlags = () => {
      const now = getCurrentMs();
      timerRef.current = updateTimerFlags(ensureTimer(), now, {
        isPageVisible: document.visibilityState === 'visible',
        isPlayingAudio,
        isRecordingVoiceNote: isRecordingVoice,
      });
      setActiveSec(getActiveDurationSeconds(timerRef.current));
    };
    syncFlags();

    const handleInteraction = () => {
      timerRef.current = recordTimerInteraction(ensureTimer(), getCurrentMs());
    };
    const handleVisibility = () => {
      timerRef.current = updateTimerFlags(ensureTimer(), getCurrentMs(), {
        isPageVisible: document.visibilityState === 'visible',
      });
      setActiveSec(getActiveDurationSeconds(timerRef.current));
    };

    const intervalId = window.setInterval(() => {
      timerRef.current = advanceActiveTimer(ensureTimer(), getCurrentMs());
      setActiveSec(getActiveDurationSeconds(timerRef.current));
    }, 1000);

    window.addEventListener('pointerdown', handleInteraction, {
      passive: true,
    });
    window.addEventListener('keydown', handleInteraction, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isPlayingAudio, isRecordingVoice]);

  function updateItem(targetId: string, value: DraftItemState) {
    const currentTimer =
      timerRef.current ?? createActiveTimerState(getCurrentMs());
    timerRef.current = recordTimerInteraction(currentTimer, getCurrentMs());
    writeRawDraft(storageKey, {
      ...draft,
      items: { ...draft.items, [targetId]: value },
    });
  }

  function handleAddNote() {
    const trimmed = noteText.trim();
    if (!trimmed) return;
    const currentTimer =
      timerRef.current ?? createActiveTimerState(getCurrentMs());
    timerRef.current = recordTimerInteraction(currentTimer, getCurrentMs());
    const nextNote: DraftManualNote = {
      id: buildManualNoteId(draft.manualNotes.length),
      timestampMs: Math.max(0, Math.floor(noteTimestampMs)),
      category: noteCategory,
      ruleCode: noteRuleCode ? (noteRuleCode as RuleCode) : null,
      noteText: trimmed,
    };
    writeRawDraft(storageKey, {
      ...draft,
      manualNotes: [...draft.manualNotes, nextNote],
    });
    setNoteText('');
  }

  function handleRemoveNote(noteId: string) {
    writeRawDraft(storageKey, {
      ...draft,
      manualNotes: draft.manualNotes.filter((n) => n.id !== noteId),
    });
  }

  async function handleStartVoiceNote() {
    setVoiceNoteError(null);
    setVoiceNoteMessage(null);
    try {
      const recorder = await createBrowserAudioRecorder();
      recorderRef.current = recorder;
      setIsRecordingVoice(true);
    } catch {
      setVoiceNoteError(t('checklist.voice_note_mic_error'));
    }
  }

  async function handleStopAndUploadVoiceNote() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    setIsRecordingVoice(false);
    setVoiceNoteError(null);
    setVoiceNoteMessage(t('checklist.voice_note_uploading'));

    try {
      const recorded = await recorder.stop();
      const initRes = await fetch(
        `/api/pilot/reviews/${encodeURIComponent(submissionId)}/voice-note`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mimeType: recorded.mimeType }),
        },
      );
      const initData = (await initRes.json()) as {
        uploadUrl?: string;
        mimeType?: string;
        error?: string;
      };
      if (!initRes.ok || !initData.uploadUrl || !initData.mimeType) {
        setVoiceNoteMessage(null);
        setVoiceNoteError(
          initData.error ?? t('checklist.voice_note_upload_error'),
        );
        return;
      }

      const putRes = await fetch(initData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': initData.mimeType },
        body: recorded.blob,
      });
      if (!putRes.ok) {
        setVoiceNoteMessage(null);
        setVoiceNoteError(t('checklist.voice_note_upload_error'));
        return;
      }

      const confirmRes = await fetch(
        `/api/pilot/reviews/${encodeURIComponent(submissionId)}/voice-note/confirm`,
        { method: 'POST' },
      );
      if (!confirmRes.ok) {
        setVoiceNoteMessage(null);
        setVoiceNoteError(t('checklist.voice_note_upload_error'));
        return;
      }

      setVoiceNoteUploaded(true);
      setVoiceNoteMessage(t('checklist.voice_note_saved'));
    } catch {
      setVoiceNoteMessage(null);
      setVoiceNoteError(t('checklist.voice_note_upload_error'));
    }
  }

  function handleFinalSubmit() {
    setSubmitError(null);
    const currentTimer =
      timerRef.current ?? createActiveTimerState(getCurrentMs());
    const finalSeconds = getActiveDurationSeconds(currentTimer, getCurrentMs());
    const items = targets.map((target) => {
      const entry = draft.items[target.id];
      if (!entry || entry.state === 'not_assessed') {
        return {
          targetItemId: target.id,
          state: 'not_assessed' as const,
          perceivedHarakat: null,
          makhrajSifatVerdict: null,
        };
      }
      if (entry.state === 'unsure') {
        return {
          targetItemId: target.id,
          state: 'unsure' as const,
          perceivedHarakat: null,
          makhrajSifatVerdict: null,
        };
      }
      return {
        targetItemId: target.id,
        state: 'assessed' as const,
        perceivedHarakat: target.type === 'mad' ? entry.perceivedHarakat : null,
        makhrajSifatVerdict:
          target.type === 'makhraj_sifat'
            ? (entry.makhrajSifatVerdict ?? 'ok')
            : null,
      };
    });

    startTransition(async () => {
      const result = await onSubmitReview({
        submissionId,
        items,
        manualNotes: draft.manualNotes.map((n) => ({
          timestampMs: n.timestampMs,
          category: n.category,
          ruleCode: n.ruleCode,
          noteText: n.noteText,
        })),
        overallNote: draft.overallNote.trim() || null,
        reviewDurationSec: finalSeconds,
      });

      if (!result.ok) {
        setSubmitError(result.error);
        return;
      }

      clearRawDraft(storageKey);
      onSubmitted?.();
    });
  }

  if (mode === 'confirm') {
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
            <p>
              {t('confirm.notes_count', { count: draft.manualNotes.length })}
            </p>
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
            onClick={() => {
              setMode('edit');
            }}
          >
            {t('confirm.back_to_edit')}
          </Button>
          <Button
            type="button"
            disabled={isPending || isBlockedByTerms}
            className="min-h-11"
            onClick={handleFinalSubmit}
          >
            {isPending ? t('confirm.submitting') : t('confirm.submit_final')}
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <div className="space-y-4" data-testid="review-checklist-editor">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>{t('checklist.neutral_note')}</span>
        <span className="font-mono">
          {t('checklist.active_timer', { seconds: activeSec })}
        </span>
      </div>

      {targets.map((target) => {
        const entry = draft.items[target.id];
        return (
          <Card key={target.id}>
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
                      entry?.state === 'assessed' &&
                      entry.perceivedHarakat === num;
                    return (
                      <Button
                        key={num}
                        type="button"
                        variant={isSelected ? 'default' : 'outline'}
                        aria-pressed={isSelected}
                        className="min-h-11 min-w-11"
                        onClick={() => {
                          updateItem(target.id, {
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
                  {(['ok', 'makhraj_error', 'sifat_error'] as const).map(
                    (choice) => {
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
                            updateItem(target.id, {
                              state: 'assessed',
                              perceivedHarakat: null,
                              makhrajSifatVerdict: choice,
                            });
                          }}
                        >
                          {t(`checklist.ms_${choice}`)}
                        </Button>
                      );
                    },
                  )}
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
                    updateItem(target.id, {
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
                    !entry || entry.state === 'not_assessed'
                      ? 'secondary'
                      : 'outline'
                  }
                  aria-pressed={!entry || entry.state === 'not_assessed'}
                  className="min-h-11"
                  onClick={() => {
                    updateItem(target.id, {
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
      })}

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
              onClick={() => {
                setNoteTimestampMs(getCurrentAudioTimeMs());
              }}
            >
              {t('checklist.tap_current_time')} ({formatMs(noteTimestampMs)})
            </Button>
            <select
              aria-label={t('checklist.note_category_label')}
              value={noteCategory}
              onChange={(event) => {
                setNoteCategory(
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
                setNoteRuleCode(event.target.value);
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
              setNoteText(event.target.value);
            }}
            placeholder={t('checklist.note_placeholder')}
          />
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={handleAddNote}
          >
            {t('checklist.add_note')}
          </Button>

          {draft.manualNotes.length > 0 ? (
            <ul className="space-y-2 pt-2">
              {draft.manualNotes.map((note) => (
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
                      handleRemoveNote(note.id);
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
                onClick={() => {
                  void handleStopAndUploadVoiceNote();
                }}
              >
                {t('checklist.voice_note_stop_upload')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={isBlockedByTerms}
                className="min-h-11"
                onClick={() => {
                  void handleStartVoiceNote();
                }}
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
              value={draft.overallNote}
              onChange={(event) => {
                writeRawDraft(storageKey, {
                  ...draft,
                  overallNote: event.target.value,
                });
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
            onClick={() => {
              setMode('confirm');
            }}
          >
            {t('checklist.review_summary_button')}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
