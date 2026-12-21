import { NextResponse } from 'next/server';
import {
  integer,
  minLength,
  minValue,
  nullable,
  number,
  object,
  optional,
  pipe,
  safeParse,
  string,
  uuid,
} from 'valibot';

import { env } from '@/env';
import {
  AuthenticationError,
  AuthorizationError,
  ConsentRequiredError,
  NotFoundError,
  ValidationError,
} from '@/features/pilot/services/errors';
import { createSubmission } from '@/features/pilot/services/submissions';
import { auth } from '@/lib/auth';
import { ConsentDraftInProductionError } from '@/lib/consent-registry';
import { db } from '@/lib/db';

const CreateSubmissionBodySchema = object({
  assignmentId: pipe(string(), uuid()),
  mimeType: pipe(string(), minLength(1)),
  durationMs: optional(nullable(pipe(number(), integer(), minValue(0)))),
});

function errorStatus(error: unknown): number {
  if (error instanceof AuthenticationError) return 401;
  if (error instanceof AuthorizationError) return 403;
  if (error instanceof ConsentRequiredError) return 403;
  if (error instanceof ConsentDraftInProductionError) return 503;
  if (error instanceof NotFoundError) return 404;
  if (error instanceof ValidationError) return 400;
  return 500;
}

export async function POST(request: Request): Promise<NextResponse> {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = safeParse(CreateSubmissionBodySchema, body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.issues[0]?.message ?? 'Invalid submission payload.' },
      { status: 400 },
    );
  }

  try {
    const result = await createSubmission(db, {
      actorUserId: session.user.id,
      assignmentId: parsed.output.assignmentId,
      mimeType: parsed.output.mimeType,
      durationMs: parsed.output.durationMs ?? null,
    });

    return NextResponse.json(
      {
        submissionId: result.submission.id,
        uploadUrl: result.uploadUrl,
        mimeType: result.submission.mimeType,
        maxAudioBytes: env.MAX_AUDIO_BYTES,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    const status = errorStatus(error);
    const message =
      status < 500 && error instanceof Error
        ? error.message
        : 'Unable to create submission.';
    return NextResponse.json({ error: message }, { status });
  }
}
