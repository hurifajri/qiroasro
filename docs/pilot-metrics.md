# Pilot Metrics & 2-Week WhatsApp Baseline Protocol

This document describes how Phase 1 measures classroom pilot usage and Teacher-vs-Assessor agreement without exposing student identifiers.

---

## 1. CLI Report (`pnpm metrics:pilot`)

Run against the configured database (or pass `--since <ISO-8601>` to scope to a specific window):

```bash
pnpm metrics:pilot
pnpm metrics:pilot --since 2027-01-01T00:00:00.000Z
```

Implemented by [src/db/metrics-pilot.ts](../src/db/metrics-pilot.ts) and [src/features/pilot/services/pilot-metrics.ts](../src/features/pilot/services/pilot-metrics.ts).

### Output Guarantees (Zero PII)

- Outputs **aggregates only**: no user IDs, names, emails, submission IDs, class names, or audio keys.
- Filters strictly to **`role = 'assess'`** targets; `role = 'reference'` targets are never included.
- Suppresses Teacher-vs-Assessor agreement cells whenever `assessedPairCount < 10` (`isSuppressed: true`, all agreement values `null`).

### Metrics Reported

| Metric                                   | Definition                                                                                                   |
| :--------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| `weekly[]`                               | Weekly buckets (`weekStartIso` Monday UTC): `submissionCount` (`ready_for_review`) and `activeStudentCount`. |
| `returnRate`                             | Share of unique active students who submitted in **2 or more distinct ISO weeks**.                           |
| `medianReviewDurationSec`                | Median active review time (`review_duration_sec`, capped server-side at `1800`s) across submitted reviews.   |
| `notAssessedShare`                       | Share of `review_item_assessments` rows (on `role = 'assess'` targets) with `state = 'not_assessed'`.        |
| `agreementOverall` / `agreementByRule[]` | Paired Teacher-vs-Assessor ratings on identical `(submission_id, target_item_id)` mad targets.               |

---

## 2. Agreement Mapping (Parity with Phase 0 `label_gate`)

Aligned with [phase1-clarifications.md](phase1-clarifications.md) Section 7 and `qiroasro-phase0-benchmark/docs/phase0-clarifications.md`:

- **Exclude `unsure` pairs:** Any pair where either teacher or assessor marked `state = 'unsure'` is excluded from agreement metrics and reported separately via `unsurePairCount` and `unsureRate`.
- **Assessed pairs:** `exactHarakatAgreement` and `truthClassAgreement` are computed over pairs where both reviewers marked `state = 'assessed'`.
- **Binary gating metrics** (scored rules only — `mad_thabii`, `mad_wajib_muttasil`, `mad_jaiz_munfasil`, `mad_lazim`):
  - Positive class: `coarse_violation`
  - Negative class (`non_violation`): `clearly_ok` ∪ `gray`
  - Reported fields: `unweightedKappa`, `positiveSpecificAgreement`, `negativeSpecificAgreement`, and `gwetsAc1`.
- **Minimum cell size:** `< 10` assessed pairs → `isSuppressed: true`.

---

## 3. 2-Week WhatsApp Baseline Protocol

Before switching a classroom pilot cohort onto Qiroasro `/classes` + `/teach`, run a **2-week baseline** on the teacher's existing WhatsApp workflow to measure friction and turnaround honestly:

1. **Scope & Consent:** Record aggregate counts only (no copied names, phone numbers, or voice messages outside the teacher's normal class group).
2. **Weekly Log Sheet (aggregate per week):**
   - Total recitation messages received.
   - Count of distinct active adult students who sent at least one clip.
   - Count of students who sent clips in both Week 1 and Week 2 (baseline return rate).
   - Teacher self-reported median review time per clip (minutes/seconds) from opening message to sending feedback.
   - Count of clips that required manual follow-up ("please resend", wrong browser/file, unreadable audio).
3. **Comparison Gate:** Compare the Qiroasro pilot window (same cohort size, `pnpm metrics:pilot --since <pilot-start>`) against the 2-week WhatsApp baseline for:
   - Return rate delta.
   - Median review duration delta.
   - `not_assessed` share and `unsureRate` trends.
   - Operational failure count (upload errors, expired URL retries, playback failures).
