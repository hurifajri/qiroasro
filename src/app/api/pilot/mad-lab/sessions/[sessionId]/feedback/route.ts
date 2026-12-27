import { NextResponse } from 'next/server';
import {
  boolean,
  integer,
  maxLength,
  maxValue,
  minLength,
  minValue,
  nullable,
  number,
  optional,
  pipe,
  safeParse,
  strictObject,
  string,
  uuid,
} from 'valibot';

import { upsertMadLabFeedback } from '@/features/mad-lab/services/mad-lab';
import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from '@/features/pilot/services/errors';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

const SessionIdSchema = pipe(string(), uuid());

const FeedbackBodySchema = strictObject({
  targetKey: pipe(string(), minLength(1), maxLength(120)),
  agreesWithAi: boolean(),
  teacherPerceivedHarakat: optional(
    nullable(pipe(number(), integer(), minValue(1), maxValue(7))),
    null,
  ),
  note: optional(nullable(pipe(string(), maxLength(500))), null),
});

type RouteContext = Readonly<{
  params: Promise<{ sessionId: string }>;
}>;

function errorStatus(error: unknown): number {
  if (error instanceof AuthenticationError) return 401;
  if (error instanceof AuthorizationError) return 403;
  if (error instanceof NotFoundError) return 404;
  if (error instanceof ValidationError) return 400;
  return 500;
}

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

  const { sessionId } = await context.params;
  const parsedId = safeParse(SessionIdSchema, sessionId);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid sessionId.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = safeParse(FeedbackBodySchema, body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.issues[0]?.message ?? 'Invalid feedback payload.' },
      { status: 400 },
    );
  }

  try {
    const saved = await upsertMadLabFeedback(db, {
      userId: session.user.id,
      sessionId: parsedId.output,
      targetKey: parsed.output.targetKey,
      agreesWithAi: parsed.output.agreesWithAi,
      teacherPerceivedHarakat: parsed.output.teacherPerceivedHarakat,
      note: parsed.output.note,
    });
    return NextResponse.json(saved, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    const status = errorStatus(error);
    const message =
      status < 500 && error instanceof Error
        ? error.message
        : 'Unable to save feedback.';
    return NextResponse.json({ error: message }, { status });
  }
}
