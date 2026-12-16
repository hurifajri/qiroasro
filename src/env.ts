import { createEnv } from '@t3-oss/env-nextjs';
import { minLength, pipe, string } from 'valibot';

import { clientEnv } from './env-client';

export const env = createEnv({
  extends: [clientEnv],
  server: {
    BETTER_AUTH_SECRET: pipe(string(), minLength(1)),
    DATABASE_URL: pipe(string(), minLength(1)),
    DATABASE_URL_DIRECT: pipe(string(), minLength(1)),
    GOOGLE_CLIENT_ID: pipe(string(), minLength(1)),
    GOOGLE_CLIENT_SECRET: pipe(string(), minLength(1)),
  },
  runtimeEnv: {
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_DIRECT: process.env.DATABASE_URL_DIRECT,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  },
});
