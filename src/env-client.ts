import { createEnv } from '@t3-oss/env-nextjs';
import { minLength, pipe, string, url } from 'valibot';

export const clientEnv = createEnv({
  client: {
    NEXT_PUBLIC_APP_NAME: pipe(string(), minLength(1)),
    NEXT_PUBLIC_APP_URL: pipe(string(), url(), minLength(1)),
  },
  runtimeEnv: {
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  },
});
