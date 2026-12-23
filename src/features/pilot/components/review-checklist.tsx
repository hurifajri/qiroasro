'use client';

import { useTranslations } from 'next-intl';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';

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
import type { RuleCode } from '@/lib/tajwid-rules';

import {
  type ChecklistDraft,
  type DraftItemState,
  type DraftManualNote,
  ManualNotesCard,
  ReviewConfirmationCard,
  TargetItemCard,
  VoiceAndOverallCard,
} from './review-checklist-sections';

function getCurrentMs(): number {
  return Date.now();
}

function buildManualNoteId(count: number): string {
  return `${Date.now()}-${count}`;
}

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

function notifyDraftListeners(storageKey: string): void {
  const listeners = draftListeners.get(storageKey);
  if (listeners) {
    for (const listener of listeners) {
      listener();
    }
  }
}

function writeRawDraft(storageKey: string, next: ChecklistDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  notifyDraftListeners(storageKey);
}

function clearRawDraft(storageKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // Ignore storage quota errors
  }
  notifyDraftListeners(storageKey);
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

async function uploadVoiceNoteDraft(
  submissionId: string,
  recorder: BrowserAudioRecorder,
  fallbackError: string,
): Promise<Readonly<{ ok: true }> | Readonly<{ ok: false; error: string }>> {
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
      return { ok: false, error: initData.error ?? fallbackError };
    }

    const putRes = await fetch(initData.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': initData.mimeType },
      body: recorded.blob,
    });
    if (!putRes.ok) {
      return { ok: false, error: fallbackError };
    }

    const confirmRes = await fetch(
      `/api/pilot/reviews/${encodeURIComponent(submissionId)}/voice-note/confirm`,
      { method: 'POST' },
    );
    if (!confirmRes.ok) {
      return { ok: false, error: fallbackError };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: fallbackError };
  }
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
 * Zero expected harakat values, zero derived verdicts, zero warnings before Submit.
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
    () => initialDraftVoiceNotePresent,
  );
  const [voiceNoteMessage, setVoiceNoteMessage] = useState<string | null>(null);
  const [voiceNoteError, setVoiceNoteError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const timerRef = useRef<ActiveTimerState | null>(null);
  const recorderRef = useRef<BrowserAudioRecorder | null>(null);

  useEffect(() => {
    const ensureTimer = (): ActiveTimerState => {
      const existing = timerRef.current;
      if (existing) {
        return existing;
      }
      const created = createActiveTimerState(getCurrentMs());
      timerRef.current = created;
      return created;
    };

    const syncFlags = () => {
      timerRef.current = updateTimerFlags(ensureTimer(), getCurrentMs(), {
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

    const result = await uploadVoiceNoteDraft(
      submissionId,
      recorder,
      t('checklist.voice_note_upload_error'),
    );
    if (!result.ok) {
      setVoiceNoteMessage(null);
      setVoiceNoteError(result.error);
      return;
    }
    setVoiceNoteUploaded(true);
    setVoiceNoteMessage(t('checklist.voice_note_saved'));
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
      <ReviewConfirmationCard
        targets={targets}
        draft={draft}
        voiceNoteUploaded={voiceNoteUploaded}
        activeSec={activeSec}
        submitError={submitError}
        isPending={isPending}
        isBlockedByTerms={isBlockedByTerms}
        onBackToEdit={() => setMode('edit')}
        onSubmitFinal={handleFinalSubmit}
      />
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

      {targets.map((target) => (
        <TargetItemCard
          key={target.id}
          target={target}
          entry={draft.items[target.id]}
          onUpdate={(value) => updateItem(target.id, value)}
        />
      ))}

      <ManualNotesCard
        manualNotes={draft.manualNotes}
        noteTimestampMs={noteTimestampMs}
        noteCategory={noteCategory}
        noteRuleCode={noteRuleCode}
        noteText={noteText}
        onCaptureTimestamp={() => setNoteTimestampMs(getCurrentAudioTimeMs())}
        onCategoryChange={setNoteCategory}
        onRuleCodeChange={setNoteRuleCode}
        onNoteTextChange={setNoteText}
        onAddNote={handleAddNote}
        onRemoveNote={handleRemoveNote}
      />

      <VoiceAndOverallCard
        isRecordingVoice={isRecordingVoice}
        voiceNoteUploaded={voiceNoteUploaded}
        voiceNoteMessage={voiceNoteMessage}
        voiceNoteError={voiceNoteError}
        overallNote={draft.overallNote}
        isBlockedByTerms={isBlockedByTerms}
        onStartVoice={() => void handleStartVoiceNote()}
        onStopVoice={() => void handleStopAndUploadVoiceNote()}
        onOverallNoteChange={(value) =>
          writeRawDraft(storageKey, { ...draft, overallNote: value })
        }
        onReviewSummary={() => setMode('confirm')}
      />
    </div>
  );
}
