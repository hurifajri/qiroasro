import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { PilotTargetsFile, PilotVerse } from '@/lib/pilot-targets';

import type { GhunnahLevel, MadLabAssessTarget } from '../types';

export type GhunnahCatalogTarget = Readonly<{
  target_key: string;
  type: 'makhraj_sifat';
  role: 'assess';
  category: 'ghunnah';
  rule_code: string;
  ghunnah_level: GhunnahLevel;
  label: string;
  expected_min_harakat: number;
  expected_max_harakat: number;
  word_index: number;
  target_surface_text: string;
  text_anchor_start: number;
  text_anchor_end: number;
  order_index: number;
  ctc_mode: 'around' | 'before_end';
}>;

export type GhunnahCatalogFile = Readonly<{
  version: string;
  normalization_version: string;
  extra_verses: readonly PilotVerse[];
  ghunnah_targets_by_verse: Readonly<
    Record<string, readonly GhunnahCatalogTarget[]>
  >;
}>;

let cachedCatalog: GhunnahCatalogFile | null = null;

export function loadGhunnahCatalog(catalogPath?: string): GhunnahCatalogFile {
  if (!catalogPath && cachedCatalog) {
    return cachedCatalog;
  }
  const resolved =
    catalogPath ?? path.resolve(process.cwd(), 'lab_ghunnah_catalog.json');
  const parsed = JSON.parse(
    readFileSync(resolved, 'utf8'),
  ) as GhunnahCatalogFile;
  if (!catalogPath) {
    cachedCatalog = parsed;
  }
  return parsed;
}

export function getGhunnahTargetsForVerse(
  verseKey: string,
  catalogPath?: string,
): readonly MadLabAssessTarget[] {
  const catalog = loadGhunnahCatalog(catalogPath);
  const rawItems = catalog.ghunnah_targets_by_verse[verseKey] ?? [];
  return rawItems.map((item) => ({
    targetKey: item.target_key,
    category: 'ghunnah',
    ghunnahLevel: item.ghunnah_level,
    label: item.label,
    ruleCode: item.rule_code,
    wordIndex: item.word_index,
    targetSurfaceText: item.target_surface_text,
    textAnchorStart: item.text_anchor_start,
    textAnchorEnd: item.text_anchor_end,
    expectedMinHarakat: item.expected_min_harakat,
    expectedMaxHarakat: item.expected_max_harakat,
    orderIndex: item.order_index,
  }));
}

export function getExtraLabVersesPayload(
  catalogPath?: string,
): PilotTargetsFile {
  const catalog = loadGhunnahCatalog(catalogPath);
  return {
    version: catalog.version,
    normalization_version:
      catalog.normalization_version as PilotTargetsFile['normalization_version'],
    verses: [...catalog.extra_verses],
  };
}
