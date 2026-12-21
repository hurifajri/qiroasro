import { NextResponse } from 'next/server';
import { pipe, safeParse, string, uuid } from 'valibot';

import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
} from '@/features/pilot/services/errors';
import { getSubmissionForActor } from '@/features/pilot/services/submissions';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { createPresignedGetUrl, resolvePresignedGetTtl } from '@/lib/storage';

const IdSchema = pipe(string(), uuid());

type RouteContext = Readonly<{
  params: Promise<{ id: string }>;
}>;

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

  const { id } = await context.params;
  const parsedId = safeParse(IdSchema, id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'Invalid submission ID.' },
      { status: 400 },
    );
  }

  try {
    const sub = await getSubmissionForActor(db, {
      actorUserId: session.user.id,
      submissionId: parsedId.output,
    });
    const expiresInSec = resolvePresignedGetTtl();
    const url = await createPresignedGetUrl({
      key: sub.audioKey,
      expiresInSec,
    });

    return NextResponse.json(
      { url, expiresInSec, mimeType: sub.mimeType },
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
      { error: 'Unable to issue audio URL.' },
      { status: 500 },
    );
  }
}
