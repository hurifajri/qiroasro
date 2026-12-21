import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';

import { eq, inArray, or } from 'drizzle-orm';

import {
  account,
  session,
  user,
  type UserRole,
  verification,
} from '@/db/auth-schema';
import {
  adminReviewCorrectionLogs,
  assignments,
  classAssessors,
  classes,
  classMembers,
  consents,
  pilotVerses,
  pilotVerseTargets,
  researchExportItems,
  researchExportLogs,
  reviewItemAssessments,
  reviewManualNotes,
  reviews,
  reviewSessionChecks,
  storageDeletionOutbox,
  submissions,
} from '@/db/phase1-schema';
import { userFollows, userProfiles } from '@/db/user-schema';
import {
  NORMALIZATION_VERSION,
  normalizeArabicText,
  normalizedSha256,
} from '@/lib/arabic-normalize';
import {
  computeConsentTextHash,
  CONSENT_REGISTRY,
  ConsentDraftInProductionError,
  type ConsentRegistry,
} from '@/lib/consent-registry';
import type { DbTransaction } from '@/lib/db';
import type { PilotTargetsFile } from '@/lib/pilot-targets';
import { seedPilotTargets } from '@/lib/pilot-targets';
import {
  assertSafeTestDatabaseUrl,
  createTestDbConnection,
  expectDbConstraintError,
  type TestDatabaseHandle,
  withTestTransaction,
} from '@/test/db-test-harness';

import {
  deleteUserAccount,
  purgeExpiredTombstonedUsers,
} from '../services/account-deletion';
import { isSubmissionSampledForAssessor } from '../services/auth-guards';
import {
  createClass,
  getClassForTeacher,
  getClassReadingProfile,
  joinClassByInviteCode,
  listAssessorSubmissionQueue,
  updateClassReadingProfile,
} from '../services/classes';
import {
  hardDeleteSubmission,
  purgeExpiredDraftsAndUploads,
  purgeStorageOutbox,
} from '../services/cleanup';
import {
  getLatestConsentEvent,
  recordConsent,
  revokeTier1Consent,
} from '../services/consents';
import {
  AuthenticationError,
  AuthorizationError,
  ConsentRequiredError,
  ValidationError,
} from '../services/errors';
import {
  confirmUpload,
  createSubmission,
  deleteOwnSubmission,
  getSubmissionForActor,
} from '../services/submissions';
import {
  listPendingOfflineDeletions,
  markOfflineCopyDeleted,
  probeAudioMetadataWithFfprobe,
  readExportManifest,
  runTier2ResearchExport,
  TIER2_MANIFEST_COLUMNS,
} from '../services/tier2-export';

const execFileAsync = promisify(execFile);

let testHandle: TestDatabaseHandle;

before(() => {
  testHandle = createTestDbConnection();
});

after(async () => {
  await testHandle.close();
});

async function seedUser(
  tx: DbTransaction,
  role: UserRole,
  label: string,
): Promise<{ id: string; email: string }> {
  const id = `test-${label}-${randomUUID()}`;
  const email = `${id}@example.test`;
  await tx.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    emailVerified: true,
    image: 'https://example.test/avatar.png',
    role,
  });
  await tx.insert(userProfiles).values({
    id,
    username: `u_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    displayName: `Display ${label}`,
    email,
    avatarColorCode: 'sky',
    locale: 'id',
  });
  await tx.insert(account).values({
    id: `acc-${randomUUID()}`,
    accountId: id,
    providerId: 'google',
    userId: id,
  });
  await tx.insert(session).values({
    id: `sess-${randomUUID()}`,
    token: `tok-${randomUUID()}`,
    expiresAt: new Date(Date.now() + 86_400_000),
    userId: id,
  });
  await tx.insert(verification).values({
    id: `ver-${randomUUID()}`,
    identifier: email,
    value: 'otp-value',
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  return { id, email };
}

/** Strictly synthetic non-Quranic tokens for DB pilot_verses tests. */
function makeSyntheticPilotTargets(verseKey: string): PilotTargetsFile {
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
        source_attribution: 'Synthetic integration test fixture (non-Quranic)',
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
            target_key: 'assess_mad_1',
            type: 'mad' as const,
            role: 'assess' as const,
            rule_code: 'mad_wajib_muttasil',
            label: 'Assess Mad 1',
            expected_min_harakat: 4,
            expected_max_harakat: 5,
            word_index: 5,
            target_surface_text: spanOf(5).text,
            text_anchor_start: spanOf(5).start,
            text_anchor_end: spanOf(5).end,
            order_index: 10,
          },
          {
            target_key: 'assess_ms_1',
            type: 'makhraj_sifat' as const,
            role: 'assess' as const,
            rule_code: 'makhraj_aqsha-halq',
            label: 'Assess MS 1',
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

async function seedPilotContext(tx: DbTransaction) {
  const teacherX = await seedUser(tx, 'teacher', 'teacher-x');
  const teacherY = await seedUser(tx, 'teacher', 'teacher-y');
  const assessorA = await seedUser(tx, 'assessor', 'assessor-a');
  const assessorUnassigned = await seedUser(tx, 'assessor', 'assessor-b');
  const studentA = await seedUser(tx, 'student', 'student-a');
  const studentB = await seedUser(tx, 'student', 'student-b');

  const classX = await createClass(tx, {
    actorUserId: teacherX.id,
    name: 'Class X',
    profile: {
      profileMuttasilHarakat: 5,
      profileMunfasilHarakat: 4,
      profileAridHarakat: 4,
      profileLayyinHarakat: 2,
    },
  });
  const classY = await createClass(tx, {
    actorUserId: teacherY.id,
    name: 'Class Y',
  });

  await joinClassByInviteCode(tx, {
    actorUserId: studentA.id,
    inviteCode: classX.inviteCode,
  });
  await joinClassByInviteCode(tx, {
    actorUserId: studentB.id,
    inviteCode: classX.inviteCode,
  });
  await tx.insert(classAssessors).values({
    classId: classX.id,
    assessorId: assessorA.id,
  });

  const verseKey = `synthetic_${randomUUID().slice(0, 8)}`;
  await seedPilotTargets(tx, makeSyntheticPilotTargets(verseKey));
  const [verse] = await tx
    .select()
    .from(pilotVerses)
    .where(eq(pilotVerses.verseKey, verseKey));
  const targets = await tx
    .select()
    .from(pilotVerseTargets)
    .where(eq(pilotVerseTargets.pilotVerseId, verse.id));

  const [assignmentX] = await tx
    .insert(assignments)
    .values({
      classId: classX.id,
      pilotVerseId: verse.id,
      title: 'Pilot Assignment X',
    })
    .returning();

  return {
    teacherX,
    teacherY,
    assessorA,
    assessorUnassigned,
    studentA,
    studentB,
    classX,
    classY,
    verse,
    targets,
    assignmentX,
  };
}

async function grantTier1(tx: DbTransaction, userId: string): Promise<void> {
  await recordConsent(tx, {
    userId,
    consentType: 'adult_confirmation',
    action: 'granted',
    locale: 'id',
  });
  await recordConsent(tx, {
    userId,
    consentType: 'student_tier1_review',
    action: 'granted',
    locale: 'id',
  });
}

async function fakePresignPut(
  params: Readonly<{ key: string; contentType: string }>,
): Promise<string> {
  await Promise.resolve();
  return `https://storage.example.test/${params.key}?ct=${encodeURIComponent(params.contentType)}`;
}

async function createTaggedWavBytes(dir: string): Promise<Uint8Array> {
  const taggedPath = path.join(dir, 'tagged.wav');
  await execFileAsync('ffmpeg', [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=0.2',
    '-ar',
    '16000',
    '-ac',
    '1',
    '-metadata',
    'title=Secret Student Title',
    '-metadata',
    'artist=Jane Doe PII',
    '-metadata',
    'comment=Device iPhone 16 Pro',
    '-metadata',
    'creation_time=2026-12-21T10:00:00Z',
    taggedPath,
  ]);
  return readFileSync(taggedPath);
}

void test('TEST_DATABASE_URL bootstrap safety guard', async (t) => {
  await t.test('rejects missing, equal, or non-_test database URLs', () => {
    assert.throws(() => assertSafeTestDatabaseUrl({}), /must be set/);
    assert.throws(
      () =>
        assertSafeTestDatabaseUrl({
          DATABASE_URL: 'postgresql://u:p@host-a/qiroasro_test',
          TEST_DATABASE_URL_DIRECT: 'postgresql://u:p@host-a/qiroasro_test',
        }),
      /matches DATABASE_URL/,
    );
    assert.throws(
      () =>
        assertSafeTestDatabaseUrl({
          DATABASE_URL: 'postgresql://u:p@host-a/neondb',
          TEST_DATABASE_URL_DIRECT: 'postgresql://u:p@host-b/neondb',
        }),
      /does not end in '_test'/,
    );
    assert.equal(
      assertSafeTestDatabaseUrl({
        DATABASE_URL: 'postgresql://u:p@host-a/neondb',
        TEST_DATABASE_URL_DIRECT: 'postgresql://u:p@host-b/qiroasro_test',
      }),
      'postgresql://u:p@host-b/qiroasro_test',
    );
  });
});

void test('better-auth role field stays non-writable from client APIs', async () => {
  const { createAuth } = await import('@/lib/auth');
  const testAuth = createAuth(testHandle.db, {
    enableEmailAndPasswordForTest: true,
    baseURL: 'http://localhost:3000',
  });
  const testEmail = `role-test-${randomUUID()}@example.test`;
  const testPassword = 'TestPassword123!@#';
  let createdUserId: string | null = null;

  try {
    const signUpRes = await testAuth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Role Probe',
          email: testEmail,
          password: testPassword,
          role: 'teacher',
        }),
      }),
    );
    assert.equal(signUpRes.status, 200);

    const [created] = await testHandle.db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.email, testEmail));
    assert.ok(created);
    createdUserId = created.id;
    assert.equal(created.role, 'student');

    const signInRes = await testAuth.handler(
      new Request('http://localhost:3000/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: testEmail,
          password: testPassword,
        }),
      }),
    );
    assert.equal(signInRes.status, 200);
    const cookieHeader = signInRes.headers.getSetCookie
      ? signInRes.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; ')
      : (signInRes.headers.get('set-cookie') ?? '').split(';')[0];

    await testAuth.handler(
      new Request('http://localhost:3000/api/auth/update-user', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: cookieHeader,
        },
        body: JSON.stringify({
          name: 'Role Probe Updated',
          role: 'teacher',
        }),
      }),
    );

    const [afterUpdate] = await testHandle.db
      .select({ role: user.role, name: user.name })
      .from(user)
      .where(eq(user.id, createdUserId));
    assert.equal(afterUpdate?.role, 'student');
  } finally {
    if (createdUserId) {
      await testHandle.db
        .delete(userProfiles)
        .where(eq(userProfiles.id, createdUserId));
      await testHandle.db.delete(user).where(eq(user.id, createdUserId));
    }
  }
});

void test('class reading profile hierarchy and assessor isolation', async () => {
  await withTestTransaction(testHandle.db, async (tx) => {
    const ctx = await seedPilotContext(tx);

    await assert.rejects(
      () =>
        updateClassReadingProfile(tx, {
          actorUserId: ctx.teacherX.id,
          classId: ctx.classX.id,
          profile: {
            profileMuttasilHarakat: 4,
            profileMunfasilHarakat: 5,
            profileAridHarakat: 4,
            profileLayyinHarakat: 2,
          },
        }),
      ValidationError,
    );

    await assert.rejects(
      () =>
        updateClassReadingProfile(tx, {
          actorUserId: ctx.teacherX.id,
          classId: ctx.classX.id,
          profile: {
            profileMuttasilHarakat: 5,
            profileMunfasilHarakat: 4,
            profileAridHarakat: 4,
            profileLayyinHarakat: 6,
          },
        }),
      ValidationError,
    );

    // Direct SQL CHECK constraint also rejects invalid hierarchy.
    await expectDbConstraintError(
      tx,
      async (sp) =>
        sp
          .update(classes)
          .set({ profileMuttasilHarakat: 4, profileMunfasilHarakat: 5 })
          .where(eq(classes.id, ctx.classX.id)),
      /chk_classes_hierarchy_munfasil_le_muttasil/,
    );

    // Teacher owner can read profile; assessor & other teacher cannot.
    const ownProfile = await getClassReadingProfile(tx, {
      actorUserId: ctx.teacherX.id,
      classId: ctx.classX.id,
    });
    assert.equal(ownProfile.profileMuttasilHarakat, 5);

    await assert.rejects(
      () =>
        getClassReadingProfile(tx, {
          actorUserId: ctx.assessorA.id,
          classId: ctx.classX.id,
        }),
      AuthorizationError,
    );
    await assert.rejects(
      () =>
        getClassReadingProfile(tx, {
          actorUserId: ctx.teacherY.id,
          classId: ctx.classX.id,
        }),
      AuthorizationError,
    );
  });
});

void test('consent gates, production draft fail-closed, and tier 1 revocation', async () => {
  await withTestTransaction(testHandle.db, async (tx) => {
    const ctx = await seedPilotContext(tx);

    // Missing both consents.
    await assert.rejects(
      () =>
        createSubmission(tx, {
          actorUserId: ctx.studentA.id,
          assignmentId: ctx.assignmentX.id,
          mimeType: 'audio/webm;codecs=opus',
          presignPut: fakePresignPut,
        }),
      ConsentRequiredError,
    );

    // Adult only (missing Tier 1).
    await recordConsent(tx, {
      userId: ctx.studentA.id,
      consentType: 'adult_confirmation',
      action: 'granted',
      locale: 'id',
    });
    await assert.rejects(
      () =>
        createSubmission(tx, {
          actorUserId: ctx.studentA.id,
          assignmentId: ctx.assignmentX.id,
          mimeType: 'audio/webm',
          presignPut: fakePresignPut,
        }),
      ConsentRequiredError,
    );

    await recordConsent(tx, {
      userId: ctx.studentA.id,
      consentType: 'student_tier1_review',
      action: 'granted',
      locale: 'id',
    });

    // Draft consent fails closed in production mode.
    await assert.rejects(
      () =>
        createSubmission(tx, {
          actorUserId: ctx.studentA.id,
          assignmentId: ctx.assignmentX.id,
          mimeType: 'audio/webm',
          nodeEnv: 'production',
          presignPut: fakePresignPut,
        }),
      ConsentDraftInProductionError,
    );

    const created = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm;codecs=opus',
      presignPut: fakePresignPut,
    });
    assert.equal(created.submission.status, 'uploading');
    assert.equal(created.submission.mimeType, 'audio/webm');

    // Tier 1 revocation deletes submission and enqueues outbox.
    const deletedKeys: string[] = [];
    const revoked = await revokeTier1Consent(tx, {
      userId: ctx.studentA.id,
      locale: 'id',
      deleteObject: async (key) => {
        await Promise.resolve();
        deletedKeys.push(key);
      },
    });
    assert.equal(revoked.deletedSubmissions, 1);
    assert.deepEqual(deletedKeys, [created.submission.audioKey]);

    const latest = await getLatestConsentEvent(
      tx,
      ctx.studentA.id,
      'student_tier1_review',
    );
    assert.equal(latest?.action, 'revoked');

    await assert.rejects(
      () =>
        createSubmission(tx, {
          actorUserId: ctx.studentA.id,
          assignmentId: ctx.assignmentX.id,
          mimeType: 'audio/webm',
          presignPut: fakePresignPut,
        }),
      ConsentRequiredError,
    );
  });
});

void test('access control isolation and deterministic assessor sampling', async () => {
  await withTestTransaction(testHandle.db, async (tx) => {
    const ctx = await seedPilotContext(tx);
    await grantTier1(tx, ctx.studentA.id);
    await grantTier1(tx, ctx.studentB.id);

    const subA = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm',
      presignPut: fakePresignPut,
    });
    await confirmUpload(tx, {
      actorUserId: ctx.studentA.id,
      submissionId: subA.submission.id,
      headObject: async () => {
        await Promise.resolve();
        return {
          exists: true,
          contentLength: 1024,
          contentType: 'audio/webm',
          etag: '"abc"',
        };
      },
    });

    // Student B cannot access/delete Student A's submission.
    await assert.rejects(
      () =>
        getSubmissionForActor(tx, {
          actorUserId: ctx.studentB.id,
          submissionId: subA.submission.id,
        }),
      AuthorizationError,
    );
    await assert.rejects(
      () =>
        deleteOwnSubmission(tx, {
          actorUserId: ctx.studentB.id,
          submissionId: subA.submission.id,
        }),
      AuthorizationError,
    );

    // Teacher Y cannot access Class X or Student A's submission.
    await assert.rejects(
      () =>
        getClassForTeacher(tx, {
          actorUserId: ctx.teacherY.id,
          classId: ctx.classX.id,
        }),
      AuthorizationError,
    );
    await assert.rejects(
      () =>
        getSubmissionForActor(tx, {
          actorUserId: ctx.teacherY.id,
          submissionId: subA.submission.id,
        }),
      AuthorizationError,
    );

    // Unassigned assessor cannot access Class X queue or submission.
    await assert.rejects(
      () =>
        listAssessorSubmissionQueue(tx, {
          actorUserId: ctx.assessorUnassigned.id,
          classId: ctx.classX.id,
        }),
      AuthorizationError,
    );

    // Assigned assessor queue respects samplePercent and excludes profile fields.
    const q0 = await listAssessorSubmissionQueue(tx, {
      actorUserId: ctx.assessorA.id,
      classId: ctx.classX.id,
      samplePercent: 0,
    });
    assert.equal(q0.length, 0);

    const q100 = await listAssessorSubmissionQueue(tx, {
      actorUserId: ctx.assessorA.id,
      classId: ctx.classX.id,
      samplePercent: 100,
    });
    assert.equal(q100.length, 1);
    assert.equal('profileMuttasilHarakat' in q100[0], false);

    const q30 = await listAssessorSubmissionQueue(tx, {
      actorUserId: ctx.assessorA.id,
      classId: ctx.classX.id,
      samplePercent: 30,
    });
    const expectedIncluded = isSubmissionSampledForAssessor(
      subA.submission.id,
      30,
    );
    assert.equal(q30.length, expectedIncluded ? 1 : 0);
  });
});

void test('account deletion tombstones PII, retains consents, and purges when expired', async () => {
  await withTestTransaction(testHandle.db, async (tx) => {
    const ctx = await seedPilotContext(tx);
    await grantTier1(tx, ctx.studentA.id);
    await tx.insert(userFollows).values({
      followerId: ctx.studentA.id,
      followingId: ctx.studentB.id,
    });

    const sub = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm',
      presignPut: fakePresignPut,
    });
    const voiceKey = `voice-notes/${randomUUID()}`;
    await tx.insert(reviews).values({
      submissionId: sub.submission.id,
      reviewerId: ctx.teacherX.id,
      reviewerRole: 'teacher',
      status: 'submitted',
      voiceNoteKey: voiceKey,
      derivationVersion: '2',
      submittedAt: new Date(),
    });

    const deletedKeys: string[] = [];
    const summary = await deleteUserAccount(tx, {
      userId: ctx.studentA.id,
      deleteObject: async (key) => {
        await Promise.resolve();
        deletedKeys.push(key);
      },
      now: new Date('2024-01-01T00:00:00Z'),
    });

    assert.equal(summary.deletedSubmissions, 1);
    assert.equal(summary.enqueuedOutboxCount, 2);
    assert.deepEqual(
      new Set(deletedKeys),
      new Set([sub.submission.audioKey, voiceKey]),
    );

    const [tombstone] = await tx
      .select()
      .from(user)
      .where(eq(user.id, ctx.studentA.id));
    assert.ok(tombstone?.deletedAt);
    assert.equal(tombstone.image, null);
    assert.match(tombstone.email, /^deleted-[0-9a-f-]+@invalid\.local$/);
    assert.notEqual(tombstone.name, 'Test student-a');

    assert.equal(
      (
        await tx
          .select()
          .from(userProfiles)
          .where(eq(userProfiles.id, ctx.studentA.id))
      ).length,
      0,
    );
    assert.equal(
      (
        await tx
          .select()
          .from(userFollows)
          .where(
            or(
              eq(userFollows.followerId, ctx.studentA.id),
              eq(userFollows.followingId, ctx.studentA.id),
            ),
          )
      ).length,
      0,
    );
    assert.equal(
      (
        await tx
          .select()
          .from(account)
          .where(eq(account.userId, ctx.studentA.id))
      ).length,
      0,
    );
    assert.equal(
      (
        await tx
          .select()
          .from(session)
          .where(eq(session.userId, ctx.studentA.id))
      ).length,
      0,
    );
    assert.equal(
      (
        await tx
          .select()
          .from(verification)
          .where(eq(verification.identifier, ctx.studentA.email))
      ).length,
      0,
    );
    assert.equal(
      (
        await tx
          .select()
          .from(classMembers)
          .where(eq(classMembers.studentId, ctx.studentA.id))
      ).length,
      0,
    );
    assert.equal(
      (
        await tx
          .select()
          .from(consents)
          .where(eq(consents.userId, ctx.studentA.id))
      ).length,
      2,
    );

    // Deleted account fails live auth guard.
    await assert.rejects(
      () =>
        getSubmissionForActor(tx, {
          actorUserId: ctx.studentA.id,
          submissionId: sub.submission.id,
        }),
      AuthenticationError,
    );

    // Before 730 days: not purged (730 days after 2024-01-01 is 2025-12-31; 2024 is a leap year).
    const tooEarly = await purgeExpiredTombstonedUsers(tx, {
      retentionDays: 730,
      now: new Date('2025-12-30T00:00:00Z'),
    });
    assert.equal(tooEarly.hardDeletedUsers, 0);

    // After 730 days: tombstoned user + consents hard-deleted.
    const purged = await purgeExpiredTombstonedUsers(tx, {
      retentionDays: 730,
      now: new Date('2026-01-02T00:00:00Z'),
    });
    assert.equal(purged.hardDeletedUsers, 1);
    assert.equal(
      (await tx.select().from(user).where(eq(user.id, ctx.studentA.id))).length,
      0,
    );
    assert.equal(
      (
        await tx
          .select()
          .from(consents)
          .where(eq(consents.userId, ctx.studentA.id))
      ).length,
      0,
    );
  });
});

void test('tier-2 export enforces current consent, scope, whitelist, and strips metadata via ffmpeg', async () => {
  const tempRoot = mkdtempSync(path.join(tmpdir(), 'qiroasro-t2-'));
  try {
    const taggedWav = await createTaggedWavBytes(tempRoot);
    const exportDir = path.join(tempRoot, 'out');
    mkdirSync(exportDir, { recursive: true });

    const noOfflineExportText =
      'Cloud-only test consent (voice can identify the speaker under UU PDP).';
    const customRegistry: ConsentRegistry = {
      ...CONSENT_REGISTRY,
      student_tier2_ai_research: {
        activeVersion: '1.0.0-draft',
        versions: {
          ...CONSENT_REGISTRY.student_tier2_ai_research.versions,
          'cloud-only-v1': {
            consentType: 'student_tier2_ai_research',
            version: 'cloud-only-v1',
            status: 'draft',
            scope: ['cloud_shadow_analysis'],
            canonicalText: noOfflineExportText,
            textHash: computeConsentTextHash(noOfflineExportText),
          },
        },
      },
    };

    await withTestTransaction(testHandle.db, async (tx) => {
      const ctx = await seedPilotContext(tx);
      const studentC = await seedUser(tx, 'student', 'student-c');
      await joinClassByInviteCode(tx, {
        actorUserId: studentC.id,
        inviteCode: ctx.classX.inviteCode,
      });

      await grantTier1(tx, ctx.studentA.id);
      await grantTier1(tx, ctx.studentB.id);
      await grantTier1(tx, studentC.id);

      // Student A: active Tier 2 with offline_export scope (ELIGIBLE).
      await recordConsent(tx, {
        userId: ctx.studentA.id,
        consentType: 'student_tier2_ai_research',
        version: '1.0.0-draft',
        action: 'granted',
        locale: 'id',
        registry: customRegistry,
      });
      // Student B: granted then REVOKED (snapshot stays true -> MUST BE EXCLUDED).
      await recordConsent(tx, {
        userId: ctx.studentB.id,
        consentType: 'student_tier2_ai_research',
        version: '1.0.0-draft',
        action: 'granted',
        locale: 'id',
        registry: customRegistry,
      });
      // Student C: version lacking offline_export scope (MUST BE EXCLUDED).
      await recordConsent(tx, {
        userId: studentC.id,
        consentType: 'student_tier2_ai_research',
        version: 'cloud-only-v1',
        action: 'granted',
        locale: 'id',
        registry: customRegistry,
      });

      const makeReady = async (studentId: string) => {
        const res = await createSubmission(tx, {
          actorUserId: studentId,
          assignmentId: ctx.assignmentX.id,
          mimeType: 'audio/wav',
          durationMs: 200,
          registry: customRegistry,
          presignPut: fakePresignPut,
        });
        await confirmUpload(tx, {
          actorUserId: studentId,
          submissionId: res.submission.id,
          headObject: async () => {
            await Promise.resolve();
            return {
              exists: true,
              contentLength: taggedWav.length,
              contentType: 'audio/wav',
              etag: '"wav"',
            };
          },
        });
        return res.submission;
      };

      const subA = await makeReady(ctx.studentA.id);
      const subB = await makeReady(ctx.studentB.id);
      await makeReady(studentC.id);

      assert.equal(subB.tier2OptedInSnapshot, true);
      await recordConsent(tx, {
        userId: ctx.studentB.id,
        consentType: 'student_tier2_ai_research',
        version: '1.0.0-draft',
        action: 'revoked',
        locale: 'id',
        registry: customRegistry,
      });

      const exportRes = await runTier2ResearchExport(tx, {
        exportedBy: ctx.teacherX.id,
        purpose: 'integration-test',
        outputDir: exportDir,
        registry: customRegistry,
        fetchObjectBytes: async () => {
          await Promise.resolve();
          return taggedWav;
        },
      });

      assert.equal(exportRes.items.length, 1);
      assert.equal(exportRes.items[0]?.submissionId, subA.id);

      const manifestRows = readExportManifest(exportRes.manifestPath);
      assert.equal(manifestRows.length, 1);
      assert.deepEqual(
        Object.keys(manifestRows[0]).sort((a, b) => a.localeCompare(b)),
        [...TIER2_MANIFEST_COLUMNS].sort((a, b) => a.localeCompare(b)),
      );

      const exportedFile = path.join(
        exportDir,
        `${exportRes.items[0].exportFileRef}.wav`,
      );
      const probe = await probeAudioMetadataWithFfprobe(exportedFile);
      const allTags = [probe.formatTags, ...probe.streamTags]
        .map((t) => JSON.stringify(t))
        .join(' ');
      assert.equal(
        /Jane Doe|Secret Student|iPhone|2026-12-21/i.test(allTags),
        false,
      );

      // Revoking Student A surfaces item in pending_offline_deletions view.
      await recordConsent(tx, {
        userId: ctx.studentA.id,
        consentType: 'student_tier2_ai_research',
        version: '1.0.0-draft',
        action: 'revoked',
        locale: 'id',
        registry: customRegistry,
      });
      const pendingBefore = await listPendingOfflineDeletions(tx);
      assert.ok(
        pendingBefore.some(
          (row) => row.exportFileRef === exportRes.items[0].exportFileRef,
        ),
      );

      const marked = await markOfflineCopyDeleted(tx, [exportRes.items[0].id]);
      assert.equal(marked, 1);
      const pendingAfter = await listPendingOfflineDeletions(tx);
      assert.equal(
        pendingAfter.some(
          (row) => row.exportFileRef === exportRes.items[0].exportFileRef,
        ),
        false,
      );
    });
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

void test('hard delete outbox recovery, drafts purge, DB checks, confirmUpload, and frozen verses', async () => {
  await withTestTransaction(testHandle.db, async (tx) => {
    const ctx = await seedPilotContext(tx);
    await grantTier1(tx, ctx.studentA.id);

    const madTarget = ctx.targets.find(
      (row) => row.type === 'mad' && row.role === 'assess',
    );
    const msTarget = ctx.targets.find((row) => row.type === 'makhraj_sifat');
    assert.ok(madTarget && msTarget);

    // 1. confirmUpload rejects oversized / wrong Content-Type.
    const badSizeSub = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm',
      presignPut: fakePresignPut,
    });
    const deletedBad: string[] = [];
    const badSizeRes = await confirmUpload(tx, {
      actorUserId: ctx.studentA.id,
      submissionId: badSizeSub.submission.id,
      maxAudioBytes: 1024,
      headObject: async () => {
        await Promise.resolve();
        return {
          exists: true,
          contentLength: 2048,
          contentType: 'audio/webm',
          etag: '"x"',
        };
      },
      deleteObject: async (k) => {
        await Promise.resolve();
        deletedBad.push(k);
      },
    });
    assert.equal(badSizeRes.ok, false);
    assert.deepEqual(deletedBad, [badSizeSub.submission.audioKey]);

    const badMimeSub = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm',
      presignPut: fakePresignPut,
    });
    const badMimeRes = await confirmUpload(tx, {
      actorUserId: ctx.studentA.id,
      submissionId: badMimeSub.submission.id,
      headObject: async () => {
        await Promise.resolve();
        return {
          exists: true,
          contentLength: 512,
          contentType: 'audio/mp4',
          etag: '"y"',
        };
      },
      deleteObject: async () => {
        await Promise.resolve();
      },
    });
    assert.equal(badMimeRes.ok, false);

    // 2. Valid submission + review child rows + DB CHECK constraint.
    const validSub = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm',
      presignPut: fakePresignPut,
    });
    const confirmOk = await confirmUpload(tx, {
      actorUserId: ctx.studentA.id,
      submissionId: validSub.submission.id,
      headObject: async () => {
        await Promise.resolve();
        return {
          exists: true,
          contentLength: 512,
          contentType: 'audio/webm',
          etag: '"ok"',
        };
      },
    });
    assert.equal(confirmOk.ok, true);

    const voiceKey = `voice-notes/${randomUUID()}`;
    const [rev] = await tx
      .insert(reviews)
      .values({
        submissionId: validSub.submission.id,
        reviewerId: ctx.teacherX.id,
        reviewerRole: 'teacher',
        status: 'submitted',
        voiceNoteKey: voiceKey,
        derivationVersion: '2',
        submittedAt: new Date(),
      })
      .returning();

    // Valid CHECK combinations.
    await tx.insert(reviewItemAssessments).values([
      {
        reviewId: rev.id,
        targetItemId: madTarget.id,
        targetType: 'mad',
        perceivedHarakat: 4,
        state: 'assessed',
        verdict: 'ok',
        truthClass: 'clearly_ok',
      },
      {
        reviewId: rev.id,
        targetItemId: msTarget.id,
        targetType: 'makhraj_sifat',
        perceivedHarakat: null,
        state: 'assessed',
        verdict: 'ok',
        truthClass: 'not_scored',
      },
    ]);

    // Invalid CHECK combinations rejected by PostgreSQL.
    const extraTargetId = ctx.targets.find(
      (row) => row.role === 'reference',
    )?.id;
    assert.ok(extraTargetId);
    await expectDbConstraintError(
      tx,
      async (sp) =>
        sp.insert(reviewItemAssessments).values({
          reviewId: rev.id,
          targetItemId: extraTargetId,
          targetType: 'mad',
          perceivedHarakat: null,
          state: 'assessed',
          verdict: 'ok',
          truthClass: 'clearly_ok',
        }),
      /chk_ria_harakat_by_type_and_state/,
    );
    await expectDbConstraintError(
      tx,
      async (sp) =>
        sp.insert(reviewItemAssessments).values({
          reviewId: rev.id,
          targetItemId: extraTargetId,
          targetType: 'mad',
          perceivedHarakat: 2,
          state: 'unsure',
          verdict: 'unsure',
          truthClass: 'not_scored',
        }),
      /chk_ria_harakat_by_type_and_state/,
    );
    await expectDbConstraintError(
      tx,
      async (sp) =>
        sp.insert(reviewItemAssessments).values({
          reviewId: rev.id,
          targetItemId: extraTargetId,
          targetType: 'makhraj_sifat',
          perceivedHarakat: 2,
          state: 'assessed',
          verdict: 'ok',
          truthClass: 'not_scored',
        }),
      /chk_ria_harakat_by_type_and_state/,
    );

    await tx.insert(reviewSessionChecks).values({
      reviewId: rev.id,
      checkCode: 'muttasil_consistency',
      derivedVerdict: 'not_applicable',
    });
    await tx.insert(reviewManualNotes).values({
      reviewId: rev.id,
      timestampMs: 500,
      category: 'mad',
      noteText: 'Synthetic note',
    });
    await tx.insert(adminReviewCorrectionLogs).values({
      reviewId: rev.id,
      operator: 'ops-test',
      reason: 'test correction',
      beforeJson: { verdict: 'ok' },
      afterJson: { verdict: 'ok' },
    });

    const [exportLog] = await tx
      .insert(researchExportLogs)
      .values({
        exportedBy: ctx.teacherX.id,
        purpose: 'cascade-test',
        itemCount: 1,
      })
      .returning();
    const [exportItem] = await tx
      .insert(researchExportItems)
      .values({
        exportId: exportLog.id,
        submissionId: validSub.submission.id,
      })
      .returning();

    // 3. Hard delete with simulated R2 failure, then recovery via purgeStorageOutbox.
    await hardDeleteSubmission(tx, {
      submissionId: validSub.submission.id,
      reason: 'test_hard_delete',
      deleteObject: async () => {
        await Promise.resolve();
        throw new Error('R2 temporary outage');
      },
    });

    assert.equal(
      (await tx.select().from(reviews).where(eq(reviews.id, rev.id))).length,
      0,
    );
    const [preservedExport] = await tx
      .select()
      .from(researchExportItems)
      .where(eq(researchExportItems.id, exportItem.id));
    assert.equal(preservedExport?.exportFileRef, exportItem.exportFileRef);
    assert.equal(preservedExport?.submissionId, null);

    const outboxAfterFail = await tx
      .select()
      .from(storageDeletionOutbox)
      .where(
        inArray(storageDeletionOutbox.objectKey, [
          validSub.submission.audioKey,
          voiceKey,
        ]),
      );
    assert.equal(outboxAfterFail.length, 2);
    for (const row of outboxAfterFail) {
      assert.equal(row.attempts, 1);
      assert.match(row.lastError ?? '', /R2 temporary outage/);
      assert.equal(row.deletedAt, null);
    }

    const recovered = await purgeStorageOutbox(tx, {
      deleteObject: async () => {
        await Promise.resolve();
      },
      now: new Date(),
    });
    assert.ok(recovered.deletedObjects >= 2);

    // 4. drafts:purge removes >7-day drafts and >1-hour stuck uploading submissions.
    const now = new Date('2026-12-21T12:00:00Z');
    const oldUpload = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm',
      presignPut: fakePresignPut,
    });
    await tx
      .update(submissions)
      .set({ createdAt: new Date(now.getTime() - 2 * 3_600_000) })
      .where(eq(submissions.id, oldUpload.submission.id));

    const freshSub = await createSubmission(tx, {
      actorUserId: ctx.studentA.id,
      assignmentId: ctx.assignmentX.id,
      mimeType: 'audio/webm',
      presignPut: fakePresignPut,
    });
    await confirmUpload(tx, {
      actorUserId: ctx.studentA.id,
      submissionId: freshSub.submission.id,
      headObject: async () => {
        await Promise.resolve();
        return {
          exists: true,
          contentLength: 512,
          contentType: 'audio/webm',
          etag: '"f"',
        };
      },
    });
    const staleDraftVoiceKey = `voice-notes/${randomUUID()}`;
    const [staleDraft] = await tx
      .insert(reviews)
      .values({
        submissionId: freshSub.submission.id,
        reviewerId: ctx.teacherX.id,
        reviewerRole: 'teacher',
        status: 'draft',
        voiceNoteKey: staleDraftVoiceKey,
        derivationVersion: '2',
        createdAt: new Date(now.getTime() - 8 * 86_400_000),
      })
      .returning();

    const purgedDraftKeys: string[] = [];
    const draftSummary = await purgeExpiredDraftsAndUploads(tx, {
      now,
      deleteObject: async (k) => {
        await Promise.resolve();
        purgedDraftKeys.push(k);
      },
    });
    assert.equal(draftSummary.deletedDraftReviews, 1);
    assert.equal(draftSummary.deletedStuckSubmissions, 1);
    assert.deepEqual(
      new Set(purgedDraftKeys),
      new Set([staleDraftVoiceKey, oldUpload.submission.audioKey]),
    );
    assert.equal(
      (await tx.select().from(reviews).where(eq(reviews.id, staleDraft.id)))
        .length,
      0,
    );

    // 5. Frozen pilot_verses reject edits via both seed loader and DB triggers.
    await tx
      .update(pilotVerses)
      .set({ frozenAt: new Date() })
      .where(eq(pilotVerses.id, ctx.verse.id));

    await assert.rejects(
      () => seedPilotTargets(tx, makeSyntheticPilotTargets(ctx.verse.verseKey)),
      /frozen pilot_verse/,
    );
    await expectDbConstraintError(
      tx,
      async (sp) =>
        sp
          .update(pilotVerses)
          .set({ surahName: 'Tampered' })
          .where(eq(pilotVerses.id, ctx.verse.id)),
      /Cannot UPDATE frozen pilot_verse/,
    );
    await expectDbConstraintError(
      tx,
      async (sp) =>
        sp
          .update(pilotVerseTargets)
          .set({ label: 'Tampered' })
          .where(eq(pilotVerseTargets.id, madTarget.id)),
      /Cannot UPDATE pilot_verse_target for frozen pilot_verse/,
    );
  });
});
