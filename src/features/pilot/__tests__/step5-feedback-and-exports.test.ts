import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { eq } from 'drizzle-orm';

import { user, type UserRole } from '@/db/auth-schema';
import {
  classAssessors,
  pilotVerses,
  pilotVerseTargets,
} from '@/db/phase1-schema';
import { encodePcm16MonoWav } from '@/features/pilot/lib/wav-encoder';
import {
  NORMALIZATION_VERSION,
  normalizeArabicText,
  normalizedSha256,
} from '@/lib/arabic-normalize';
import type { DbTransaction } from '@/lib/db';
import { type PilotTargetsFile, seedPilotTargets } from '@/lib/pilot-targets';
import {
  createTestDbConnection,
  type TestDatabaseHandle,
  withTestTransaction,
} from '@/test/db-test-harness';

import { requirePilotAdmin } from '../services/auth-guards';
import {
  createClass,
  joinClassByInviteCode,
  updateClassReadingProfile,
} from '../services/classes';
import { recordConsent } from '../services/consents';
import { AuthorizationError } from '../services/errors';
import { createAssignment, submitReview } from '../services/reviews';
import { getStudentPortalData } from '../services/student-portal';
import { confirmUpload, createSubmission } from '../services/submissions';
import {
  getTier2ExportAdminData,
  markOfflineCopyDeletedByRefs,
  runTier2ResearchExport,
} from '../services/tier2-export';

let handle: TestDatabaseHandle;

before(() => {
  handle = createTestDbConnection();
});

after(async () => {
  await handle.close();
});

async function seedUser(tx: DbTransaction, role: UserRole, label: string) {
  const id = `s5-${label}-${randomUUID()}`;
  const email = `${id}@example.test`;
  await tx.insert(user).values({
    id,
    name: `User ${label}`,
    email,
    emailVerified: true,
    role,
  });
  return { id, email };
}

function makeSyntheticFixture(verseKey: string): PilotTargetsFile {
  const words = [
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
  const raw = words.join(' ');
  const norm = normalizeArabicText(raw);
  const spanOf = (idx: number) => {
    const start = words.slice(0, idx).reduce((acc, w) => acc + w.length + 1, 0);
    return { start, end: start + words[idx].length, text: words[idx] };
  };

  return {
    version: '1',
    normalization_version: NORMALIZATION_VERSION,
    verses: [
      {
        verse_id: verseKey,
        surah_name: 'Synthetic Step 5',
        ayah_range: '0-0',
        source_attribution: 'Synthetic Step 5 test fixture (non-Quranic)',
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
            target_key: 'assess_ms_err',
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
          {
            target_key: 'assess_ms_na',
            type: 'makhraj_sifat' as const,
            role: 'assess' as const,
            rule_code: 'sifat_qalqalah',
            label: 'Sifat Untouched',
            expected_min_harakat: null,
            expected_max_harakat: null,
            word_index: 8,
            target_surface_text: spanOf(8).text,
            text_anchor_start: spanOf(8).start,
            text_anchor_end: spanOf(8).end,
            order_index: 13,
          },
        ],
      },
    ],
  };
}

void test('getStudentPortalData returns transparent feedback statuses and deep links strictly from teacher submitted review', async () => {
  await withTestTransaction(handle.db, async (tx) => {
    const teacher = await seedUser(tx, 'teacher', 't1');
    const assessor = await seedUser(tx, 'assessor', 'a1');
    const student = await seedUser(tx, 'student', 's1');

    for (const reviewerId of [teacher.id, assessor.id]) {
      await recordConsent(tx, {
        userId: reviewerId,
        consentType: 'teacher_pilot_terms',
        action: 'granted',
        locale: 'en',
      });
    }
    await recordConsent(tx, {
      userId: student.id,
      consentType: 'adult_confirmation',
      action: 'granted',
      locale: 'en',
    });
    await recordConsent(tx, {
      userId: student.id,
      consentType: 'student_tier1_review',
      action: 'granted',
      locale: 'en',
    });

    const cls = await createClass(tx, {
      actorUserId: teacher.id,
      name: 'Step 5 Class',
    });
    await updateClassReadingProfile(tx, {
      actorUserId: teacher.id,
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
      assessorId: assessor.id,
    });
    await joinClassByInviteCode(tx, {
      actorUserId: student.id,
      inviteCode: cls.inviteCode,
    });

    const verseKey = `s5_verse_${randomUUID().slice(0, 8)}`;
    await seedPilotTargets(tx, makeSyntheticFixture(verseKey));
    const [verse] = await tx
      .select()
      .from(pilotVerses)
      .where(eq(pilotVerses.verseKey, verseKey));

    const assignment = await createAssignment(tx, {
      actorUserId: teacher.id,
      classId: cls.id,
      pilotVerseId: verse.id,
      title: 'Step 5 Assignment',
    });

    const createdSub = await createSubmission(tx, {
      actorUserId: student.id,
      assignmentId: assignment.id,
      mimeType: 'audio/wav',
      presignPut: () => Promise.resolve('https://example.test/put'),
    });
    await confirmUpload(tx, {
      actorUserId: student.id,
      submissionId: createdSub.submission.id,
      headObject: () =>
        Promise.resolve({
          exists: true,
          contentLength: 1024,
          contentType: 'audio/wav',
          etag: '"e5"',
        }),
      deleteObject: () => Promise.resolve(undefined),
    });

    const targets = await tx
      .select()
      .from(pilotVerseTargets)
      .where(eq(pilotVerseTargets.pilotVerseId, verse.id));
    const tMuttasil = targets.find((t) => t.targetKey === 'assess_muttasil');
    const tMunfasil = targets.find((t) => t.targetKey === 'assess_munfasil');
    const tMsErr = targets.find((t) => t.targetKey === 'assess_ms_err');
    const tMsNa = targets.find((t) => t.targetKey === 'assess_ms_na');
    assert.ok(tMuttasil && tMunfasil && tMsErr && tMsNa);

    // Assessor submits FIRST -> student must still see null teacherReview
    await submitReview(
      tx,
      assessor.id,
      {
        submissionId: createdSub.submission.id,
        items: [
          {
            targetItemId: tMuttasil.id,
            state: 'assessed',
            perceivedHarakat: 2,
            makhrajSifatVerdict: null,
          },
        ],
        manualNotes: [],
        reviewDurationSec: 40,
      },
      { samplePercent: 100 },
    );

    const beforeTeacher = await getStudentPortalData(tx, student.id);
    assert.equal(beforeTeacher.submissions[0]?.teacherReview, null);

    // Teacher submits: muttasil=4 (valid, differs from profile 5), munfasil=4 (ok), ms_err=makhraj_error, ms_na omitted (not_assessed)
    await submitReview(tx, teacher.id, {
      submissionId: createdSub.submission.id,
      items: [
        {
          targetItemId: tMuttasil.id,
          state: 'assessed',
          perceivedHarakat: 4,
          makhrajSifatVerdict: null,
        },
        {
          targetItemId: tMunfasil.id,
          state: 'assessed',
          perceivedHarakat: 4,
          makhrajSifatVerdict: null,
        },
        {
          targetItemId: tMsErr.id,
          state: 'assessed',
          perceivedHarakat: null,
          makhrajSifatVerdict: 'makhraj_error',
        },
      ],
      manualNotes: [
        {
          timestampMs: 500,
          category: 'mad',
          ruleCode: 'mad_wajib_muttasil',
          noteText: 'Synthetic note',
        },
      ],
      overallNote: 'Synthetic overall note',
      reviewDurationSec: 75,
    });

    const portal = await getStudentPortalData(tx, student.id);
    const review = portal.submissions[0]?.teacherReview;
    assert.ok(review);
    assert.equal(review.items.length, 4);

    const byTargetId = new Map(review.items.map((i) => [i.targetItemId, i]));
    assert.equal(
      byTargetId.get(tMuttasil.id)?.feedbackStatus,
      'valid_differs_from_class',
    );
    assert.equal(byTargetId.get(tMuttasil.id)?.classStandardHarakat, 5);
    assert.equal(
      byTargetId.get(tMuttasil.id)?.referenceUrl,
      '/reference/mad#mad-wajib-muttasil',
    );
    assert.equal(byTargetId.get(tMunfasil.id)?.feedbackStatus, 'ok');
    assert.equal(
      byTargetId.get(tMsErr.id)?.feedbackStatus,
      'needs_improvement',
    );
    assert.equal(
      byTargetId.get(tMsErr.id)?.referenceUrl,
      '/playground?view=all&focus=makhraj_jauf',
    );
    assert.equal(byTargetId.get(tMsNa.id)?.feedbackStatus, 'not_assessed');
    assert.equal(
      byTargetId.get(tMsNa.id)?.referenceUrl,
      '/playground?view=all&focus=sifat_qalqalah',
    );
    assert.equal(review.manualNotes.length, 1);
    assert.equal(
      review.manualNotes[0]?.referenceUrl,
      '/reference/mad#mad-wajib-muttasil',
    );
  });
});

void test('requirePilotAdmin, getTier2ExportAdminData, and markOfflineCopyDeletedByRefs enforce fail-closed admin tracking', async () => {
  await withTestTransaction(handle.db, async (tx) => {
    const admin = await seedUser(tx, 'teacher', 'admin');
    const teacher = await seedUser(tx, 'teacher', 'plain-teacher');
    const student = await seedUser(tx, 'student', 't2-student');
    const allowlist = `  ${admin.email.toUpperCase()}  `;

    await assert.rejects(
      requirePilotAdmin(tx, teacher.id, allowlist),
      AuthorizationError,
    );
    await assert.rejects(
      requirePilotAdmin(tx, student.id, allowlist),
      AuthorizationError,
    );
    await assert.rejects(
      getTier2ExportAdminData(tx, teacher.id, { adminEmailsCsv: '' }),
      AuthorizationError,
    );

    const verifiedAdmin = await requirePilotAdmin(tx, admin.id, allowlist);
    assert.equal(verifiedAdmin.id, admin.id);

    await recordConsent(tx, {
      userId: student.id,
      consentType: 'adult_confirmation',
      action: 'granted',
      locale: 'en',
    });
    await recordConsent(tx, {
      userId: student.id,
      consentType: 'student_tier1_review',
      action: 'granted',
      locale: 'en',
    });
    await recordConsent(tx, {
      userId: student.id,
      consentType: 'student_tier2_ai_research',
      action: 'granted',
      locale: 'en',
    });

    const cls = await createClass(tx, {
      actorUserId: admin.id,
      name: 'Export Class',
    });
    await joinClassByInviteCode(tx, {
      actorUserId: student.id,
      inviteCode: cls.inviteCode,
    });
    const verseKey = `s5_exp_${randomUUID().slice(0, 8)}`;
    await seedPilotTargets(tx, makeSyntheticFixture(verseKey));
    const [verse] = await tx
      .select()
      .from(pilotVerses)
      .where(eq(pilotVerses.verseKey, verseKey));
    const assignment = await createAssignment(tx, {
      actorUserId: admin.id,
      classId: cls.id,
      pilotVerseId: verse.id,
      title: 'Export Assignment',
    });

    const createdSub = await createSubmission(tx, {
      actorUserId: student.id,
      assignmentId: assignment.id,
      mimeType: 'audio/wav',
      presignPut: () => Promise.resolve('https://example.test/put-exp'),
    });
    await confirmUpload(tx, {
      actorUserId: student.id,
      submissionId: createdSub.submission.id,
      headObject: () =>
        Promise.resolve({
          exists: true,
          contentLength: 2048,
          contentType: 'audio/wav',
          etag: '"exp-1"',
        }),
      deleteObject: () => Promise.resolve(undefined),
    });

    const wavBytes = encodePcm16MonoWav(new Float32Array(1600), 16000, 16000);
    const exportDir = mkdtempSync(path.join(tmpdir(), 'qiroasro-s5-export-'));
    try {
      const exportResult = await runTier2ResearchExport(tx, {
        exportedBy: admin.id,
        purpose: 'Step 5 integration audit check',
        outputDir: exportDir,
        fetchObjectBytes: () => Promise.resolve(wavBytes),
      });
      assert.ok(exportResult.items.length >= 1);
      const targetItem = exportResult.items.find(
        (i) => i.submissionId === createdSub.submission.id,
      );
      assert.ok(targetItem);

      // Revoke Tier-2 -> exported item MUST appear in pendingOfflineDeletions
      await recordConsent(tx, {
        userId: student.id,
        consentType: 'student_tier2_ai_research',
        action: 'revoked',
        locale: 'en',
      });

      const adminDataBefore = await getTier2ExportAdminData(tx, admin.id, {
        adminEmailsCsv: allowlist,
      });
      const pendingMatch = adminDataBefore.pendingOfflineDeletions.find(
        (row) => row.exportFileRef === targetItem.exportFileRef,
      );
      assert.ok(pendingMatch);
      assert.equal(pendingMatch.isSubmissionDeleted, false);
      assert.equal(JSON.stringify(adminDataBefore).includes(student.id), false);

      // Mark offline deleted by exportFileRef -> disappears from pendingOfflineDeletions
      const updated = await markOfflineCopyDeletedByRefs(tx, [
        targetItem.exportFileRef,
      ]);
      assert.equal(updated, 1);

      const adminDataAfter = await getTier2ExportAdminData(tx, admin.id, {
        adminEmailsCsv: allowlist,
      });
      assert.equal(
        adminDataAfter.pendingOfflineDeletions.some(
          (row) => row.exportFileRef === targetItem.exportFileRef,
        ),
        false,
      );
    } finally {
      rmSync(exportDir, { recursive: true, force: true });
    }
  });
});
