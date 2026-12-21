'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import {
  boolean,
  literal,
  minLength,
  object,
  pipe,
  safeParse,
  string,
} from 'valibot';

import { auth } from '@/lib/auth';
import { ConsentDraftInProductionError } from '@/lib/consent-registry';
import { db } from '@/lib/db';

import { deleteUserAccount } from './account-deletion';
import { joinClassByInviteCode } from './classes';
import { recordConsent, revokeTier1Consent } from './consents';
import {
  AuthenticationError,
  AuthorizationError,
  ConsentRequiredError,
  NotFoundError,
  ValidationError,
} from './errors';

export type ActionResult<T> =
  Readonly<{ ok: true; data: T }> | Readonly<{ ok: false; error: string }>;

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

const GrantConsentsInputSchema = object({
  adultConfirmed: literal(true),
  tier1Accepted: literal(true),
  tier2OptIn: boolean(),
  locale: pipe(string(), minLength(2)),
});

export async function grantStudentConsentsAction(
  input: Readonly<{
    adultConfirmed: boolean;
    tier1Accepted: boolean;
    tier2OptIn: boolean;
    locale: string;
  }>,
): Promise<ActionResult<{ granted: true }>> {
  const parsed = safeParse(GrantConsentsInputSchema, input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Please confirm you are 18+ and accept Tier 1 review consent.',
    };
  }

  try {
    const userId = await getAuthenticatedUserId();
    await recordConsent(db, {
      userId,
      consentType: 'adult_confirmation',
      action: 'granted',
      locale: parsed.output.locale,
    });
    await recordConsent(db, {
      userId,
      consentType: 'student_tier1_review',
      action: 'granted',
      locale: parsed.output.locale,
    });
    if (parsed.output.tier2OptIn) {
      await recordConsent(db, {
        userId,
        consentType: 'student_tier2_ai_research',
        action: 'granted',
        locale: parsed.output.locale,
      });
    }
    revalidatePath('/classes');
    return { ok: true, data: { granted: true } };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const ToggleTier2InputSchema = object({
  enabled: boolean(),
  locale: pipe(string(), minLength(2)),
});

export async function toggleTier2ConsentAction(
  input: Readonly<{ enabled: boolean; locale: string }>,
): Promise<ActionResult<{ enabled: boolean }>> {
  const parsed = safeParse(ToggleTier2InputSchema, input);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid consent toggle input.' };
  }

  try {
    const userId = await getAuthenticatedUserId();
    await recordConsent(db, {
      userId,
      consentType: 'student_tier2_ai_research',
      action: parsed.output.enabled ? 'granted' : 'revoked',
      locale: parsed.output.locale,
    });
    revalidatePath('/classes');
    return { ok: true, data: { enabled: parsed.output.enabled } };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const RevokeTier1InputSchema = object({
  confirmed: literal(true),
  locale: pipe(string(), minLength(2)),
});

export async function revokeTier1ConsentAction(
  input: Readonly<{ confirmed: boolean; locale: string }>,
): Promise<ActionResult<{ deletedSubmissions: number }>> {
  const parsed = safeParse(RevokeTier1InputSchema, input);
  if (!parsed.success) {
    return { ok: false, error: 'Please confirm revocation to proceed.' };
  }

  try {
    const userId = await getAuthenticatedUserId();
    const result = await revokeTier1Consent(db, {
      userId,
      locale: parsed.output.locale,
    });
    revalidatePath('/classes');
    return {
      ok: true,
      data: { deletedSubmissions: result.deletedSubmissions },
    };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const JoinClassInputSchema = object({
  inviteCode: pipe(string(), minLength(1)),
});

export async function joinClassAction(
  input: Readonly<{ inviteCode: string }>,
): Promise<ActionResult<{ classId: string; name: string }>> {
  const parsed = safeParse(JoinClassInputSchema, input);
  if (!parsed.success) {
    return { ok: false, error: 'Please enter a valid invite code.' };
  }

  try {
    const userId = await getAuthenticatedUserId();
    const joined = await joinClassByInviteCode(db, {
      actorUserId: userId,
      inviteCode: parsed.output.inviteCode,
    });
    revalidatePath('/classes');
    return { ok: true, data: joined };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}

const DeleteAccountInputSchema = object({
  confirmationText: literal('DELETE'),
});

export async function deleteStudentAccountAction(
  input: Readonly<{ confirmationText: string }>,
): Promise<ActionResult<{ deleted: true }>> {
  const parsed = safeParse(DeleteAccountInputSchema, input);
  if (!parsed.success) {
    return { ok: false, error: 'Please type DELETE exactly to confirm.' };
  }

  try {
    const requestHeaders = await headers();
    const userId = await getAuthenticatedUserId();
    await deleteUserAccount(db, { userId });
    await auth.api.signOut({ headers: requestHeaders });
    return { ok: true, data: { deleted: true } };
  } catch (error: unknown) {
    unstable_rethrow(error);
    return { ok: false, error: mapActionError(error) };
  }
}
