import type { LiveMadMeterEvent, MadLabAssessTarget } from '../types';

export type TempoPresetId = 'hadr' | 'tadwir' | 'tahqiq';

export type TempoPreset = Readonly<{
  id: TempoPresetId;
  harakatMs: number;
}>;

export const TEMPO_PRESETS: readonly TempoPreset[] = [
  { id: 'hadr', harakatMs: 150 },
  { id: 'tadwir', harakatMs: 200 },
  { id: 'tahqiq', harakatMs: 260 },
];

export type GuidedCueBlock = Readonly<{
  targetKey: string;
  label: string;
  ruleCode: string | null;
  wordIndex: number;
  surfaceText: string;
  startMs: number;
  endMs: number;
  minHarakat: number;
  maxHarakat: number;
  overflowEndMs: number;
}>;

export type GuidedPaceSchedule = Readonly<{
  harakatMs: number;
  leadInMs: number;
  totalDurationMs: number;
  cues: readonly GuidedCueBlock[];
}>;

const DEFAULT_LEAD_IN_MS = 1200;
const MIN_GAP_MS = 650;
const OVERFLOW_MARGIN_HARAKAT = 1.5;

function resolveTargetBounds(target: MadLabAssessTarget): Readonly<{
  minHarakat: number;
  maxHarakat: number;
}> {
  const minH = target.expectedMinHarakat ?? 2;
  const maxH = target.expectedMaxHarakat ?? minH;
  return {
    minHarakat: Math.max(1, minH),
    maxHarakat: Math.max(minH, maxH),
  };
}

/**
 * Builds a deterministic guided mad duration cue schedule spaced across a verse
 * using the teacher's chosen tempo (`harakatMs`).
 */
export function buildGuidedPaceSchedule(
  targets: readonly MadLabAssessTarget[],
  harakatMs: number,
): GuidedPaceSchedule {
  const safeHarakatMs = Math.max(100, Math.min(400, harakatMs));
  const sorted = [...targets].sort((a, b) => a.orderIndex - b.orderIndex);
  const cues: GuidedCueBlock[] = [];
  let cursorMs = DEFAULT_LEAD_IN_MS;

  for (let i = 0; i < sorted.length; i += 1) {
    const target = sorted[i];
    if (!target) continue;
    if (i > 0) {
      const prev = sorted[i - 1];
      const wordDelta = Math.max(1, target.wordIndex - (prev?.wordIndex ?? 0));
      const gapMs = Math.max(MIN_GAP_MS, wordDelta * safeHarakatMs * 2.2);
      cursorMs += gapMs;
    }

    const { minHarakat, maxHarakat } = resolveTargetBounds(target);
    const nominalDurationMs = maxHarakat * safeHarakatMs;
    const startMs = cursorMs;
    const endMs = startMs + nominalDurationMs;
    cues.push({
      targetKey: target.targetKey,
      label: target.label,
      ruleCode: target.ruleCode,
      wordIndex: target.wordIndex,
      surfaceText: target.targetSurfaceText,
      startMs,
      endMs,
      minHarakat,
      maxHarakat,
      overflowEndMs: endMs + OVERFLOW_MARGIN_HARAKAT * safeHarakatMs,
    });
    cursorMs = endMs + OVERFLOW_MARGIN_HARAKAT * safeHarakatMs;
  }

  return {
    harakatMs: safeHarakatMs,
    leadInMs: DEFAULT_LEAD_IN_MS,
    totalDurationMs: cursorMs + 600,
    cues,
  };
}

/**
 * Evaluates a single live guided mad duration frame into the unified
 * `LiveMadMeterEvent` shape shared with future streaming engines.
 */
export function evaluateGuidedFrame(
  schedule: GuidedPaceSchedule,
  elapsedMs: number,
  isVoiced: boolean,
  voiceHoldMs: number,
): LiveMadMeterEvent {
  const activeCue = schedule.cues.find(
    (cue) => elapsedMs >= cue.startMs && elapsedMs <= cue.overflowEndMs,
  );

  if (!activeCue) {
    const holdHarakat = isVoiced ? voiceHoldMs / schedule.harakatMs : 0;
    return {
      targetKey: null,
      label: null,
      ruleCode: null,
      elapsedMs,
      elapsedHarakat: holdHarakat,
      expectedMinHarakat: null,
      expectedMaxHarakat: null,
      fillRatio: Math.min(1, holdHarakat / 6),
      isVoiced,
      status: isVoiced ? 'ok' : 'idle',
      zone: 'info',
    };
  }

  const elapsedHarakat = isVoiced ? voiceHoldMs / schedule.harakatMs : 0;
  const minThreshold = activeCue.minHarakat * 0.75;
  const maxThreshold = activeCue.maxHarakat + 0.75;
  const maxBarHarakat = activeCue.maxHarakat + OVERFLOW_MARGIN_HARAKAT;
  const fillRatio = Math.max(0, Math.min(1, elapsedHarakat / maxBarHarakat));

  let status: LiveMadMeterEvent['status'] = 'idle';
  let zone: LiveMadMeterEvent['zone'] = 'info';

  if (isVoiced && elapsedHarakat < minThreshold) {
    status = 'short';
    zone = 'yellow';
  } else if (isVoiced && elapsedHarakat > maxThreshold) {
    status = 'long';
    zone = 'red';
  } else if (isVoiced) {
    status = 'ok';
    zone = 'green';
  }

  return {
    targetKey: activeCue.targetKey,
    label: activeCue.label,
    ruleCode: activeCue.ruleCode,
    elapsedMs,
    elapsedHarakat,
    expectedMinHarakat: activeCue.minHarakat,
    expectedMaxHarakat: activeCue.maxHarakat,
    fillRatio,
    isVoiced,
    status,
    zone,
  };
}
