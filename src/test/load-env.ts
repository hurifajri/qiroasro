import { config } from 'dotenv';

// Load env files before any test module imports `@/env`.
config({ path: '.env.local' });
config({ path: '.env.development' });
config({ path: '.env' });
