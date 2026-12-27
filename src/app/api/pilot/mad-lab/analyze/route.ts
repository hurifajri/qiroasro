import { NextResponse } from 'next/server';
import {
  optional,
  picklist,
  pipe,
  safeParse,
  strictObject,
  string,
  uuid,
} from 'valibot';

import { analyzeAndPersistMadSession } from '@/features/mad-lab/services/mad-lab';
import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from '@/features/pilot/services/errors';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

const AnalyzeFormSchema = strictObject({
  pilotVerseId: pipe(string(), uuid()),
  baselineMethod: optional(picklist(['auto_clip', 'auto_local']), 'auto_clip'),
  mode: optional(picklist(['guided_pace', 'free_ai']), 'free_ai'),
});

function errorStatus(error: unknown): number {
  if (error instanceof AuthenticationError) return 401;
  if (error instanceof AuthorizationError) return 403;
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

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Invalid multipart/form-data payload.' },
      { status: 400 },
    );
  }

  const audioField = form.get('audio');
  if (!(audioField instanceof Blob)) {
    return NextResponse.json(
      { error: 'Missing required audio WAV file field.' },
      { status: 400 },
    );
  }

  const rawVerseId = form.get('pilotVerseId');
  const rawBaseline = form.get('baselineMethod');
  const rawMode = form.get('mode');
  const parsed = safeParse(AnalyzeFormSchema, {
    pilotVerseId: typeof rawVerseId === 'string' ? rawVerseId : '',
    baselineMethod:
      typeof rawBaseline === 'string' && rawBaseline.length > 0
        ? rawBaseline
        : undefined,
    mode:
      typeof rawMode === 'string' && rawMode.length > 0 ? rawMode : undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.issues[0]?.message ?? 'Invalid analysis request.' },
      { status: 400 },
    );
  }

  try {
    const arrayBuffer = await audioField.arrayBuffer();
    const detail = await analyzeAndPersistMadSession(db, {
      userId: session.user.id,
      pilotVerseId: parsed.output.pilotVerseId,
      wavBytes: new Uint8Array(arrayBuffer),
      baselineMethod: parsed.output.baselineMethod,
      mode: parsed.output.mode,
    });

    return NextResponse.json(detail, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    const status = errorStatus(error);
    const message =
      error instanceof Error ? error.message : 'Unable to analyze recording.';
    return NextResponse.json({ error: message }, { status });
  }
}
