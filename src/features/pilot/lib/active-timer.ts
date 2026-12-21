export const ACTIVE_IDLE_CUTOFF_MS = 60_000;
export const MAX_REVIEW_DURATION_SEC = 1800;

export type ActiveTimerState = Readonly<{
  activeMs: number;
  lastTickMs: number;
  lastInteractionMs: number;
  isPageVisible: boolean;
  isPlayingAudio: boolean;
  isRecordingVoiceNote: boolean;
}>;

export function createActiveTimerState(nowMs: number): ActiveTimerState {
  return {
    activeMs: 0,
    lastTickMs: nowMs,
    lastInteractionMs: nowMs,
    isPageVisible: true,
    isPlayingAudio: false,
    isRecordingVoiceNote: false,
  };
}

/**
 * Counts time as active when either:
 * - Page is visible AND last user interaction is within `idleCutoffMs` (60s), OR
 * - Audio playback (`wavesurfer.js` playing) or voice-note recording is active.
 */
export function isTimerCounting(
  state: ActiveTimerState,
  nowMs: number,
  idleCutoffMs: number = ACTIVE_IDLE_CUTOFF_MS,
): boolean {
  if (state.isPlayingAudio || state.isRecordingVoiceNote) {
    return true;
  }
  if (!state.isPageVisible) {
    return false;
  }
  return nowMs - state.lastInteractionMs < idleCutoffMs;
}

export function advanceActiveTimer(
  state: ActiveTimerState,
  nowMs: number,
  idleCutoffMs: number = ACTIVE_IDLE_CUTOFF_MS,
): ActiveTimerState {
  const deltaMs = Math.max(0, nowMs - state.lastTickMs);
  if (deltaMs === 0) {
    return state;
  }

  let creditedMs = 0;
  if (state.isPlayingAudio || state.isRecordingVoiceNote) {
    creditedMs = deltaMs;
  } else if (state.isPageVisible) {
    const idleDeadlineMs = state.lastInteractionMs + idleCutoffMs;
    const activeEndMs = Math.min(nowMs, idleDeadlineMs);
    if (activeEndMs > state.lastTickMs) {
      creditedMs = activeEndMs - state.lastTickMs;
    }
  }

  const maxMs = MAX_REVIEW_DURATION_SEC * 1000;
  return {
    ...state,
    activeMs: Math.min(maxMs, state.activeMs + creditedMs),
    lastTickMs: nowMs,
  };
}

export function recordTimerInteraction(
  state: ActiveTimerState,
  nowMs: number,
  idleCutoffMs: number = ACTIVE_IDLE_CUTOFF_MS,
): ActiveTimerState {
  const ticked = advanceActiveTimer(state, nowMs, idleCutoffMs);
  return {
    ...ticked,
    lastInteractionMs: nowMs,
  };
}

export function updateTimerFlags(
  state: ActiveTimerState,
  nowMs: number,
  patch: Partial<
    Pick<
      ActiveTimerState,
      'isPageVisible' | 'isPlayingAudio' | 'isRecordingVoiceNote'
    >
  >,
  idleCutoffMs: number = ACTIVE_IDLE_CUTOFF_MS,
): ActiveTimerState {
  const ticked = advanceActiveTimer(state, nowMs, idleCutoffMs);
  return {
    ...ticked,
    ...patch,
    lastInteractionMs:
      patch.isPageVisible === true ? nowMs : ticked.lastInteractionMs,
  };
}

export function getActiveDurationSeconds(
  state: ActiveTimerState,
  nowMs?: number,
): number {
  const finalState =
    nowMs === undefined ? state : advanceActiveTimer(state, nowMs);
  return Math.min(
    MAX_REVIEW_DURATION_SEC,
    Math.floor(finalState.activeMs / 1000),
  );
}

/** Server-side cap applied authoritatively on review submission. */
export function capReviewDurationSec(rawSec: number): Readonly<{
  reviewDurationSec: number;
  durationCapped: boolean;
}> {
  const safe = Number.isFinite(rawSec) ? Math.max(0, Math.floor(rawSec)) : 0;
  if (safe > MAX_REVIEW_DURATION_SEC) {
    return {
      reviewDurationSec: MAX_REVIEW_DURATION_SEC,
      durationCapped: true,
    };
  }
  return {
    reviewDurationSec: safe,
    durationCapped: false,
  };
}
