import { and, eq } from 'drizzle-orm';
import {
  integer,
  minLength,
  nullable,
  number,
  object,
  picklist,
  pipe,
  safeParse,
  string,
  trim,
  uuid,
} from 'valibot';

import {
  adminReviewCorrectionLogs,
  type ClassProfileSnapshot,
  pilotVerseTargets,
  reviewItemAssessments,
  reviews,
  reviewSessionChecks,
} from '@/db/phase1-schema';
import type { DbExecutor } from '@/lib/db';
import {
  evaluateItem,
  evaluateSessionChecks,
  type SessionCheckCode,
  type SessionCheckVerdict,
} from '@/lib/tajwid-eval';

import { NotFoundError, ValidationError } from './errors';
import { getProfileValueForRule } from './reviews';

const EMPTY_PROFILE: ClassProfileSnapshot = {
  profileMuttasilHarakat: null,
  profileMunfasilHarakat: null,
  profileAridHarakat: null,
  profileLayyinHarakat: null,
};

export const AdminCorrectionInputSchema = object({
  reviewId: pipe(string(), uuid()),
  targetItemId: pipe(string(), uuid()),
  operator: pipe(string(), trim(), minLength(1)),
  reason: pipe(string(), trim(), minLength(1)),
  state: picklist(['assessed', 'unsure', 'not_assessed'] as const),
  perceivedHarakat: nullable(pipe(number(), integer())),
  makhrajSifatVerdict: nullable(
    picklist(['ok', 'makhraj_error', 'sifat_error'] as const),
  ),
});

export type AdminCorrectionResult = Readonly<{
  logId: string;
  reviewId: string;
  targetItemId: string;
  before: Readonly<Record<string, unknown>>;
  after: Readonly<Record<string, unknown>>;
}>;

/**
 * Audited admin correction for a single target assessment inside a submitted review.
 * - Stores strictly verdict fields in `before_json` / `after_json` (zero PII).
 * - Requires non-empty `operator` and `reason`.
 * - Recomputes `review_session_checks` atomically in the same transaction.
 */
export async function applyAdminReviewCorrection(
  database: DbExecutor,
  rawInput: unknown,
): Promise<AdminCorrectionResult> {
  const parsed = safeParse(AdminCorrectionInputSchema, rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.issues[0]?.message ?? 'Invalid admin correction input.',
    );
  }
  const input = parsed.output;

  return database.transaction(async (tx) => {
    const [review] = await tx
      .select({
        id: reviews.id,
        status: reviews.status,
        profileSnapshotJson: reviews.profileSnapshotJson,
      })
      .from(reviews)
      .where(eq(reviews.id, input.reviewId))
      .limit(1);

    if (!review) {
      throw new NotFoundError('Review not found.');
    }
    if (review.status !== 'submitted') {
      throw new ValidationError(
        'Only submitted reviews can be corrected via admin audit log.',
      );
    }

    const [existingItem] = await tx
      .select({
        id: reviewItemAssessments.id,
        targetItemId: reviewItemAssessments.targetItemId,
        targetType: reviewItemAssessments.targetType,
        perceivedHarakat: reviewItemAssessments.perceivedHarakat,
        state: reviewItemAssessments.state,
        verdict: reviewItemAssessments.verdict,
        truthClass: reviewItemAssessments.truthClass,
        differsFromProfile: reviewItemAssessments.differsFromProfile,
        ruleCode: pilotVerseTargets.ruleCode,
      })
      .from(reviewItemAssessments)
      .innerJoin(
        pilotVerseTargets,
        eq(pilotVerseTargets.id, reviewItemAssessments.targetItemId),
      )
      .where(
        and(
          eq(reviewItemAssessments.reviewId, review.id),
          eq(reviewItemAssessments.targetItemId, input.targetItemId),
        ),
      )
      .limit(1);

    if (!existingItem) {
      throw new NotFoundError('Target assessment row not found in review.');
    }

    const ruleCode = existingItem.ruleCode ?? '';
    const profileSnapshot = review.profileSnapshotJson ?? EMPTY_PROFILE;
    const perceivedHarakat =
      existingItem.targetType === 'mad' && input.state === 'assessed'
        ? input.perceivedHarakat
        : null;

    if (
      existingItem.targetType === 'mad' &&
      input.state === 'assessed' &&
      perceivedHarakat === null
    ) {
      throw new ValidationError(
        'Assessed mad target requires perceivedHarakat in 1..7.',
      );
    }

    const derived = evaluateItem({
      target_type: existingItem.targetType,
      rule_code: ruleCode,
      state: input.state,
      perceived_harakat: perceivedHarakat,
      profile_value:
        existingItem.targetType === 'mad'
          ? getProfileValueForRule(ruleCode, profileSnapshot)
          : null,
      reviewer_verdict:
        existingItem.targetType === 'makhraj_sifat' &&
        input.state === 'assessed'
          ? (input.makhrajSifatVerdict ?? 'ok')
          : null,
    });

    const beforeChecks = await tx
      .select({
        checkCode: reviewSessionChecks.checkCode,
        derivedVerdict: reviewSessionChecks.derivedVerdict,
      })
      .from(reviewSessionChecks)
      .where(eq(reviewSessionChecks.reviewId, review.id));

    await tx
      .update(reviewItemAssessments)
      .set({
        state: input.state,
        perceivedHarakat,
        verdict: derived.verdict,
        truthClass: derived.truth_class,
        differsFromProfile: derived.differs_from_profile,
      })
      .where(eq(reviewItemAssessments.id, existingItem.id));

    const allItems = await tx
      .select({
        ruleCode: pilotVerseTargets.ruleCode,
        state: reviewItemAssessments.state,
        perceivedHarakat: reviewItemAssessments.perceivedHarakat,
      })
      .from(reviewItemAssessments)
      .innerJoin(
        pilotVerseTargets,
        eq(pilotVerseTargets.id, reviewItemAssessments.targetItemId),
      )
      .where(eq(reviewItemAssessments.reviewId, review.id));

    const nextChecks = evaluateSessionChecks(
      allItems.map((item) => ({
        rule_code: item.ruleCode ?? '',
        state: item.state,
        perceived_harakat: item.perceivedHarakat,
      })),
    );

    await tx
      .delete(reviewSessionChecks)
      .where(eq(reviewSessionChecks.reviewId, review.id));

    const sessionEntries = Object.entries(nextChecks) as [
      SessionCheckCode,
      SessionCheckVerdict,
    ][];
    await tx.insert(reviewSessionChecks).values(
      sessionEntries.map(([checkCode, derivedVerdict]) => ({
        reviewId: review.id,
        checkCode,
        derivedVerdict,
      })),
    );

    // Strictly verdict fields only (zero PII, zero student/teacher identifiers)
    const beforeJson: Record<string, unknown> = {
      target_item_id: existingItem.targetItemId,
      target_type: existingItem.targetType,
      rule_code: ruleCode,
      state: existingItem.state,
      perceived_harakat: existingItem.perceivedHarakat,
      verdict: existingItem.verdict,
      truth_class: existingItem.truthClass,
      differs_from_profile: existingItem.differsFromProfile,
      session_checks: Object.fromEntries(
        beforeChecks.map((c) => [c.checkCode, c.derivedVerdict]),
      ),
    };

    const afterJson: Record<string, unknown> = {
      target_item_id: existingItem.targetItemId,
      target_type: existingItem.targetType,
      rule_code: ruleCode,
      state: input.state,
      perceived_harakat: perceivedHarakat,
      verdict: derived.verdict,
      truth_class: derived.truth_class,
      differs_from_profile: derived.differs_from_profile,
      session_checks: nextChecks,
    };

    const [logRow] = await tx
      .insert(adminReviewCorrectionLogs)
      .values({
        reviewId: review.id,
        operator: input.operator,
        reason: input.reason,
        beforeJson,
        afterJson,
      })
      .returning({ id: adminReviewCorrectionLogs.id });

    return {
      logId: logRow.id,
      reviewId: review.id,
      targetItemId: existingItem.targetItemId,
      before: beforeJson,
      after: afterJson,
    };
  });
}
