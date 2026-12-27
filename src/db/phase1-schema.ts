import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  pgView,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { RULE_CODES } from '@/lib/tajwid-rules';

import { user } from './auth-schema';

// =====================================================================
// ENUMS — PHASE 1 ASSESSMENT & PRIVACY FOUNDATION
// =====================================================================

export const tajwidRuleCodeEnum = pgEnum('tajwid_rule_code', [...RULE_CODES]);

export const consentTypeEnum = pgEnum('consent_type', [
  'adult_confirmation',
  'student_tier1_review',
  'student_tier2_ai_research',
  'teacher_pilot_terms',
]);

export const consentActionEnum = pgEnum('consent_action', [
  'granted',
  'revoked',
]);

export const pilotTargetTypeEnum = pgEnum('pilot_target_type', [
  'mad',
  'makhraj_sifat',
]);

export const pilotTargetRoleEnum = pgEnum('pilot_target_role', [
  'assess',
  'reference',
]);

export const submissionStatusEnum = pgEnum('submission_status', [
  'uploading',
  'ready_for_review',
  'failed',
]);

export const reviewerRoleEnum = pgEnum('reviewer_role', [
  'teacher',
  'assessor',
]);

export const reviewStatusEnum = pgEnum('review_status', ['draft', 'submitted']);

export const assessmentStateEnum = pgEnum('assessment_state', [
  'assessed',
  'unsure',
  'not_assessed',
]);

export const assessmentVerdictEnum = pgEnum('assessment_verdict', [
  'ok',
  'short',
  'long',
  'invalid_length',
  'makhraj_error',
  'sifat_error',
  'unsure',
  'not_assessed',
]);

export const truthClassEnum = pgEnum('truth_class', [
  'coarse_violation',
  'clearly_ok',
  'gray',
  'not_scored',
]);

export const sessionCheckCodeEnum = pgEnum('session_check_code', [
  'muttasil_consistency',
  'munfasil_consistency',
  'arid_consistency',
  'layyin_consistency',
  'hierarchy_munfasil_le_muttasil',
  'hierarchy_layyin_le_arid',
]);

export const sessionCheckVerdictEnum = pgEnum('session_check_verdict', [
  'ok',
  'violated',
  'indeterminate',
  'not_applicable',
]);

export const manualNoteCategoryEnum = pgEnum('manual_note_category', [
  'makhraj',
  'sifat',
  'mad',
  'other',
]);

export type ClassProfileSnapshot = Readonly<{
  profileMuttasilHarakat: number | null;
  profileMunfasilHarakat: number | null;
  profileAridHarakat: number | null;
  profileLayyinHarakat: number | null;
}>;

// =====================================================================
// APPEND-ONLY CONSENT LEDGER
// =====================================================================

export const consents = pgTable(
  'consents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    consentType: consentTypeEnum('consent_type').notNull(),
    version: text('version').notNull(),
    action: consentActionEnum('action').notNull(),
    textHash: text('text_hash').notNull(),
    locale: text('locale').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_consents_user_type_created').on(
      table.userId,
      table.consentType,
      table.createdAt,
    ),
    check(
      'chk_consents_version_nonempty',
      sql`length(btrim(${table.version})) > 0`,
    ),
    check(
      'chk_consents_text_hash_hex',
      sql`${table.textHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'chk_consents_locale_nonempty',
      sql`length(btrim(${table.locale})) > 0`,
    ),
  ],
);

// =====================================================================
// CLASSES, MEMBERSHIP & ASSESSORS
// =====================================================================

export const classes = pgTable(
  'classes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    teacherId: text('teacher_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    inviteCode: text('invite_code').notNull().unique(),
    profileMuttasilHarakat: smallint('profile_muttasil_harakat'),
    profileMunfasilHarakat: smallint('profile_munfasil_harakat'),
    profileAridHarakat: smallint('profile_arid_harakat'),
    profileLayyinHarakat: smallint('profile_layyin_harakat'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_classes_teacher').on(table.teacherId),
    check('chk_classes_name_nonempty', sql`length(btrim(${table.name})) > 0`),
    check(
      'chk_classes_invite_nonempty',
      sql`length(btrim(${table.inviteCode})) > 0`,
    ),
    check(
      'chk_classes_muttasil_domain',
      sql`${table.profileMuttasilHarakat} IS NULL OR ${table.profileMuttasilHarakat} IN (4, 5)`,
    ),
    check(
      'chk_classes_munfasil_domain',
      sql`${table.profileMunfasilHarakat} IS NULL OR ${table.profileMunfasilHarakat} IN (4, 5)`,
    ),
    check(
      'chk_classes_arid_domain',
      sql`${table.profileAridHarakat} IS NULL OR ${table.profileAridHarakat} IN (2, 4, 6)`,
    ),
    check(
      'chk_classes_layyin_domain',
      sql`${table.profileLayyinHarakat} IS NULL OR ${table.profileLayyinHarakat} IN (2, 4, 6)`,
    ),
    check(
      'chk_classes_hierarchy_munfasil_le_muttasil',
      sql`${table.profileMunfasilHarakat} IS NULL OR ${table.profileMuttasilHarakat} IS NULL OR ${table.profileMunfasilHarakat} <= ${table.profileMuttasilHarakat}`,
    ),
    check(
      'chk_classes_hierarchy_layyin_le_arid',
      sql`${table.profileLayyinHarakat} IS NULL OR ${table.profileAridHarakat} IS NULL OR ${table.profileLayyinHarakat} <= ${table.profileAridHarakat}`,
    ),
  ],
);

export const classMembers = pgTable(
  'class_members',
  {
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    joinedAt: timestamp('joined_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.classId, table.studentId] }),
    index('idx_class_members_student').on(table.studentId),
  ],
);

export const classAssessors = pgTable(
  'class_assessors',
  {
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    assessorId: text('assessor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.classId, table.assessorId] }),
    index('idx_class_assessors_assessor').on(table.assessorId),
  ],
);

// =====================================================================
// TEACHER-VERIFIED PILOT VERSES & TARGETS
// =====================================================================

export const pilotVerses = pgTable(
  'pilot_verses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    verseKey: text('verse_key').notNull().unique(),
    surahName: text('surah_name').notNull(),
    ayahRange: text('ayah_range').notNull(),
    sourceAttribution: text('source_attribution').notNull(),
    arabicText: text('arabic_text').notNull(),
    arabicTextNormalized: text('arabic_text_normalized').notNull(),
    normalizationVersion: text('normalization_version').notNull(),
    normalizedSha256: text('normalized_sha256').notNull(),
    wordsJson: jsonb('words_json').$type<readonly string[]>().notNull(),
    frozenAt: timestamp('frozen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      'chk_pilot_verses_sha256_hex',
      sql`${table.normalizedSha256} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'chk_pilot_verses_words_array',
      sql`jsonb_typeof(${table.wordsJson}) = 'array'`,
    ),
    check(
      'chk_pilot_verses_norm_ver_nonempty',
      sql`length(btrim(${table.normalizationVersion})) > 0`,
    ),
  ],
);

export const pilotVerseTargets = pgTable(
  'pilot_verse_targets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pilotVerseId: uuid('pilot_verse_id')
      .notNull()
      .references(() => pilotVerses.id, { onDelete: 'cascade' }),
    targetKey: text('target_key').notNull(),
    type: pilotTargetTypeEnum('type').notNull(),
    role: pilotTargetRoleEnum('role').notNull(),
    ruleCode: tajwidRuleCodeEnum('rule_code'),
    label: text('label').notNull(),
    expectedMinHarakat: smallint('expected_min_harakat'),
    expectedMaxHarakat: smallint('expected_max_harakat'),
    wordIndex: integer('word_index').notNull(),
    targetSurfaceText: text('target_surface_text').notNull(),
    textAnchorStart: integer('text_anchor_start').notNull(),
    textAnchorEnd: integer('text_anchor_end').notNull(),
    orderIndex: integer('order_index').notNull(),
  },
  (table) => [
    unique('uq_pilot_verse_targets_key').on(
      table.pilotVerseId,
      table.targetKey,
    ),
    index('idx_pilot_verse_targets_verse_role').on(
      table.pilotVerseId,
      table.role,
      table.orderIndex,
    ),
    check(
      'chk_pvt_assess_requires_rule_code',
      sql`${table.role} <> 'assess' OR ${table.ruleCode} IS NOT NULL`,
    ),
    check('chk_pvt_word_index_nonneg', sql`${table.wordIndex} >= 0`),
    check('chk_pvt_order_index_nonneg', sql`${table.orderIndex} >= 0`),
    check(
      'chk_pvt_anchor_bounds',
      sql`${table.textAnchorStart} >= 0 AND ${table.textAnchorEnd} > ${table.textAnchorStart}`,
    ),
    check(
      'chk_pvt_expected_harakat_range',
      sql`(${table.expectedMinHarakat} IS NULL OR ${table.expectedMinHarakat} BETWEEN 1 AND 7) AND (${table.expectedMaxHarakat} IS NULL OR ${table.expectedMaxHarakat} BETWEEN 1 AND 7) AND (${table.expectedMinHarakat} IS NULL OR ${table.expectedMaxHarakat} IS NULL OR ${table.expectedMinHarakat} <= ${table.expectedMaxHarakat})`,
    ),
  ],
);

// =====================================================================
// ASSIGNMENTS & SUBMISSIONS
// =====================================================================

export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    pilotVerseId: uuid('pilot_verse_id')
      .notNull()
      .references(() => pilotVerses.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_assignments_class').on(table.classId, table.createdAt),
    index('idx_assignments_pilot_verse').on(table.pilotVerseId),
    check(
      'chk_assignments_title_nonempty',
      sql`length(btrim(${table.title})) > 0`,
    ),
  ],
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    audioKey: text('audio_key').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes'),
    durationMs: integer('duration_ms'),
    consentVersion: text('consent_version').notNull(),
    /** Audit snapshot only — NEVER use for Tier 2 export authorization. */
    tier2OptedInSnapshot: boolean('tier2_opted_in_snapshot')
      .default(false)
      .notNull(),
    status: submissionStatusEnum('status').default('uploading').notNull(),
    uploadConfirmedAt: timestamp('upload_confirmed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_submissions_assignment_status').on(
      table.assignmentId,
      table.status,
      table.createdAt,
    ),
    index('idx_submissions_student').on(table.studentId, table.createdAt),
    index('idx_submissions_status_created').on(table.status, table.createdAt),
    check(
      'chk_submissions_size_nonneg',
      sql`${table.sizeBytes} IS NULL OR ${table.sizeBytes} >= 0`,
    ),
    check(
      'chk_submissions_duration_nonneg',
      sql`${table.durationMs} IS NULL OR ${table.durationMs} >= 0`,
    ),
    check(
      'chk_submissions_consent_ver_nonempty',
      sql`length(btrim(${table.consentVersion})) > 0`,
    ),
  ],
);

// =====================================================================
// HUMAN REVIEWS, ITEM ASSESSMENTS, SESSION CHECKS & NOTES
// =====================================================================

export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    reviewerId: text('reviewer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    reviewerRole: reviewerRoleEnum('reviewer_role').notNull(),
    status: reviewStatusEnum('status').default('draft').notNull(),
    voiceNoteKey: text('voice_note_key').unique(),
    overallNote: text('overall_note'),
    reviewDurationSec: integer('review_duration_sec').default(0).notNull(),
    durationCapped: boolean('duration_capped').default(false).notNull(),
    profileSnapshotJson: jsonb(
      'profile_snapshot_json',
    ).$type<ClassProfileSnapshot>(),
    derivationVersion: text('derivation_version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
  },
  (table) => [
    unique('uq_reviews_submission_reviewer').on(
      table.submissionId,
      table.reviewerId,
    ),
    index('idx_reviews_reviewer_status').on(table.reviewerId, table.status),
    index('idx_reviews_status_created').on(table.status, table.createdAt),
    check('chk_reviews_duration_nonneg', sql`${table.reviewDurationSec} >= 0`),
    check(
      'chk_reviews_derivation_ver_nonempty',
      sql`length(btrim(${table.derivationVersion})) > 0`,
    ),
  ],
);

export const reviewItemAssessments = pgTable(
  'review_item_assessments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    targetItemId: uuid('target_item_id')
      .notNull()
      .references(() => pilotVerseTargets.id, { onDelete: 'restrict' }),
    targetType: pilotTargetTypeEnum('target_type').notNull(),
    perceivedHarakat: smallint('perceived_harakat'),
    state: assessmentStateEnum('state').notNull(),
    verdict: assessmentVerdictEnum('verdict').notNull(),
    truthClass: truthClassEnum('truth_class').notNull(),
    differsFromProfile: boolean('differs_from_profile'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('uq_ria_review_target').on(table.reviewId, table.targetItemId),
    index('idx_ria_target_item').on(table.targetItemId),
    check(
      'chk_ria_harakat_by_type_and_state',
      sql`(${table.targetType} = 'mad' AND ${table.state} = 'assessed' AND ${table.perceivedHarakat} IS NOT NULL AND ${table.perceivedHarakat} BETWEEN 1 AND 7) OR ((${table.targetType} <> 'mad' OR ${table.state} <> 'assessed') AND ${table.perceivedHarakat} IS NULL)`,
    ),
  ],
);

export const reviewSessionChecks = pgTable(
  'review_session_checks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    checkCode: sessionCheckCodeEnum('check_code').notNull(),
    derivedVerdict: sessionCheckVerdictEnum('derived_verdict').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('uq_rsc_review_check_code').on(table.reviewId, table.checkCode),
  ],
);

export const reviewManualNotes = pgTable(
  'review_manual_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    timestampMs: integer('timestamp_ms').notNull(),
    category: manualNoteCategoryEnum('category').notNull(),
    ruleCode: tajwidRuleCodeEnum('rule_code'),
    noteText: text('note_text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_rmn_review_ts').on(table.reviewId, table.timestampMs),
    check('chk_rmn_timestamp_nonneg', sql`${table.timestampMs} >= 0`),
    check('chk_rmn_note_nonempty', sql`length(btrim(${table.noteText})) > 0`),
  ],
);

export const adminReviewCorrectionLogs = pgTable(
  'admin_review_correction_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    operator: text('operator').notNull(),
    reason: text('reason').notNull(),
    beforeJson: jsonb('before_json').$type<Record<string, unknown>>().notNull(),
    afterJson: jsonb('after_json').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_arcl_review').on(table.reviewId, table.createdAt),
    check(
      'chk_arcl_operator_nonempty',
      sql`length(btrim(${table.operator})) > 0`,
    ),
    check('chk_arcl_reason_nonempty', sql`length(btrim(${table.reason})) > 0`),
  ],
);

// =====================================================================
// STORAGE DELETION OUTBOX & AUDITED TIER-2 RESEARCH EXPORTS
// =====================================================================

export const storageDeletionOutbox = pgTable(
  'storage_deletion_outbox',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    objectKey: text('object_key').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    attempts: integer('attempts').default(0).notNull(),
    lastError: text('last_error'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_sdo_pending').on(table.deletedAt, table.createdAt),
    check('chk_sdo_key_nonempty', sql`length(btrim(${table.objectKey})) > 0`),
    check('chk_sdo_reason_nonempty', sql`length(btrim(${table.reason})) > 0`),
    check('chk_sdo_attempts_nonneg', sql`${table.attempts} >= 0`),
  ],
);

export const researchExportLogs = pgTable(
  'research_export_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    exportedBy: text('exported_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    exportedAt: timestamp('exported_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    purpose: text('purpose').notNull(),
    itemCount: integer('item_count').notNull(),
  },
  (table) => [
    index('idx_rel_exported_at').on(table.exportedAt),
    check('chk_rel_purpose_nonempty', sql`length(btrim(${table.purpose})) > 0`),
    check('chk_rel_item_count_nonneg', sql`${table.itemCount} >= 0`),
  ],
);

export const researchExportItems = pgTable(
  'research_export_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    exportId: uuid('export_id')
      .notNull()
      .references(() => researchExportLogs.id, { onDelete: 'cascade' }),
    submissionId: uuid('submission_id').references(() => submissions.id, {
      onDelete: 'set null',
    }),
    exportFileRef: uuid('export_file_ref').defaultRandom().notNull().unique(),
    exportedAt: timestamp('exported_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    offlineCopyDeletedAt: timestamp('offline_copy_deleted_at', {
      withTimezone: true,
    }),
  },
  (table) => [
    index('idx_rei_export_id').on(table.exportId),
    index('idx_rei_submission_id').on(table.submissionId),
    index('idx_rei_offline_pending').on(table.offlineCopyDeletedAt),
  ],
);

// View SQL is managed in custom migration drizzle/0002_phase1_views_and_freeze_triggers.sql.
export const pendingOfflineDeletions = pgView('pending_offline_deletions', {
  id: uuid('id').notNull(),
  exportId: uuid('export_id').notNull(),
  submissionId: uuid('submission_id'),
  exportFileRef: uuid('export_file_ref').notNull(),
  exportedAt: timestamp('exported_at', { withTimezone: true }).notNull(),
  offlineCopyDeletedAt: timestamp('offline_copy_deleted_at', {
    withTimezone: true,
  }),
}).existing();

// =====================================================================
// CLOSED-BETA MAD LAB (AI ANALYSIS & TEACHER FEEDBACK)
// =====================================================================

export type MadLabTargetStored = Readonly<{
  target_key: string;
  category?: 'mad' | 'ghunnah';
  ghunnah_level?: 'akmal' | 'kamilah' | 'naqishah' | null;
  label: string;
  rule_code: string | null;
  word_index: number;
  target_surface_text: string;
  text_anchor_start: number;
  text_anchor_end: number;
  expected_min_harakat: number | null;
  expected_max_harakat: number | null;
  near_waqaf: boolean;
  order_index: number;
  start_ms: number | null;
  end_ms: number | null;
  duration_ms: number | null;
  baseline_ms: number | null;
  ratio: number | null;
  estimated_harakat?: number | null;
  verdict: string;
  abstention_reason: string | null;
  zone: 'yellow' | 'green' | 'red' | 'abstain' | 'info';
  direction: 'short' | 'ok' | 'long' | null;
  scored: boolean;
}>;

export type MadLabAnalysisStored = Readonly<{
  schema_version: string;
  calibration_version?: string;
  ghunnah_calibration_version?: string;
  analysis_scope?: 'mad' | 'ghunnah' | 'both';
  harakat_slope?: number;
  verse_id: string;
  model_label: string;
  method: string;
  baseline_method: string;
  status: string;
  audio_duration_ms: number;
  baseline_ms: number | null;
  reference_count: number;
  processing_ms: number;
  thresholds: Readonly<
    Record<
      string,
      Readonly<{ low_ratio: number | null; high_ratio: number | null }>
    >
  >;
  ghunnah_thresholds?: Readonly<
    Record<
      string,
      Readonly<{ low_ratio: number | null; high_ratio: number | null }>
    >
  >;
  targets: readonly MadLabTargetStored[];
}>;

export const madLabSessions = pgTable(
  'mad_lab_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    pilotVerseId: uuid('pilot_verse_id')
      .notNull()
      .references(() => pilotVerses.id, { onDelete: 'restrict' }),
    mode: text('mode').notNull(),
    audioKey: text('audio_key').unique(),
    mimeType: text('mime_type'),
    sizeBytes: integer('size_bytes'),
    audioDurationMs: integer('audio_duration_ms'),
    modelLabel: text('model_label'),
    baselineMethod: text('baseline_method'),
    baselineMs: integer('baseline_ms'),
    processingMs: integer('processing_ms'),
    analysisJson: jsonb('analysis_json')
      .$type<MadLabAnalysisStored>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_mls_user_created').on(table.userId, table.createdAt),
    index('idx_mls_verse_created').on(table.pilotVerseId, table.createdAt),
    check(
      'chk_mls_mode_domain',
      sql`${table.mode} IN ('guided_pace', 'free_ai', 'streaming_live')`,
    ),
    check(
      'chk_mls_size_nonneg',
      sql`${table.sizeBytes} IS NULL OR ${table.sizeBytes} >= 0`,
    ),
    check(
      'chk_mls_duration_nonneg',
      sql`${table.audioDurationMs} IS NULL OR ${table.audioDurationMs} >= 0`,
    ),
  ],
);

export const madLabFeedback = pgTable(
  'mad_lab_feedback',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => madLabSessions.id, { onDelete: 'cascade' }),
    reviewerId: text('reviewer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    targetKey: text('target_key').notNull(),
    ruleCode: tajwidRuleCodeEnum('rule_code'),
    aiVerdict: text('ai_verdict').notNull(),
    aiZone: text('ai_zone').notNull(),
    aiRatio: doublePrecision('ai_ratio'),
    agreesWithAi: boolean('agrees_with_ai').notNull(),
    teacherPerceivedHarakat: smallint('teacher_perceived_harakat'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    unique('uq_mlf_session_reviewer_target').on(
      table.sessionId,
      table.reviewerId,
      table.targetKey,
    ),
    index('idx_mlf_session').on(table.sessionId),
    check(
      'chk_mlf_target_key_nonempty',
      sql`length(btrim(${table.targetKey})) > 0`,
    ),
    check(
      'chk_mlf_harakat_range',
      sql`${table.teacherPerceivedHarakat} IS NULL OR ${table.teacherPerceivedHarakat} BETWEEN 1 AND 7`,
    ),
  ],
);

// =====================================================================
// RELATIONS
// =====================================================================

export const consentsRelations = relations(consents, ({ one }) => ({
  user: one(user, { fields: [consents.userId], references: [user.id] }),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  teacher: one(user, { fields: [classes.teacherId], references: [user.id] }),
  members: many(classMembers),
  assessors: many(classAssessors),
  assignments: many(assignments),
}));

export const classMembersRelations = relations(classMembers, ({ one }) => ({
  class: one(classes, {
    fields: [classMembers.classId],
    references: [classes.id],
  }),
  student: one(user, {
    fields: [classMembers.studentId],
    references: [user.id],
  }),
}));

export const classAssessorsRelations = relations(classAssessors, ({ one }) => ({
  class: one(classes, {
    fields: [classAssessors.classId],
    references: [classes.id],
  }),
  assessor: one(user, {
    fields: [classAssessors.assessorId],
    references: [user.id],
  }),
}));

export const pilotVersesRelations = relations(pilotVerses, ({ many }) => ({
  targets: many(pilotVerseTargets),
  assignments: many(assignments),
}));

export const pilotVerseTargetsRelations = relations(
  pilotVerseTargets,
  ({ one, many }) => ({
    verse: one(pilotVerses, {
      fields: [pilotVerseTargets.pilotVerseId],
      references: [pilotVerses.id],
    }),
    assessments: many(reviewItemAssessments),
  }),
);

export const assignmentsRelations = relations(assignments, ({ one, many }) => ({
  class: one(classes, {
    fields: [assignments.classId],
    references: [classes.id],
  }),
  pilotVerse: one(pilotVerses, {
    fields: [assignments.pilotVerseId],
    references: [pilotVerses.id],
  }),
  submissions: many(submissions),
}));

export const submissionsRelations = relations(submissions, ({ one, many }) => ({
  assignment: one(assignments, {
    fields: [submissions.assignmentId],
    references: [assignments.id],
  }),
  student: one(user, {
    fields: [submissions.studentId],
    references: [user.id],
  }),
  reviews: many(reviews),
  exportItems: many(researchExportItems),
}));

export const reviewsRelations = relations(reviews, ({ one, many }) => ({
  submission: one(submissions, {
    fields: [reviews.submissionId],
    references: [submissions.id],
  }),
  reviewer: one(user, { fields: [reviews.reviewerId], references: [user.id] }),
  assessments: many(reviewItemAssessments),
  sessionChecks: many(reviewSessionChecks),
  manualNotes: many(reviewManualNotes),
  correctionLogs: many(adminReviewCorrectionLogs),
}));

export const reviewItemAssessmentsRelations = relations(
  reviewItemAssessments,
  ({ one }) => ({
    review: one(reviews, {
      fields: [reviewItemAssessments.reviewId],
      references: [reviews.id],
    }),
    targetItem: one(pilotVerseTargets, {
      fields: [reviewItemAssessments.targetItemId],
      references: [pilotVerseTargets.id],
    }),
  }),
);

export const reviewSessionChecksRelations = relations(
  reviewSessionChecks,
  ({ one }) => ({
    review: one(reviews, {
      fields: [reviewSessionChecks.reviewId],
      references: [reviews.id],
    }),
  }),
);

export const reviewManualNotesRelations = relations(
  reviewManualNotes,
  ({ one }) => ({
    review: one(reviews, {
      fields: [reviewManualNotes.reviewId],
      references: [reviews.id],
    }),
  }),
);

export const adminReviewCorrectionLogsRelations = relations(
  adminReviewCorrectionLogs,
  ({ one }) => ({
    review: one(reviews, {
      fields: [adminReviewCorrectionLogs.reviewId],
      references: [reviews.id],
    }),
  }),
);

export const researchExportLogsRelations = relations(
  researchExportLogs,
  ({ one, many }) => ({
    exporter: one(user, {
      fields: [researchExportLogs.exportedBy],
      references: [user.id],
    }),
    items: many(researchExportItems),
  }),
);

export const researchExportItemsRelations = relations(
  researchExportItems,
  ({ one }) => ({
    exportLog: one(researchExportLogs, {
      fields: [researchExportItems.exportId],
      references: [researchExportLogs.id],
    }),
    submission: one(submissions, {
      fields: [researchExportItems.submissionId],
      references: [submissions.id],
    }),
  }),
);

export const madLabSessionsRelations = relations(
  madLabSessions,
  ({ one, many }) => ({
    user: one(user, {
      fields: [madLabSessions.userId],
      references: [user.id],
    }),
    pilotVerse: one(pilotVerses, {
      fields: [madLabSessions.pilotVerseId],
      references: [pilotVerses.id],
    }),
    feedbackItems: many(madLabFeedback),
  }),
);

export const madLabFeedbackRelations = relations(madLabFeedback, ({ one }) => ({
  session: one(madLabSessions, {
    fields: [madLabFeedback.sessionId],
    references: [madLabSessions.id],
  }),
  reviewer: one(user, {
    fields: [madLabFeedback.reviewerId],
    references: [user.id],
  }),
}));
