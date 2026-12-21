export const MAD_RULE_CODES = [
  'mad_thabii',
  'mad_wajib_muttasil',
  'mad_jaiz_munfasil',
  'mad_lazim',
  'mad_arid_lissukun',
  'mad_layyin',
] as const;

export const MAKHRAJ_RULE_CODES = [
  'makhraj_jauf',
  'makhraj_aqsha-halq',
  'makhraj_wasath-halq',
  'makhraj_adna-halq',
  'makhraj_aqsha-lisan-fauq',
  'makhraj_aqsha-lisan-asfal',
  'makhraj_wasath-lisan',
  'makhraj_hafah-lisan-adhras',
  'makhraj_adna-hafah-lisan',
  'makhraj_tharaf-lisan-taht',
  'makhraj_tharaf-lisan-zhahr-adkhal',
  'makhraj_tharaf-lisan-ushul-tsanaya',
  'makhraj_tharaf-lisan-fauq-tsanaya-sufla',
  'makhraj_tharaf-lisan-athraf-tsanaya-ulya',
  'makhraj_bathn-syafah-sufla',
  'makhraj_syafatain',
  'makhraj_khaisyum',
] as const;

export const SIFAT_RULE_CODES = [
  'sifat_hams',
  'sifat_jahr',
  'sifat_syiddah',
  'sifat_tawassuth',
  'sifat_rakhawah',
  'sifat_istila',
  'sifat_istifal',
  'sifat_itbaq',
  'sifat_infitah',
  'sifat_idzlaq',
  'sifat_ishmat',
  'sifat_safir',
  'sifat_qalqalah',
  'sifat_lin',
  'sifat_inhiraf',
  'sifat_takrir',
  'sifat_tafasyi',
  'sifat_istithalah',
  'sifat_ghunnah',
  'sifat_khafa',
  'sifat_tafkhim',
  'sifat_tarqiq',
] as const;

export const RULE_CODES = [
  ...MAD_RULE_CODES,
  ...MAKHRAJ_RULE_CODES,
  ...SIFAT_RULE_CODES,
] as const;

export type MadRuleCode = (typeof MAD_RULE_CODES)[number];
export type MakhrajRuleCode = (typeof MAKHRAJ_RULE_CODES)[number];
export type SifatRuleCode = (typeof SIFAT_RULE_CODES)[number];
export type RuleCode = (typeof RULE_CODES)[number];

const RULE_CODE_SET: ReadonlySet<string> = new Set(RULE_CODES);
const MAD_RULE_CODE_SET: ReadonlySet<string> = new Set(MAD_RULE_CODES);

export function isValidRuleCode(code: string): code is RuleCode {
  return RULE_CODE_SET.has(code);
}

export function isMadRuleCode(code: string): code is MadRuleCode {
  return MAD_RULE_CODE_SET.has(code);
}

export type RuleCodesPayload = Readonly<{
  version: string;
  source: string;
  mad: readonly MadRuleCode[];
  makhraj: readonly MakhrajRuleCode[];
  sifat: readonly SifatRuleCode[];
  codes: readonly RuleCode[];
}>;

export function buildRuleCodesPayload(): RuleCodesPayload {
  return {
    version: '1.0.0',
    source: 'qiroasro/docs/sql/seed.articulations.sql & seed.traits.sql',
    mad: [...MAD_RULE_CODES],
    makhraj: [...MAKHRAJ_RULE_CODES],
    sifat: [...SIFAT_RULE_CODES],
    codes: [...RULE_CODES],
  };
}
