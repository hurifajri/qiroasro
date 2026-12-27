import type {
  MadLabAnalysisStored,
  MadLabTargetStored,
} from '@/db/phase1-schema';

export type MadLabMode = 'guided_pace' | 'free_ai' | 'streaming_live';

export type LabFocusFilter = 'mad' | 'ghunnah' | 'both';

export type GhunnahLevel = 'akmal' | 'kamilah' | 'naqishah';

export type MadZone = 'yellow' | 'green' | 'red' | 'abstain' | 'info';

export type MadDirection = 'short' | 'ok' | 'long' | null;

/**
 * Unified live meter contract shared by Mode B (guided-pace local AudioWorklet)
 * and future Option C (streaming CTC engine), keeping UI components decoupled.
 */
export type LiveMadMeterEvent = Readonly<{
  targetKey: string | null;
  label: string | null;
  ruleCode: string | null;
  elapsedMs: number;
  elapsedHarakat: number;
  expectedMinHarakat: number | null;
  expectedMaxHarakat: number | null;
  fillRatio: number;
  isVoiced: boolean;
  status: 'idle' | 'short' | 'ok' | 'long';
  zone: 'yellow' | 'green' | 'red' | 'info';
}>;

export type MadTargetAnalysis = MadLabTargetStored;
export type MadLabAnalysisPayload = MadLabAnalysisStored;

export type MadLabAssessTarget = Readonly<{
  targetKey: string;
  category?: 'mad' | 'ghunnah';
  ghunnahLevel?: GhunnahLevel | null;
  label: string;
  ruleCode: string | null;
  wordIndex: number;
  targetSurfaceText: string;
  textAnchorStart: number;
  textAnchorEnd: number;
  expectedMinHarakat: number | null;
  expectedMaxHarakat: number | null;
  orderIndex: number;
}>;

export type MadLabVerseData = Readonly<{
  id: string;
  verseKey: string;
  surahName: string;
  ayahRange: string;
  arabicTextNormalized: string;
  words: readonly string[];
  targets: readonly MadLabAssessTarget[];
  ghunnahTargets: readonly MadLabAssessTarget[];
}>;

export type MadLabFeedbackRecord = Readonly<{
  id: string;
  sessionId: string;
  reviewerId: string;
  targetKey: string;
  ruleCode: string | null;
  aiVerdict: string;
  aiZone: string;
  aiRatio: number | null;
  agreesWithAi: boolean;
  teacherPerceivedHarakat: number | null;
  note: string | null;
  updatedAt: string;
}>;

export type MadLabSessionSummary = Readonly<{
  id: string;
  pilotVerseId: string;
  verseKey: string;
  surahName: string;
  ayahRange: string;
  mode: MadLabMode;
  modelLabel: string | null;
  baselineMethod: string | null;
  baselineMs: number | null;
  audioDurationMs: number | null;
  processingMs: number | null;
  scoredCount: number;
  greenCount: number;
  yellowCount: number;
  redCount: number;
  feedbackCount: number;
  createdAt: string;
}>;

export type MadLabSessionDetail = Readonly<{
  id: string;
  pilotVerseId: string;
  verseKey: string;
  surahName: string;
  ayahRange: string;
  mode: MadLabMode;
  modelLabel: string | null;
  baselineMethod: string | null;
  baselineMs: number | null;
  audioDurationMs: number | null;
  processingMs: number | null;
  analysis: MadLabAnalysisPayload;
  audioUrl: string | null;
  feedback: readonly MadLabFeedbackRecord[];
  createdAt: string;
}>;

export type MadLabWorkspaceData = Readonly<{
  userRole: 'teacher' | 'assessor';
  verses: readonly MadLabVerseData[];
  recentSessions: readonly MadLabSessionSummary[];
}>;
