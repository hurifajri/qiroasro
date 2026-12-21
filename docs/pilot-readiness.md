# Phase 1 Pilot Readiness Checklist

Do **not** recruit real adult students (18+) until every blocking gate below is signed off by the responsible owner. Code defaults stay fail-closed (`status: 'draft'` in [src/lib/consent-registry.ts](../src/lib/consent-registry.ts) refuses consent acceptance and submissions in `NODE_ENV=production`).

---

## 1. Legal & Privacy Gates (UU PDP — Blocking Launch)

- [ ] **Final Consent Texts (`status: 'final'`):** Legal/UU PDP reviewer approves `adult_confirmation`, `student_tier1_review`, `student_tier2_ai_research`, and `teacher_pilot_terms`. Update versions in [src/lib/consent-registry.ts](../src/lib/consent-registry.ts) and recompute SHA-256 hashes.
- [ ] **No "anonymized" claims for voice:** Confirmed in all 5 locales and consent texts (explicitly states voice can identify the speaker even without a name and may be treated as sensitive personal data under Indonesian law).
- [ ] **Data Processor List & Regions:** Document exact providers and storage regions (Neon PostgreSQL region, Cloudflare R2 / S3 jurisdiction, Google OAuth, hosting region).
- [ ] **Backup Retention Window:** Confirm Neon point-in-time recovery / backup retention window aligns with the 14-day offline deletion SLA and `CONSENT_EVIDENCE_RETENTION_DAYS` (default `730`).
- [ ] **Teacher & Assessor Label Ownership / Licence:** Written confirmation covering feedback voice notes, raw/derived labels, and transparent `review_duration_sec` tracking.
- [ ] **Institutional Permission:** Signed written permission from the participating school/halaqah leadership (adult 18+ participants only).

---

## 2. Infrastructure & Security Gates

- [ ] **Object Storage CORS & Lifecycle:** Verify bucket CORS (`GET`, `HEAD`, `PUT`; allowed header `Content-Type`; exposed header `ETag`) and `ALLOWED_ORIGINS` strictly scoped to pilot domain (see [storage.md](storage.md)).
- [ ] **Disable Versioning / Soft-Delete:** Confirm R2/S3 bucket versioning and soft-delete are disabled (or hard-purged via lifecycle rule) so `storage_deletion_outbox` deletes are permanent.
- [ ] **Cleanup Cron Schedule:** Schedule `pnpm storage:purge`, `pnpm drafts:purge`, and `pnpm consents:purge-expired` with alerting on non-zero `failedObjects`.
- [ ] **Production Env Check:** Verify `DATABASE_URL`, `DATABASE_URL_DIRECT`, `BETTER_AUTH_SECRET`, `S3_*`, `MAX_AUDIO_BYTES`, `PRESIGNED_GET_TTL_SEC` (≤ `900`), `PRESIGNED_PUT_TTL_SEC` (≤ `900`), `ASSESSOR_SAMPLE_PERCENT` (`30`), and `CONSENT_EVIDENCE_RETENTION_DAYS` (`730`).
- [ ] **Migrations Applied:** Verify `drizzle-kit migrate` succeeded cleanly on staging/production branch with zero diff on `drizzle-kit generate` (see [migrations.md](migrations.md)).

---

## 3. Domain & Content Verification Gates

- [ ] **Teacher-Verified `pilot_targets.json` + `.sha256`:** Replace synthetic test fixtures with teacher-verified verses and ≥ 5 non-overlapping `role = 'reference'` targets per verse; pin byte-identical SHA-256 across Phase 0 and Phase 1; run `pnpm pilot:validate` and `pnpm pilot:seed`.
- [ ] **Evaluation Vectors Parity:** `pnpm tajwid:vectors:verify` passes with matching SHA-256 (`a5e9e069953db59a69b9095274724c71808e72d9129b49a5224c76dbbc85b761`).
- [ ] **Teacher-Verified `/reference/mad` Content:** Completed in Step 5 strictly from teacher-provided/verified Tajwid copy (zero LLM-generated rules).

---

## 4. Manual QA Sign-Offs (Pending Real Devices)

- [ ] **Real-Device Compatibility Matrix:** Execute Android Chrome, iOS Safari, WhatsApp in-app browser (Android & iOS), and desktop playback matrix in [compat-matrix.md](compat-matrix.md), including cross-platform Android Chrome → iOS Safari playback and invite-code retention across browser switch.
- [ ] **Expired Presigned URL Retry (`wavesurfer.js`):** Manually verify in `/teach/review/[submissionId]` that when a loaded audio URL expires (or returns 403), `WaveformPlayer` automatically requests a fresh presigned GET URL and retries **once**, surfacing the retry button if the second attempt also fails.
- [ ] **Anti-Anchoring Visual Walkthrough:** Manually confirm no expected harakat values, colors, warnings, or class reading profile data appear anywhere in `/teach` before Submit (including the pre-submit confirmation summary).
