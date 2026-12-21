import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';

import { eq } from 'drizzle-orm';

import { user, type UserRole } from '@/db/auth-schema';
import { assignments, pilotVerses, reviews } from '@/db/phase1-schema';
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

import { createClass, joinClassByInviteCode } from '../services/classes';
import { recordConsent, revokeTier1Consent } from '../services/consents';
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
  const id = `s3-${label}-${randomUUID()}`;
  await tx.insert(user).values({
    id,
    name: `User ${label}`,
    email: `${id}@example.test`,
    emailVerified: true,
    role,
  });
  return id;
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
        surah_name: 'Synthetic Fixture',
        ayah_range: '0-0',
        source_attribution: 'Synthetic Step 3 test fixture (non-Quranic)',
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
            target_key: 'assess_1',
            type: 'mad' as const,
            role: 'assess' as const,
            rule_code: 'mad_wajib_muttasil',
            label: 'Assess 1',
            expected_min_harakat: 4,
            expected_max_harakat: 5,
            word_index: 5,
            target_surface_text: spanOf(5).text,
            text_anchor_start: spanOf(5).start,
            text_anchor_end: spanOf(5).end,
            order_index: 10,
          },
          {
            target_key: 'assess_2',
            type: 'makhraj_sifat' as const,
            role: 'assess' as const,
            rule_code: 'makhraj_jauf',
            label: 'Assess 2',
            expected_min_harakat: null,
            expected_max_harakat: null,
            word_index: 6,
            target_surface_text: spanOf(6).text,
            text_anchor_start: spanOf(6).start,
            text_anchor_end: spanOf(6).end,
            order_index: 11,
          },
        ],
      },
    ],
  };
}

void test('getStudentPortalData hides reference targets, draft reviews, and assessor reviews', async () => {
  await withTestTransaction(handle.db, async (tx) => {
    const teacherId = await seedUser(tx, 'teacher', 'teacher');
    const assessorId = await seedUser(tx, 'assessor', 'assessor');
    const studentId = await seedUser(tx, 'student', 'student');

    const cls = await createClass(tx, {
      actorUserId: teacherId,
      name: 'Pilot Class',
      profile: {
        profileMuttasilHarakat: 5,
        profileMunfasilHarakat: 4,
        profileAridHarakat: 4,
        profileLayyinHarakat: 2,
      },
    });
    await joinClassByInviteCode(tx, {
      actorUserId: studentId,
      inviteCode: cls.inviteCode,
    });

    const verseKey = `s3_synthetic_${randomUUID().slice(0, 8)}`;
    await seedPilotTargets(tx, makeSyntheticFixture(verseKey));
    const [verse] = await tx
      .select()
      .from(pilotVerses)
      .where(eq(pilotVerses.verseKey, verseKey));

    const [assignment] = await tx
      .insert(assignments)
      .values({
        classId: cls.id,
        pilotVerseId: verse.id,
        title: 'Synthetic Assignment',
      })
      .returning();

    await recordConsent(tx, {
      userId: studentId,
      consentType: 'adult_confirmation',
      action: 'granted',
      locale: 'id',
    });
    await recordConsent(tx, {
      userId: studentId,
      consentType: 'student_tier1_review',
      action: 'granted',
      locale: 'id',
    });

    const created = await createSubmission(tx, {
      actorUserId: studentId,
      assignmentId: assignment.id,
      mimeType: 'audio/mp4',
      presignPut: async ({ key }) => {
        await Promise.resolve();
        return `https://storage.example.test/${key}`;
      },
    });
    await confirmUpload(tx, {
      actorUserId: studentId,
      submissionId: created.submission.id,
      headObject: async () => {
        await Promise.resolve();
        return {
          exists: true,
          contentLength: 1024,
          contentType: 'audio/mp4',
          etag: '"mp4"',
        };
      },
    });

    // Draft teacher review & submitted assessor review MUST be invisible to student.
    await tx.insert(reviews).values([
      {
        submissionId: created.submission.id,
        reviewerId: teacherId,
        reviewerRole: 'teacher',
        status: 'draft',
        overallNote: 'HIDDEN DRAFT NOTE',
        derivationVersion: '2',
      },
      {
        submissionId: created.submission.id,
        reviewerId: assessorId,
        reviewerRole: 'assessor',
        status: 'submitted',
        overallNote: 'HIDDEN ASSESSOR NOTE',
        derivationVersion: '2',
        submittedAt: new Date(),
      },
    ]);

    const portalBeforeSubmit = await getStudentPortalData(tx, studentId);
    assert.equal(portalBeforeSubmit.assignments[0]?.assessTargetCount, 2);
    assert.equal(portalBeforeSubmit.submissions[0]?.teacherReview, null);
    assert.equal(
      'profileMuttasilHarakat' in (portalBeforeSubmit.classes[0] ?? {}),
      false,
    );

    // Production mode flags draft consent gate as blocked.
    const prodPortal = await getStudentPortalData(tx, studentId, {
      nodeEnv: 'production',
    });
    assert.equal(prodPortal.isDraftBlockedInProduction, true);

    // Publish teacher review -> visible to student.
    await tx
      .update(reviews)
      .set({
        status: 'submitted',
        overallNote: 'Teacher feedback visible',
        submittedAt: new Date(),
      })
      .where(eq(reviews.reviewerId, teacherId));

    const portalAfterSubmit = await getStudentPortalData(tx, studentId);
    assert.equal(
      portalAfterSubmit.submissions[0]?.teacherReview?.overallNote,
      'Teacher feedback visible',
    );

    // Revoking Tier 1 clears consent flag and removes submissions immediately.
    await revokeTier1Consent(tx, {
      userId: studentId,
      locale: 'id',
      deleteObject: async () => {
        await Promise.resolve();
      },
    });
    const portalAfterRevoke = await getStudentPortalData(tx, studentId);
    assert.equal(portalAfterRevoke.hasTier1Consent, false);
    assert.equal(portalAfterRevoke.submissions.length, 0);
  });
});
