# Database Migrations (Baseline-First Policy)

Phase 1 transitions the database schema from `drizzle-kit push` to versioned, additive SQL migrations under `drizzle/`. **Never run `pnpm db:push` against Neon `production` / `main`.**

---

## 1. Migration Sequence

| File                                                | Purpose                                                                               |
| :-------------------------------------------------- | :------------------------------------------------------------------------------------ |
| `drizzle/0000_baseline_existing_schema.sql`         | Baseline snapshot of the 34 pre-Phase-1 tables                                        |
| `drizzle/0001_phase1_assessment_and_privacy.sql`    | Additive `user.role`, `user.deleted_at`, and 16 Phase 1 tables/enums/constraints      |
| `drizzle/0002_phase1_views_and_freeze_triggers.sql` | Custom SQL for `pending_offline_deletions` view and `frozen_at` immutability triggers |

Always run migrations with `DATABASE_URL_DIRECT` (session pooler / unpooled port 5432), configured in `drizzle.config.ts`.

---

## 2. Empirical Baseline Row (Derived from Empty Throwaway DB)

`drizzle/0000_baseline_existing_schema.sql` was executed from scratch on an empty throwaway database (`qiroasro_test` on Neon branch `test-phase1`), producing this exact `drizzle.__drizzle_migrations` entry:

- `hash`: `9666f41348b5a71ad0aa567d47037109440a81f8247ffc79247d2664309f6e94`
- `created_at`: `1797867553541`

---

## 3. Recording Baseline on an Existing Database (Rehearsed on `dev-phase1`)

Before running `pnpm db:migrate` for the first time on Neon `production` (which already contains the 34 baseline tables), record the baseline row **without executing `0000_baseline_existing_schema.sql`**:

```sql
CREATE SCHEMA IF NOT EXISTS "drizzle";
CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
  id SERIAL PRIMARY KEY,
  hash text NOT NULL,
  created_at bigint
);

INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
SELECT
  '9666f41348b5a71ad0aa567d47037109440a81f8247ffc79247d2664309f6e94',
  1797867553541
WHERE NOT EXISTS (
  SELECT 1
  FROM "drizzle"."__drizzle_migrations"
  WHERE "hash" = '9666f41348b5a71ad0aa567d47037109440a81f8247ffc79247d2664309f6e94'
);
```

Then apply additive Phase 1 migrations:

```bash
pnpm db:migrate
```

And confirm zero schema drift:

```bash
pnpm db:generate
# Expected: "No schema changes, nothing to migrate"
```

---

## 4. Test Database Setup (`qiroasro_test`)

Step 2 integration tests require `TEST_DATABASE_URL` / `TEST_DATABASE_URL_DIRECT` to point to a database whose name ends in `_test` (never `DATABASE_URL` or `neondb`). The `qiroasro_test` database on Neon branch `test-phase1` has already been created and migrated with `0000`, `0001`, and `0002` (50 tables, `pending_offline_deletions` view, and freeze triggers).
