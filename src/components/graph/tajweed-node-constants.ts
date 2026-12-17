export const LETTER_TAFKHIM_TYPES = [
  'always_tafkhim',
  'conditional',
  'always_tarqiq',
] as const;

export type LetterTafkhimType = (typeof LETTER_TAFKHIM_TYPES)[number];

/**
 * Gradient colors per letter tafkhim group, used with `bg-linear-to-br`.
 * - always_tafkhim: 7 isti'la letters (always thick)
 * - conditional: alif, lam, ra (thick or thin depending on context)
 * - always_tarqiq: remaining letters (always thin)
 */
export const LETTER_TAFKHIM_GRADIENT: Record<LetterTafkhimType, string> = {
  always_tafkhim: 'from-node-letter-tafkhim to-node-letter-tafkhim-dark',
  conditional: 'from-node-letter-conditional to-node-letter-conditional-dark',
  always_tarqiq: 'from-node-letter to-node-letter-dark',
};
