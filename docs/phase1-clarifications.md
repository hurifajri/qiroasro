# Phase 1 Implementation Clarifications (Addendum)

This document is an addendum to [phase_1_agent_handoff_final_locked.md](phase_1_agent_handoff_final_locked.md) (the main locked handoff remains unchanged). It records cross-repo parity decisions aligned with `qiroasro-phase0-benchmark/docs/phase0-clarifications.md` and repository-audit findings.

---

## 1. Closed `rule_code` Enum (45 Codes)

- Canonical contract: [rule_codes.json](../rule_codes.json), mirrored byte-for-byte with Phase 0 and exported from [src/lib/tajwid-rules.ts](../src/lib/tajwid-rules.ts).
- Exact membership:
  - 6 Mad rules: `mad_thabii`, `mad_wajib_muttasil`, `mad_jaiz_munfasil`, `mad_lazim`, `mad_arid_lissukun`, `mad_layyin`.
  - 17 _Makhraj khas_ codes: `makhraj_<slug>` matching [docs/sql/seed.articulations.sql](sql/seed.articulations.sql) verbatim (hyphens preserved, e.g. `makhraj_aqsha-halq`).
  - 22 _Sifat_ codes: `sifat_<slug>` matching [docs/sql/seed.traits.sql](sql/seed.traits.sql) verbatim.
- No colon (`:`) formats anywhere.
- `pilot_verse_targets.rule_code`: required (`NOT NULL`) for `role = 'assess'`, nullable (`null` or valid closed-enum code) for `role = 'reference'` (enforced by Valibot + DB CHECK constraint `chk_pvt_assess_requires_rule_code`).

## 2. Evaluation Vectors v2 & SHA-256 Pin

- Single-source engine: [src/lib/tajwid-eval.ts](../src/lib/tajwid-eval.ts) + CLI [src/lib/tajwid-eval-cli.ts](../src/lib/tajwid-eval-cli.ts).
- Pinned vectors file: [tajwid_eval_vectors.json](../tajwid_eval_vectors.json) and [tajwid_eval_vectors.sha256](../tajwid_eval_vectors.sha256).
- Exact cross-repo SHA-256 digest: `a5e9e069953db59a69b9095274724c71808e72d9129b49a5224c76dbbc85b761`.
- Regenerating vectors via `pnpm tajwid:vectors:generate` MUST keep exact parity with Phase 0's `scripts/tajwid_eval.py`; `.prettierignore` excludes pinned JSON contract files so `pnpm check` never alters their bytes.

## 3. Unicode Normalization & Anchor Offset Parity (`nfc-ccc-codepoint-v1`)

- Shared version string: `nfc-ccc-codepoint-v1`.
- TypeScript implementation: [src/lib/arabic-normalize.ts](../src/lib/arabic-normalize.ts) backed by [src/lib/unicode-bmp-ccc.ts](../src/lib/unicode-bmp-ccc.ts) (generated from Unicode 17.0.0 BMP combining classes, matching Python's `unicodedata.combining()`).
- Rules:
  1. Assert strictly Basic Multilingual Plane (BMP) code units (reject UTF-16 surrogates `0xD800..0xDFFF`, guaranteeing Python code-point indices == TS UTF-16 code-unit indices 1:1).
  2. Apply Unicode `NFC` (and re-assert BMP).
  3. Within each contiguous combining-mark run (`CCC > 0`), sort sub-runs sharing identical CCC by ascending code point.
- `normalized_sha256` is the lowercase hex SHA-256 digest of UTF-8 bytes of `arabic_text_normalized`.

## 4. `pilot_targets.json` Contract

- JSON Schema: [pilot_targets.schema.json](../pilot_targets.schema.json) (byte-identical to Phase 0).
- Loader & validator: [src/lib/pilot-targets.ts](../src/lib/pilot-targets.ts) + CLI [src/db/seed-pilot-targets.ts](../src/db/seed-pilot-targets.ts) (`pnpm pilot:validate` / `pnpm pilot:seed`).
- Quranic Arabic text is NEVER typed or LLM-generated; unit tests use strictly synthetic non-Quranic fixtures.
- Once teacher-verified `pilot_targets.json` and `pilot_targets.sha256` are added, pin identical copies in both Phase 0 and Phase 1.

## 5. Better Auth Singular Tables & `user_profiles` PII Scrub

- Better Auth PostgreSQL tables in this repo are **singular**: `user`, `session`, `account`, `verification` (not plural `users`/`accounts`/`verifications`). All Phase 1 foreign keys reference `user.id`.
- `user_profiles` stores copies of PII (`username`, `display_name`, `email`) with `ON DELETE CASCADE` on `user.id`. Because account **tombstoning** updates `user` without deleting the row, Step 2's account deletion transaction MUST also delete/scrub the corresponding `user_profiles` (and `user_follows`) rows in the same DB transaction so no PII remains.

## 6. Public `/reference` Routes

- Decision: `/reference`, `/reference/letters`, `/reference/[slug]`, and the upcoming `/reference/mad` will be **public routes** (moved out of `PRIVATE_ROUTES` into `PUBLIC_ROUTES` in `src/lib/routes.ts` when Step 5 wires `/reference/mad` and moves the route group to `(public)`).

## 7. Binary `label_gate` & Teacher-vs-Assessor Agreement Mapping

To keep Phase 1 `pnpm metrics:pilot` directly comparable with Phase 0 `scripts/evaluate.py`:

- Exclude pairs where either rating has `state = 'unsure'` (report `unsure_rate` separately).
- On scored-rule pairs where both ratings have `state = 'assessed'`, compute gating `unweighted_kappa`, `positive_specific_agreement`, `negative_specific_agreement`, and `Gwet's AC1` using the binary mapping:
  - Positive: `coarse_violation`
  - Negative (`non_violation`): `clearly_ok` ∪ `gray`
- Suppress agreement cells with `< 10` pairs.

## 8. `TEST_DATABASE_URL` Safety Guard

- Integration tests (Step 2) MUST abort if `TEST_DATABASE_URL` (or `TEST_DATABASE_URL_DIRECT`) matches `DATABASE_URL` (or `DATABASE_URL_DIRECT`), or if the database name does not end in `_test`.
- On Neon branch `test-phase1`, the dedicated empty-seeded test database is **`qiroasro_test`** (use pathname `/qiroasro_test`, not `/neondb`).
