import {
  isMadRuleCode,
  isValidRuleCode,
  type MadRuleCode,
} from './tajwid-rules';

export const MAD_REFERENCE_ANCHORS: Readonly<Record<MadRuleCode, string>> = {
  mad_thabii: 'mad-thabii',
  mad_wajib_muttasil: 'mad-wajib-muttasil',
  mad_jaiz_munfasil: 'mad-jaiz-munfasil',
  mad_lazim: 'mad-lazim',
  mad_arid_lissukun: 'mad-arid-lissukun',
  mad_layyin: 'mad-layyin',
};

/** Maps a closed `rule_code` enum entry to its `/reference/mad#...` anchor or `/playground` deep-link. */
export function getTajwidReferenceUrl(ruleCode: string): string {
  if (!isValidRuleCode(ruleCode)) {
    throw new RangeError(`Unknown tajwid rule_code: ${ruleCode}`);
  }

  if (isMadRuleCode(ruleCode)) {
    return `/reference/mad#${MAD_REFERENCE_ANCHORS[ruleCode]}`;
  }

  return `/playground?view=all&focus=${ruleCode}`;
}
