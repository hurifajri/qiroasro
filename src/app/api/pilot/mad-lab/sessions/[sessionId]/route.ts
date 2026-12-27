import { NextResponse } from 'next/server';
import { pipe, safeParse, string, uuid } from 'valibot';

import {
  deleteMadLabSession,
  getMadLabSessionDetail,
} from '@/features/mad-lab/services/mad-lab';
import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
} from '@/features/pilot/services/errors';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

const SessionIdSchema = pipe(string(), uuid());

type RouteContext = Readonly<{
  params: Promise<{ sessionId: string }>;
}>;

function errorStatus(error: unknown): number {
  if (error instanceof AuthenticationError) return 401;
  if (error instanceof AuthorizationError) return 403;
  if (error instanceof NotFoundError) return 404;
  return 500;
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

  const { sessionId } = await context.params;
  const parsedId = safeParse(SessionIdSchema, sessionId);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid sessionId.' }, { status: 400 });
  }

  try {
    const detail = await getMadLabSessionDetail(db, {
      userId: session.user.id,
      sessionId: parsedId.output,
    });
    return NextResponse.json(detail, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    const status = errorStatus(error);
    const message =
      status < 500 && error instanceof Error
        ? error.message
        : 'Unable to load Mad Lab session.';
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(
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

  const { sessionId } = await context.params;
  const parsedId = safeParse(SessionIdSchema, sessionId);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid sessionId.' }, { status: 400 });
  }

  try {
    const result = await deleteMadLabSession(db, {
      userId: session.user.id,
      sessionId: parsedId.output,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    const status = errorStatus(error);
    const message =
      status < 500 && error instanceof Error
        ? error.message
        : 'Unable to delete Mad Lab session.';
    return NextResponse.json({ error: message }, { status });
  }
}
