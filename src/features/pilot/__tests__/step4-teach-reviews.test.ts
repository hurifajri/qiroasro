import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';

import { eq } from 'drizzle-orm';

import { user, type UserRole } from '@/db/auth-schema';
import {
  adminReviewCorrectionLogs,
  classAssessors,
  pilotVerses,
  pilotVerseTargets,
  reviewItemAssessments,
  reviews,
  reviewSessionChecks,
  storageDeletionOutbox,
} from '@/db/phase1-schema';
import {
  NORMALIZATION_VERSION,
  normalizeArabicText,
  normalizedSha256,
} from '@/lib/arabic-normalize';
import { ConsentDraftInProductionError } from '@/lib/consent-registry';
import type { DbTransaction } from '@/lib/db';
import { type PilotTargetsFile, seedPilotTargets } from '@/lib/pilot-targets';
import {
  createTestDbConnection,
  expectDbConstraintError,
  type TestDatabaseHandle,
  withTestTransaction,
} from '@/test/db-test-harness';

import { applyAdminReviewCorrection } from '../services/admin-correction';
import {
  createClass,
  joinClassByInviteCode,
  updateClassReadingProfile,
} from '../services/classes';
import { recordConsent } from '../services/consents';
import {
  AuthorizationError,
  ConsentRequiredError,
  ValidationError,
} from '../services/errors';
import { computePilotMetrics } from '../services/pilot-metrics';
import {
  confirmVoiceNoteUpload,
  createAssignment,
  createVoiceNoteDraftUpload,
  getReviewWorkspaceData,
  getTeachDashboardData,
  resolveAuthorizedVoiceNoteKey,
  submitReview,
} from '../services/reviews';
import { getStudentPortalData } from '../services/student-portal';
import { confirmUpload, createSubmission } from '../services/submissions';

let handle: TestDatabaseHandle;

before(() => {
  handle = createTestDbConnection();
});

after(async () => {
  await handle.close();
});

async function seedUser(tx: DbTransaction, role: UserRole, label: string) {
  const id = `s4-${label}-${randomUUID()}`;
  await tx.insert(user).values({
    id,
    name: `User ${label}`,
    email: `${id}@example.test`,
    emailVerified: true,
    role,
  });
  return id;
}

function makeSyntheticFixture(
  verseKey: string,
  extraMadAssessCount = 0,
): PilotTargetsFile {
  const wordCount = 10 + extraMadAssessCount;
  const baseWords = [
    '\u0628\u0627\u062a',
    '\u062a\u0627\u0628',
    '\u062c\u0627\u0645',
    '\u062f\u0627\u0631',
    '\u0633\u0627\u0644',
    '\u0641\u0627\u0646',
    '\u0643\u0627\u0644',
    '\u0645\u0627\u0631',
    '\u0646\u0627\u0631',
    '\u0647\u0627\u062f',
  ];
  const words = Array.from(
    { length: wordCount },
    (_, i) => baseWords[i % baseWords.length] ?? '\u0628\u0627\u062a',
  );
  const raw = words.join(' ');
  const norm = normalizeArabicText(raw);
  const spanOf = (idx: number) => {
    const start = words.slice(0, idx).reduce((acc, w) => acc + w.length + 1, 0);
    return { start, end: start + words[idx].length, text: words[idx] };
  };

  const extraTargets = Array.from({ length: extraMadAssessCount }, (_, i) => {
    const idx = 10 + i;
    const span = spanOf(idx);
    return {
      target_key: `extra_mad_${i + 1}`,
      type: 'mad' as const,
      role: 'assess' as const,
      rule_code: 'mad_thabii' as const,
      label: `Extra Mad ${i + 1}`,
      expected_min_harakat: 2,
      expected_max_harakat: 2,
      word_index: idx,
      target_surface_text: span.text,
      text_anchor_start: span.start,
      text_anchor_end: span.end,
      order_index: 20 + i,
    };
  });

  return {
    version: '1',
    normalization_version: NORMALIZATION_VERSION,
    verses: [
      {
        verse_id: verseKey,
        surah_name: 'Synthetic Fixture',
        ayah_range: '0-0',
        source_attribution: 'Synthetic Step 4 test fixture (non-Quranic)',
        arabic_text: raw,
        arabic_text_normalized: norm,
        normalization_version: NORMALIZATION_VERSION,
        normalized_sha256: normalizedSha256(norm),
        words,
        targets: [
          ...Array.from({ length: 5 }, (_, idx) => {
            const span = spanOf(idx);
            return {
              target_key: `ref_${idx + 1}`,
              type: 'mad' as const,
              role: 'reference' as const,
              rule_code: null,
              label: `Ref ${idx + 1}`,
              expected_min_harakat: 2,
              expected_max_harakat: 2,
              word_index: idx,
              target_surface_text: span.text,
              text_anchor_start: span.start,
              text_anchor_end: span.end,
              order_index: idx,
            };
          }),
          {
            target_key: 'assess_muttasil',
            type: 'mad' as const,
            role: 'assess' as const,
            rule_code: 'mad_wajib_muttasil',
            label: 'Muttasil 1',
            expected_min_harakat: 4,
            expected_max_harakat: 5,
            word_index: 5,
            target_surface_text: spanOf(5).text,
            text_anchor_start: spanOf(5).start,
            text_anchor_end: spanOf(5).end,
            order_index: 10,
          },
          {
            target_key: 'assess_munfasil',
            type: 'mad' as const,
            role: 'assess' as const,
            rule_code: 'mad_jaiz_munfasil',
            label: 'Munfasil 1',
            expected_min_harakat: 4,
            expected_max_harakat: 5,
            word_index: 6,
            target_surface_text: spanOf(6).text,
            text_anchor_start: spanOf(6).start,
            text_anchor_end: spanOf(6).end,
            order_index: 11,
          },
          {
            target_key: 'assess_ms',
            type: 'makhraj_sifat' as const,
            role: 'assess' as const,
            rule_code: 'makhraj_jauf',
            label: 'Makhraj 1',
            expected_min_harakat: null,
            expected_max_harakat: null,
            word_index: 7,
            target_surface_text: spanOf(7).text,
            text_anchor_start: spanOf(7).start,
            text_anchor_end: spanOf(7).end,
            order_index: 12,
          },
          ...extraTargets,
        ],
      },
    ],
  };
}

async function setupPilotSubmission(
  tx: DbTransaction,
  options?: Readonly<{ extraMadAssessCount?: number }>,
) {
  const teacherId = await seedUser(tx, 'teacher', 't1');
  const assessorId = await seedUser(tx, 'assessor', 'a1');
  const studentId = await seedUser(tx, 'student', 's1');

  await recordConsent(tx, {
    userId: teacherId,
    consentType: 'teacher_pilot_terms',
    action: 'granted',
    locale: 'en',
  });
  await recordConsent(tx, {
    userId: assessorId,
    consentType: 'teacher_pilot_terms',
    action: 'granted',
    locale: 'en',
  });
  await recordConsent(tx, {
    userId: studentId,
    consentType: 'adult_confirmation',
    action: 'granted',
    locale: 'en',
  });
  await recordConsent(tx, {
    userId: studentId,
    consentType: 'student_tier1_review',
    action: 'granted',
    locale: 'en',
  });

  const cls = await createClass(tx, {
    actorUserId: teacherId,
    name: 'Pilot Step 4 Class',
  });
  await updateClassReadingProfile(tx, {
    actorUserId: teacherId,
    classId: cls.id,
    profile: {
      profileMuttasilHarakat: 5,
      profileMunfasilHarakat: 4,
      profileAridHarakat: 4,
      profileLayyinHarakat: 2,
    },
  });
  await tx.insert(classAssessors).values({
    classId: cls.id,
    assessorId,
  });
  await joinClassByInviteCode(tx, {
    actorUserId: studentId,
    inviteCode: cls.inviteCode,
  });

  const verseKey = `s4_verse_${randomUUID().slice(0, 8)}`;
  await seedPilotTargets(
    tx,
    makeSyntheticFixture(verseKey, options?.extraMadAssessCount ?? 0),
  );
  const [verse] = await tx
    .select()
    .from(pilotVerses)
    .where(eq(pilotVerses.verseKey, verseKey));

  const assignment = await createAssignment(tx, {
    actorUserId: teacherId,
    classId: cls.id,
    pilotVerseId: verse.id,
    title: 'Step 4 Assignment',
  });

  const createdSub = await createSubmission(tx, {
    actorUserId: studentId,
    assignmentId: assignment.id,
    mimeType: 'audio/mp4',
    presignPut: () => Promise.resolve('https://example.test/put'),
  });
  await confirmUpload(tx, {
    actorUserId: studentId,
    submissionId: createdSub.submission.id,
    headObject: () =>
      Promise.resolve({
        exists: true,
        contentLength: 1024,
        contentType: 'audio/mp4',
        etag: '"etag-1"',
      }),
    deleteObject: () => Promise.resolve(undefined),
  });

  const targets = await tx
    .select()
    .from(pilotVerseTargets)
    .where(eq(pilotVerseTargets.pilotVerseId, verse.id));

  return {
    teacherId,
    assessorId,
    studentId,
    cls,
    verse,
    assignment,
    submissionId: createdSub.submission.id,
    refTarget: targets.find((t) => t.role === 'reference'),
    assessMuttasil: targets.find((t) => t.targetKey === 'assess_muttasil'),
    assessMunfasil: targets.find((t) => t.targetKey === 'assess_munfasil'),
    assessMs: targets.find((t) => t.targetKey === 'assess_ms'),
    extraMadTargets: targets.filter((t) =>
      t.targetKey.startsWith('extra_mad_'),
    ),
  };
}

void test('createAssignment freezes pilot_verses and blocks subsequent mutation', async () => {
  await withTestTransaction(handle.db, async (tx) => {
    const ctx = await setupPilotSubmission(tx);
    assert.ok(ctx.verse.frozenAt === null);

    const [reloaded] = await tx
      .select()
      .from(pilotVerses)
      .where(eq(pilotVerses.id, ctx.verse.id));
    assert.ok(reloaded.frozenAt instanceof Date);

    await expectDbConstraintError(tx, async (sp) => {
      await sp
        .update(pilotVerses)
        .set({ surahName: 'Tampered' })
        .where(eq(pilotVerses.id, ctx.verse.id));
    });
  });
});

void test('getReviewWorkspaceData enforces anti-anchoring, zero reference leakage, and sampling guard', async () => {
  await withTestTransaction(handle.db, async (tx) => {
    const ctx = await setupPilotSubmission(tx);
    const workspace = await getReviewWorkspaceData(tx, {
      actorUserId: ctx.teacherId,
      submissionId: ctx.submissionId,
    });

    assert.equal(workspace.targets.length, 3);
    for (const target of workspace.targets) {
      assert.equal('expectedMinHarakat' in target, false);
      assert.equal('expectedMaxHarakat' in target, false);
      assert.equal('role' in target, false);
      assert.notEqual(target.id, ctx.refTarget?.id);
    }
    assert.equal('profileMuttasilHarakat' in workspace.submission, false);
    assert.equal(workspace.peerSubmittedReview, null);

    await assert.rejects(
      getReviewWorkspaceData(tx, {
        actorUserId: ctx.assessorId,
        submissionId: ctx.submissionId,
        samplePercent: 0,
      }),
      AuthorizationError,
    );

    const dashboardAssessor = await getTeachDashboardData(tx, ctx.assessorId, {
      samplePercent: 100,
    });
    assert.equal(dashboardAssessor.classes[0]?.inviteCode, null);
    assert.equal(dashboardAssessor.pilotVerses.length, 0);
  });
});

void test('submitReview enforces terms, reference rejection, not_assessed fill, 1800s cap, blind peer visibility, and student invisibility', async () => {
  await withTestTransaction(handle.db, async (tx) => {
    const ctx = await setupPilotSubmission(tx);
    assert.ok(
      ctx.refTarget && ctx.assessMuttasil && ctx.assessMunfasil && ctx.assessMs,
    );

    // Reject draft consent in production mode
    await assert.rejects(
      submitReview(
        tx,
        ctx.teacherId,
        {
          submissionId: ctx.submissionId,
          items: [],
          manualNotes: [],
          reviewDurationSec: 40,
        },
        { nodeEnv: 'production' },
      ),
      ConsentDraftInProductionError,
    );

    // Reject unconsented reviewer
    const unconsentedTeacher = await seedUser(tx, 'teacher', 'unconsented');
    const c2 = await createClass(tx, {
      actorUserId: unconsentedTeacher,
      name: 'No Consent Class',
    });
    const a2 = await createAssignment(tx, {
      actorUserId: unconsentedTeacher,
      classId: c2.id,
      pilotVerseId: ctx.verse.id,
      title: 'A2',
    });
    await joinClassByInviteCode(tx, {
      actorUserId: ctx.studentId,
      inviteCode: c2.inviteCode,
    });
    const s2 = await createSubmission(tx, {
      actorUserId: ctx.studentId,
      assignmentId: a2.id,
      mimeType: 'audio/mp4',
      presignPut: () => Promise.resolve('https://example.test/put2'),
    });
    await confirmUpload(tx, {
      actorUserId: ctx.studentId,
      submissionId: s2.submission.id,
      headObject: () =>
        Promise.resolve({
          exists: true,
          contentLength: 500,
          contentType: 'audio/mp4',
          etag: '"e2"',
        }),
      deleteObject: () => Promise.resolve(undefined),
    });
    await assert.rejects(
      submitReview(tx, unconsentedTeacher, {
        submissionId: s2.submission.id,
        items: [],
        manualNotes: [],
        reviewDurationSec: 10,
      }),
      ConsentRequiredError,
    );

    // Reject role='reference' target ID
    await assert.rejects(
      submitReview(tx, ctx.teacherId, {
        submissionId: ctx.submissionId,
        items: [
          {
            targetItemId: ctx.refTarget.id,
            state: 'assessed',
            perceivedHarakat: 2,
            makhrajSifatVerdict: null,
          },
        ],
        manualNotes: [],
        reviewDurationSec: 30,
      }),
      ValidationError,
    );

    // Assessor submits FIRST (with lazy draft voice note first) -> student MUST NOT see draft or assessor review!
    const draft1 = await createVoiceNoteDraftUpload(tx, {
      actorUserId: ctx.assessorId,
      submissionId: ctx.submissionId,
      mimeType: 'audio/mp4',
      samplePercent: 100,
      presignPut: () => Promise.resolve('https://example.test/vn1'),
      deleteObject: () => Promise.resolve(undefined),
    });
    // Replacing draft voice note queues old key to outbox
    await createVoiceNoteDraftUpload(tx, {
      actorUserId: ctx.assessorId,
      submissionId: ctx.submissionId,
      mimeType: 'audio/mp4',
      samplePercent: 100,
      presignPut: () => Promise.resolve('https://example.test/vn2'),
      deleteObject: () => Promise.resolve(undefined),
    });
    const outboxAfterReplace = await tx
      .select()
      .from(storageDeletionOutbox)
      .where(eq(storageDeletionOutbox.objectKey, draft1.voiceNoteKey));
    assert.equal(outboxAfterReplace.length, 1);

    await confirmVoiceNoteUpload(tx, {
      actorUserId: ctx.assessorId,
      submissionId: ctx.submissionId,
      samplePercent: 100,
      headObject: () =>
        Promise.resolve({
          exists: true,
          contentLength: 1000,
          contentType: 'audio/mp4',
          etag: '"vn2"',
        }),
      deleteObject: () => Promise.resolve(undefined),
    });

    // Student portal must see NO review yet (only assessor draft exists)
    const portalBefore = await getStudentPortalData(tx, ctx.studentId);
    assert.equal(portalBefore.submissions[0]?.teacherReview, null);

    // Submit assessor review (intentionally omitting munfasil & makhraj -> defaulted to not_assessed; duration 2500 -> capped 1800)
    const assessorSubmitted = await submitReview(
      tx,
      ctx.assessorId,
      {
        submissionId: ctx.submissionId,
        items: [
          {
            targetItemId: ctx.assessMuttasil.id,
            state: 'assessed',
            perceivedHarakat: 4,
            makhrajSifatVerdict: null,
          },
        ],
        manualNotes: [
          {
            timestampMs: 1200,
            category: 'mad',
            ruleCode: 'mad_wajib_muttasil',
            noteText: 'Synthetic assessor observation',
          },
        ],
        reviewDurationSec: 2500,
      },
      { samplePercent: 100 },
    );
    assert.equal(assessorSubmitted.reviewDurationSec, 1800);
    assert.equal(assessorSubmitted.durationCapped, true);
    assert.equal(assessorSubmitted.itemCount, 3);

    // Student still cannot see assessor review or voice note
    const portalAfterAssessor = await getStudentPortalData(tx, ctx.studentId);
    assert.equal(portalAfterAssessor.submissions[0]?.teacherReview, null);
    await assert.rejects(
      resolveAuthorizedVoiceNoteKey(tx, {
        actorUserId: ctx.studentId,
        submissionId: ctx.submissionId,
      }),
    );

    // Teacher has NOT submitted yet -> MUST NOT see assessor review
    const teacherWorkspaceBefore = await getReviewWorkspaceData(tx, {
      actorUserId: ctx.teacherId,
      submissionId: ctx.submissionId,
    });
    assert.equal(teacherWorkspaceBefore.ownSubmittedReview, null);
    assert.equal(teacherWorkspaceBefore.peerSubmittedReview, null);

    // Assessor submitted, teacher hasn't -> assessor MUST NOT see peer voice note
    await assert.rejects(
      resolveAuthorizedVoiceNoteKey(tx, {
        actorUserId: ctx.assessorId,
        submissionId: ctx.submissionId,
        reviewRole: 'teacher',
        samplePercent: 100,
      }),
      AuthorizationError,
    );

    // Now teacher submits (muttasil=4 vs profile=5 -> differsFromProfile=true; munfasil=5 -> hierarchy violated!)
    const teacherSubmitted = await submitReview(tx, ctx.teacherId, {
      submissionId: ctx.submissionId,
      items: [
        {
          targetItemId: ctx.assessMuttasil.id,
          state: 'assessed',
          perceivedHarakat: 4,
          makhrajSifatVerdict: null,
        },
        {
          targetItemId: ctx.assessMunfasil.id,
          state: 'assessed',
          perceivedHarakat: 5,
          makhrajSifatVerdict: null,
        },
        {
          targetItemId: ctx.assessMs.id,
          state: 'assessed',
          perceivedHarakat: null,
          makhrajSifatVerdict: 'makhraj_error',
        },
      ],
      manualNotes: [],
      overallNote: 'Synthetic teacher note',
      reviewDurationSec: 95,
    });
    assert.equal(
      teacherSubmitted.sessionChecks.hierarchy_munfasil_le_muttasil,
      'violated',
    );

    const [muttasilRow] = await tx
      .select()
      .from(reviewItemAssessments)
      .where(eq(reviewItemAssessments.reviewId, teacherSubmitted.reviewId));
    assert.ok(muttasilRow);

    // Both submitted -> BOTH can see peerSubmittedReview
    const teacherWorkspaceAfter = await getReviewWorkspaceData(tx, {
      actorUserId: ctx.teacherId,
      submissionId: ctx.submissionId,
    });
    assert.ok(teacherWorkspaceAfter.ownSubmittedReview);
    assert.ok(teacherWorkspaceAfter.peerSubmittedReview);
    assert.equal(
      teacherWorkspaceAfter.peerSubmittedReview.reviewerRole,
      'assessor',
    );
    const teacherMuttasil =
      teacherWorkspaceAfter.ownSubmittedReview.assessments.find(
        (item) => item.targetItemId === ctx.assessMuttasil?.id,
      );
    assert.equal(teacherMuttasil?.differsFromProfile, true);

    const assessorWorkspaceAfter = await getReviewWorkspaceData(tx, {
      actorUserId: ctx.assessorId,
      submissionId: ctx.submissionId,
      samplePercent: 100,
    });
    assert.ok(assessorWorkspaceAfter.ownSubmittedReview);
    assert.ok(assessorWorkspaceAfter.peerSubmittedReview);
    assert.equal(
      assessorWorkspaceAfter.peerSubmittedReview.reviewerRole,
      'teacher',
    );
    for (const item of [
      ...assessorWorkspaceAfter.ownSubmittedReview.assessments,
      ...assessorWorkspaceAfter.peerSubmittedReview.assessments,
    ]) {
      assert.equal(item.differsFromProfile, null);
    }

    // Admin correction: change munfasil 5 -> 4 -> hierarchy becomes 'ok' and log has zero PII
    const correction = await applyAdminReviewCorrection(tx, {
      reviewId: teacherSubmitted.reviewId,
      targetItemId: ctx.assessMunfasil.id,
      operator: 'ops-admin',
      reason: 'Synthetic verification fix',
      state: 'assessed',
      perceivedHarakat: 4,
      makhrajSifatVerdict: null,
    });
    const [updatedCheck] = await tx
      .select()
      .from(reviewSessionChecks)
      .where(eq(reviewSessionChecks.reviewId, teacherSubmitted.reviewId));
    assert.ok(updatedCheck);
    const allChecks = await tx
      .select()
      .from(reviewSessionChecks)
      .where(eq(reviewSessionChecks.reviewId, teacherSubmitted.reviewId));
    const hier = allChecks.find(
      (c) => c.checkCode === 'hierarchy_munfasil_le_muttasil',
    );
    assert.equal(hier?.derivedVerdict, 'ok');

    const [logRow] = await tx
      .select()
      .from(adminReviewCorrectionLogs)
      .where(eq(adminReviewCorrectionLogs.id, correction.logId));
    assert.ok(logRow);
    const logSerialized = JSON.stringify(logRow);
    assert.equal(logSerialized.includes(ctx.studentId), false);
    assert.equal(logSerialized.includes(ctx.teacherId), false);
  });
});

void test('computePilotMetrics outputs zero PII, suppresses <10 pairs, and unsuppresses >=10 pairs', async () => {
  await withTestTransaction(handle.db, async (tx) => {
    const ctx = await setupPilotSubmission(tx, { extraMadAssessCount: 10 });
    assert.ok(ctx.assessMuttasil && ctx.extraMadTargets.length === 10);

    // Submit only 1 mad target from each reviewer -> overall pairs = 1 (< 10 -> suppressed)
    const itemsTen = ctx.extraMadTargets.map((t) => ({
      targetItemId: t.id,
      state: 'assessed' as const,
      perceivedHarakat: 2,
      makhrajSifatVerdict: null,
    }));

    await submitReview(tx, ctx.teacherId, {
      submissionId: ctx.submissionId,
      items: [
        {
          targetItemId: ctx.assessMuttasil.id,
          state: 'assessed',
          perceivedHarakat: 4,
          makhrajSifatVerdict: null,
        },
        ...itemsTen,
      ],
      manualNotes: [],
      reviewDurationSec: 120,
    });
    await submitReview(
      tx,
      ctx.assessorId,
      {
        submissionId: ctx.submissionId,
        items: [
          {
            targetItemId: ctx.assessMuttasil.id,
            state: 'assessed',
            perceivedHarakat: 4,
            makhrajSifatVerdict: null,
          },
          ...itemsTen,
        ],
        manualNotes: [],
        reviewDurationSec: 100,
      },
      { samplePercent: 100 },
    );

    const report = await computePilotMetrics(tx);
    const serialized = JSON.stringify(report);
    assert.equal(serialized.includes(ctx.studentId), false);
    assert.equal(serialized.includes(ctx.teacherId), false);
    assert.equal(serialized.includes(ctx.assessorId), false);
    assert.equal(serialized.includes(ctx.submissionId), false);

    assert.equal(report.totals.readySubmissionCount >= 1, true);
    assert.equal(report.agreementOverall.isSuppressed, false);
    assert.equal(report.agreementOverall.assessedPairCount >= 11, true);

    const muttasilCell = report.agreementByRule.find(
      (c) => c.ruleCode === 'mad_wajib_muttasil',
    );
    assert.ok(muttasilCell);
    assert.equal(muttasilCell.isSuppressed, true);

    const thabiiCell = report.agreementByRule.find(
      (c) => c.ruleCode === 'mad_thabii',
    );
    assert.ok(thabiiCell);
    assert.equal(thabiiCell.isSuppressed, false);
    assert.equal(thabiiCell.exactHarakatAgreement, 1);

    // Ensure no draft reviews leaked into totals
    const draftCount = await tx
      .select()
      .from(reviews)
      .where(eq(reviews.status, 'draft'));
    assert.equal(draftCount.length, 0);
  });
});
