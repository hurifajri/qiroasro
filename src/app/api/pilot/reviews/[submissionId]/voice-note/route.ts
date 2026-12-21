import { NextResponse } from 'next/server';
import { minLength, object, pipe, safeParse, string, uuid } from 'valibot';

import {
  AuthenticationError,
  AuthorizationError,
  ConsentRequiredError,
  NotFoundError,
  ValidationError,
} from '@/features/pilot/services/errors';
import {
  createVoiceNoteDraftUpload,
  resolveAuthorizedVoiceNoteKey,
} from '@/features/pilot/services/reviews';
import { auth } from '@/lib/auth';
import { ConsentDraftInProductionError } from '@/lib/consent-registry';
import { db } from '@/lib/db';
import { createPresignedGetUrl, resolvePresignedGetTtl } from '@/lib/storage';

const IdSchema = pipe(string(), uuid());
const BodySchema = object({
  mimeType: pipe(string(), minLength(1)),
});

type RouteContext = Readonly<{
  params: Promise<{ submissionId: string }>;
}>;

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const session = await auth.api.getSession({
    headers: request.headers,
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 },
    );
  }

  const { submissionId } = await context.params;
  const parsedId = safeParse(IdSchema, submissionId);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'Invalid submission ID.' },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 },
    );
  }

  const parsedBody = safeParse(BodySchema, body);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: 'mimeType is required.' },
      { status: 400 },
    );
  }

  try {
    const result = await createVoiceNoteDraftUpload(db, {
      actorUserId: session.user.id,
      submissionId: parsedId.output,
      mimeType: parsedBody.output.mimeType,
    });
    return NextResponse.json(
      {
        reviewId: result.reviewId,
        uploadUrl: result.uploadUrl,
        expiresInSec: result.expiresInSec,
        mimeType: result.mimeType,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (
      error instanceof ConsentRequiredError ||
      error instanceof ConsentDraftInProductionError
    ) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: 'Unable to prepare voice note upload.' },
      { status: 500 },
    );
  }
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const session = await auth.api.getSession({
    headers: request.headers,
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 },
    );
  }

  const { submissionId } = await context.params;
  const parsedId = safeParse(IdSchema, submissionId);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'Invalid submission ID.' },
      { status: 400 },
    );
  }

  const urlObj = new URL(request.url);
  const roleParam = urlObj.searchParams.get('role');
  const reviewRole =
    roleParam === 'teacher' || roleParam === 'assessor' ? roleParam : undefined;

  try {
    const resolved = await resolveAuthorizedVoiceNoteKey(db, {
      actorUserId: session.user.id,
      submissionId: parsedId.output,
      reviewRole,
    });
    const expiresInSec = resolvePresignedGetTtl();
    const url = await createPresignedGetUrl({
      key: resolved.voiceNoteKey,
      expiresInSec,
    });
    return NextResponse.json(
      { url, expiresInSec, reviewerRole: resolved.reviewerRole },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return NextResponse.json(
      { error: 'Unable to issue voice note URL.' },
      { status: 500 },
    );
  }
}
