import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { getTajwidReferenceUrl, MAD_REFERENCE_ANCHORS } from '../tajwid-links';
import {
  buildRuleCodesPayload,
  isMadRuleCode,
  MAD_RULE_CODES,
  MAKHRAJ_RULE_CODES,
  RULE_CODES,
  SIFAT_RULE_CODES,
} from '../tajwid-rules';

function extractSlugsFromSql(
  sqlContent: string,
  sectionPattern: RegExp,
): string[] {
  const match = sectionPattern.exec(sqlContent);
  assert.ok(match, `Could not locate SQL VALUES block for ${sectionPattern}`);
  const block = match[1] ?? '';
  const slugs: string[] = [];
  const rowRegex = /\('[^']+',\s*'([^']+)'/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(block)) !== null) {
    slugs.push(rowMatch[1]);
  }
  return slugs;
}

void test('rule_codes.json and RULE_CODES match DB slugs with zero colons', async (t) => {
  await t.test('rule_codes.json matches buildRuleCodesPayload()', () => {
    const filePath = path.resolve(process.cwd(), 'rule_codes.json');
    const diskPayload: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    assert.deepEqual(diskPayload, buildRuleCodesPayload());
  });

  await t.test('has 45 unique codes and no colon characters', () => {
    assert.equal(MAD_RULE_CODES.length, 6);
    assert.equal(MAKHRAJ_RULE_CODES.length, 17);
    assert.equal(SIFAT_RULE_CODES.length, 22);
    assert.equal(RULE_CODES.length, 45);
    assert.equal(new Set(RULE_CODES).size, 45);

    for (const code of RULE_CODES) {
      assert.equal(code.includes(':'), false, `Unexpected colon in ${code}`);
    }
  });

  await t.test('makhraj and sifat codes match SQL seed slugs verbatim', () => {
    const artSql = readFileSync(
      path.resolve(process.cwd(), 'docs/sql/seed.articulations.sql'),
      'utf8',
    );
    const traitSql = readFileSync(
      path.resolve(process.cwd(), 'docs/sql/seed.traits.sql'),
      'utf8',
    );

    const artSlugs = extractSlugsFromSql(
      artSql,
      /INSERT INTO hij_articulation_points[\s\S]*?FROM \(VALUES([\s\S]*?)\) AS v/,
    );
    const traitSlugs = extractSlugsFromSql(
      traitSql,
      /INSERT INTO hij_traits[\s\S]*?FROM \(VALUES([\s\S]*?)\) AS v/,
    );

    assert.deepEqual(
      MAKHRAJ_RULE_CODES,
      artSlugs.map((slug) => `makhraj_${slug}`),
    );
    assert.deepEqual(
      SIFAT_RULE_CODES,
      traitSlugs.map((slug) => `sifat_${slug}`),
    );
  });
});

void test('getTajwidReferenceUrl maps every closed rule_code', async (t) => {
  await t.test('every mad code maps to /reference/mad#<anchor>', () => {
    for (const code of MAD_RULE_CODES) {
      const url = getTajwidReferenceUrl(code);
      assert.equal(url, `/reference/mad#${MAD_REFERENCE_ANCHORS[code]}`);
      assert.match(url, /^\/reference\/mad#[a-z0-9-]+$/);
    }
  });

  await t.test(
    'every makhraj and sifat code maps to /playground node link',
    () => {
      for (const code of RULE_CODES) {
        if (isMadRuleCode(code)) continue;
        const url = getTajwidReferenceUrl(code);
        assert.equal(url, `/playground?view=all&focus=${code}`);
      }
    },
  );

  await t.test('rejects unknown and colon-formatted codes', () => {
    assert.throws(() => getTajwidReferenceUrl('mad:thabii'), RangeError);
    assert.throws(() => getTajwidReferenceUrl('unknown_rule'), RangeError);
  });
});
