import { createEnv } from '@t3-oss/env-nextjs';
import {
  integer,
  maxValue,
  minLength,
  minValue,
  number,
  optional,
  picklist,
  pipe,
  string,
  transform,
  url,
} from 'valibot';

import { clientEnv } from './env-client';

function intEnvSchema(defaultValue: number, min: number, max?: number) {
  const numericChecks =
    max !== undefined
      ? pipe(number(), integer(), minValue(min), maxValue(max))
      : pipe(number(), integer(), minValue(min));

  return optional(
    pipe(
      string(),
      transform((value) => Number(value)),
      numericChecks,
    ),
    String(defaultValue),
  );
}

export const env = createEnv({
  extends: [clientEnv],
  emptyStringAsUndefined: true,
  server: {
    BETTER_AUTH_SECRET: pipe(string(), minLength(1)),
    DATABASE_URL: pipe(string(), minLength(1)),
    DATABASE_URL_DIRECT: pipe(string(), minLength(1)),
    GOOGLE_CLIENT_ID: pipe(string(), minLength(1)),
    GOOGLE_CLIENT_SECRET: pipe(string(), minLength(1)),
    S3_ENDPOINT: optional(pipe(string(), url(), minLength(1))),
    S3_REGION: optional(pipe(string(), minLength(1)), 'auto'),
    S3_BUCKET: optional(pipe(string(), minLength(1))),
    S3_ACCESS_KEY_ID: optional(pipe(string(), minLength(1))),
    S3_SECRET_ACCESS_KEY: optional(pipe(string(), minLength(1))),
    S3_FORCE_PATH_STYLE: optional(
      pipe(
        picklist(['true', 'false']),
        transform((value) => value === 'true'),
      ),
      'false',
    ),
    MAX_AUDIO_BYTES: intEnvSchema(5_242_880, 1024),
    PRESIGNED_GET_TTL_SEC: intEnvSchema(600, 1, 900),
    PRESIGNED_PUT_TTL_SEC: intEnvSchema(600, 1, 900),
    ASSESSOR_SAMPLE_PERCENT: intEnvSchema(30, 0, 100),
    CONSENT_EVIDENCE_RETENTION_DAYS: intEnvSchema(730, 1),
    PILOT_ADMIN_EMAILS: optional(string()),
    MAD_API_URL: optional(pipe(string(), url(), minLength(1))),
    MAD_API_TOKEN: optional(pipe(string(), minLength(1))),
  },
  runtimeEnv: {
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_DIRECT: process.env.DATABASE_URL_DIRECT,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_REGION: process.env.S3_REGION,
    S3_BUCKET: process.env.S3_BUCKET,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
    MAX_AUDIO_BYTES: process.env.MAX_AUDIO_BYTES,
    PRESIGNED_GET_TTL_SEC: process.env.PRESIGNED_GET_TTL_SEC,
    PRESIGNED_PUT_TTL_SEC: process.env.PRESIGNED_PUT_TTL_SEC,
    ASSESSOR_SAMPLE_PERCENT: process.env.ASSESSOR_SAMPLE_PERCENT,
    CONSENT_EVIDENCE_RETENTION_DAYS:
      process.env.CONSENT_EVIDENCE_RETENTION_DAYS,
    PILOT_ADMIN_EMAILS: process.env.PILOT_ADMIN_EMAILS,
    MAD_API_URL: process.env.MAD_API_URL,
    MAD_API_TOKEN: process.env.MAD_API_TOKEN,
  },
});
