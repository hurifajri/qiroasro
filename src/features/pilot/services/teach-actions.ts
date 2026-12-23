'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import {
  array,
  literal,
  minLength,
  object,
  pipe,
  safeParse,
  string,
  trim,
  uuid,
} from 'valibot';

import { auth } from '@/lib/auth';
import { ConsentDraftInProductionError } from '@/lib/consent-registry';
import { db } from '@/lib/db';

import type { ClassReadingProfile } from '../schemas/class-profile';
import { createClass, updateClassReadingProfile } from './classes';
import { recordConsent } from './consents';
import {
  AuthenticationError,
  AuthorizationError,
  ConsentRequiredError,
  NotFoundError,
  ValidationError,
} from './errors';
import {
  createAssignment,
  submitReview,
  type SubmitReviewInput,
} from './reviews';
import type { ActionResult } from './student-actions';
import { markOfflineCopyDeleted } from './tier2-export-queries';

async function getAuthenticatedUserId(): Promise<string> {
  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    throw new AuthenticationError();
  }
  return session.user.id;
}

function mapActionError(error: unknown): string {
  if (
    error instanceof AuthenticationError ||
    error instanceof AuthorizationError ||
    error instanceof ConsentRequiredError ||
    error instanceof ConsentDraftInProductionError ||
    error instanceof NotFoundError ||
    error instanceof ValidationError
  ) {
    return error.message;
  }
  return 'Unexpected error. Please try again.';
}

const GrantTeacherTermsSchema = object({
  accepted: literal(true),
  locale: pipe(string(), minLength(2)),
});

export async function grantTeacherTermsAction(
  input: Readonly<{ accepted: boolean; locale: string }>,
): Promise<ActionResult<{ granted: true }>> {
  const parsed = safeParse(GrantTeacherTermsSchema, input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Please accept the teacher/assessor pilot terms to continue.',
    };
  }

  try {
    const userId = await getAuthenticatedUserId();
    await recordConsent(db, {
      userId,
      consentType: 'teacher_pilot_terms',
      action: 'granted',
      locale: parsed.output.locale,
    });
    revalidatePath('/teach');
    return { ok: true, data: { granted: true } };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const CreateClassSchema = object({
  name: pipe(string(), trim(), minLength(1)),
});

export async function createClassAction(
  input: Readonly<{ name: string }>,
): Promise<ActionResult<{ id: string; name: string; inviteCode: string }>> {
  const parsed = safeParse(CreateClassSchema, input);
  if (!parsed.success) {
    return { ok: false, error: 'Class name is required.' };
  }

  try {
    const userId = await getAuthenticatedUserId();
    const created = await createClass(db, {
      actorUserId: userId,
      name: parsed.output.name,
    });
    revalidatePath('/teach');
    return {
      ok: true,
      data: {
        id: created.id,
        name: created.name,
        inviteCode: created.inviteCode,
      },
    };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const CreateAssignmentSchema = object({
  classId: pipe(string(), uuid()),
  pilotVerseId: pipe(string(), uuid()),
  title: pipe(string(), trim(), minLength(1)),
});

export async function createAssignmentAction(
  input: Readonly<{ classId: string; pilotVerseId: string; title: string }>,
): Promise<ActionResult<{ id: string; title: string }>> {
  const parsed = safeParse(CreateAssignmentSchema, input);
  if (!parsed.success) {
    return { ok: false, error: 'Class, verse, and title are required.' };
  }

  try {
    const userId = await getAuthenticatedUserId();
    const created = await createAssignment(db, {
      actorUserId: userId,
      classId: parsed.output.classId,
      pilotVerseId: parsed.output.pilotVerseId,
      title: parsed.output.title,
    });
    revalidatePath('/teach');
    return { ok: true, data: { id: created.id, title: created.title } };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const UpdateProfileMetaSchema = object({
  classId: pipe(string(), uuid()),
});

export async function updateClassReadingProfileAction(
  input: Readonly<{ classId: string; profile: ClassReadingProfile }>,
): Promise<ActionResult<ClassReadingProfile>> {
  const parsedMeta = safeParse(UpdateProfileMetaSchema, {
    classId: input.classId,
  });
  if (!parsedMeta.success) {
    return { ok: false, error: 'Invalid class ID.' };
  }

  try {
    const userId = await getAuthenticatedUserId();
    const updated = await updateClassReadingProfile(db, {
      actorUserId: userId,
      classId: parsedMeta.output.classId,
      profile: input.profile,
    });
    revalidatePath(`/teach/classes/${parsedMeta.output.classId}/profile`);
    return { ok: true, data: updated };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

export async function submitReviewAction(input: SubmitReviewInput): Promise<
  ActionResult<{
    reviewId: string;
    reviewDurationSec: number;
    durationCapped: boolean;
  }>
> {
  try {
    const userId = await getAuthenticatedUserId();
    const result = await submitReview(db, userId, input);
    revalidatePath('/teach');
    revalidatePath(`/teach/review/${input.submissionId}`);
    revalidatePath('/classes');
    return {
      ok: true,
      data: {
        reviewId: result.reviewId,
        reviewDurationSec: result.reviewDurationSec,
        durationCapped: result.durationCapped,
      },
    };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const MarkOfflineDeletionsSchema = object({
  exportItemIds: pipe(array(pipe(string(), uuid())), minLength(1)),
});

export async function markOfflineDeletionsDoneAction(
  input: Readonly<{ exportItemIds: readonly string[] }>,
): Promise<ActionResult<{ updatedCount: number }>> {
  const parsed = safeParse(MarkOfflineDeletionsSchema, input);
  if (!parsed.success) {
    return { ok: false, error: 'Select at least one offline export item.' };
  }

  try {
    const userId = await getAuthenticatedUserId();
    const { requirePilotAdmin } = await import('./auth-guards');
    await requirePilotAdmin(db, userId);
    const updatedCount = await markOfflineCopyDeleted(
      db,
      parsed.output.exportItemIds,
    );
    revalidatePath('/teach/admin/exports');
    return { ok: true, data: { updatedCount } };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}
