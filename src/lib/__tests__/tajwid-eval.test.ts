import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  buildEvalVectors,
  DERIVATION_VERSION,
  evaluateItem,
  evaluateSessionChecks,
  serializeEvalVectors,
  sha256Hex,
  verifyEvalVectorsFiles,
} from '../tajwid-eval';

const EXPECTED_PHASE0_SHA256 =
  'a5e9e069953db59a69b9095274724c71808e72d9129b49a5224c76dbbc85b761';

void test('tajwid-eval derivation table and pinned v2 vectors', async (t) => {
  await t.test('reproduces exact Phase 0 SHA-256 vector digest', () => {
    const encoded = serializeEvalVectors(buildEvalVectors());
    const digest = sha256Hex(Buffer.from(encoded, 'utf8'));
    assert.equal(DERIVATION_VERSION, '2');
    assert.equal(digest, EXPECTED_PHASE0_SHA256);
  });

  await t.test('verifies committed vectors JSON and SHA-256 pin file', () => {
    const cwd = process.cwd();
    const count = verifyEvalVectorsFiles({
      vectorsPath: path.resolve(cwd, 'tajwid_eval_vectors.json'),
      sha256Path: path.resolve(cwd, 'tajwid_eval_vectors.sha256'),
    });
    assert.equal(count, 64);
  });

  await t.test('fails fast on tampered SHA-256 pin', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'qiroasro-eval-'));
    try {
      const vectorsPath = path.join(tempDir, 'tajwid_eval_vectors.json');
      const sha256Path = path.join(tempDir, 'tajwid_eval_vectors.sha256');
      const original = readFileSync(
        path.resolve(process.cwd(), 'tajwid_eval_vectors.json'),
        'utf8',
      );
      writeFileSync(vectorsPath, original, 'utf8');
      writeFileSync(
        sha256Path,
        `${'0'.repeat(64)}  tajwid_eval_vectors.json\n`,
        'utf8',
      );
      assert.throws(
        () => verifyEvalVectorsFiles({ vectorsPath, sha256Path }),
        /SHA-256 pin mismatch/,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  await t.test('validates invalid item and session inputs', () => {
    assert.throws(
      () =>
        evaluateItem({
          target_type: 'mad',
          rule_code: 'mad_thabii',
          state: 'assessed',
          perceived_harakat: 0,
        }),
      RangeError,
    );
    assert.throws(
      () =>
        evaluateItem({
          target_type: 'mad',
          rule_code: 'mad_thabii',
          state: 'assessed',
          perceived_harakat: 8,
        }),
      RangeError,
    );
    assert.throws(
      () =>
        evaluateItem({
          target_type: 'mad',
          rule_code: 'mad_thabii',
          state: 'unsure',
          perceived_harakat: 2,
        }),
      RangeError,
    );
    assert.throws(
      () =>
        evaluateItem({
          target_type: 'makhraj_sifat',
          rule_code: 'makhraj_jauf',
          state: 'assessed',
          perceived_harakat: 2,
          reviewer_verdict: 'ok',
        }),
      RangeError,
    );
    assert.throws(
      () =>
        evaluateSessionChecks([
          {
            rule_code: 'mad_wajib_muttasil',
            state: 'assessed',
            perceived_harakat: null,
          },
        ]),
      RangeError,
    );
  });

  await t.test(
    'profile difference never alters tajwid validity verdict',
    () => {
      const result = evaluateItem({
        target_type: 'mad',
        rule_code: 'mad_wajib_muttasil',
        state: 'assessed',
        perceived_harakat: 4,
        profile_value: 5,
      });
      assert.deepEqual(result, {
        verdict: 'ok',
        truth_class: 'clearly_ok',
        differs_from_profile: true,
      });
    },
  );
});
