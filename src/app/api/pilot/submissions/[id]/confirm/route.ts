import { NextResponse } from 'next/server';
import { pipe, safeParse, string, uuid } from 'valibot';

import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from '@/features/pilot/services/errors';
import { confirmUpload } from '@/features/pilot/services/submissions';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

const IdSchema = pipe(string(), uuid());

type RouteContext = Readonly<{
  params: Promise<{ id: string }>;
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

  const { id } = await context.params;
  const parsedId = safeParse(IdSchema, id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'Invalid submission ID.' },
      { status: 400 },
    );
  }

  try {
    const result = await confirmUpload(db, {
      actorUserId: session.user.id,
      submissionId: parsedId.output,
    });
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { ok: true, submission: result.submission },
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
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: 'Unable to confirm upload.' },
      { status: 500 },
    );
  }
}
