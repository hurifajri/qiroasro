import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertConsentEntryAllowed,
  computeConsentTextHash,
  CONSENT_REGISTRY,
  CONSENT_TYPES,
  ConsentDraftInProductionError,
  type ConsentRegistry,
  getConsentEntry,
  hasConsentScope,
} from '../consent-registry';

void test('consent-registry invariants', async (t) => {
  await t.test(
    'defines all 4 required consent types in draft status with accurate hashes',
    () => {
      for (const consentType of CONSENT_TYPES) {
        const entry = getConsentEntry(consentType);
        assert.ok(entry, `Missing registry entry for ${consentType}`);
        assert.equal(entry.status, 'draft');
        assert.equal(
          entry.textHash,
          computeConsentTextHash(entry.canonicalText),
        );
      }
    },
  );

  await t.test(
    'never calls voice anonymized and discloses UU PDP sensitivity',
    () => {
      const forbidden = /\b(anonymized|anonymised|anonim|dianonimkan)\b/i;

      for (const consentType of CONSENT_TYPES) {
        const entry = getConsentEntry(consentType);
        assert.ok(entry);
        assert.equal(
          forbidden.test(entry.canonicalText),
          false,
          `Forbidden wording found in ${consentType}`,
        );
      }

      for (const voiceType of [
        'student_tier1_review',
        'student_tier2_ai_research',
      ] as const) {
        const entry = getConsentEntry(voiceType);
        assert.ok(entry);
        assert.match(entry.canonicalText, /identify the speaker/i);
        assert.match(entry.canonicalText, /UU PDP/i);
      }
    },
  );

  await t.test(
    'tier 2 active draft includes offline_export and cloud_shadow_analysis scopes',
    () => {
      assert.equal(
        hasConsentScope(
          'student_tier2_ai_research',
          '1.0.0-draft',
          'offline_export',
        ),
        true,
      );
      assert.equal(
        hasConsentScope(
          'student_tier2_ai_research',
          '1.0.0-draft',
          'cloud_shadow_analysis',
        ),
        true,
      );
      assert.equal(
        hasConsentScope(
          'student_tier1_review',
          '1.0.0-draft',
          'offline_export',
        ),
        false,
      );
    },
  );

  await t.test(
    'fails closed on draft versions in production and allows final versions',
    () => {
      const draftEntry = getConsentEntry('student_tier1_review');
      assert.ok(draftEntry);
      assert.throws(
        () => assertConsentEntryAllowed(draftEntry, 'production'),
        ConsentDraftInProductionError,
      );
      assert.doesNotThrow(() => assertConsentEntryAllowed(draftEntry, 'test'));

      const finalText = 'Final approved consent text.';
      const finalRegistry: ConsentRegistry = {
        ...CONSENT_REGISTRY,
        student_tier1_review: {
          activeVersion: '1.0.0',
          versions: {
            '1.0.0': {
              consentType: 'student_tier1_review',
              version: '1.0.0',
              status: 'final',
              scope: [],
              canonicalText: finalText,
              textHash: computeConsentTextHash(finalText),
            },
          },
        },
      };
      const finalEntry = getConsentEntry(
        'student_tier1_review',
        '1.0.0',
        finalRegistry,
      );
      assert.ok(finalEntry);
      assert.doesNotThrow(() =>
        assertConsentEntryAllowed(finalEntry, 'production'),
      );
    },
  );
});
