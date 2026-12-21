import {
  check,
  type InferOutput,
  nullable,
  object,
  picklist,
  pipe,
} from 'valibot';

export const MuttasilMunfasilHarakatSchema = nullable(picklist([4, 5]));
export const AridLayyinHarakatSchema = nullable(picklist([2, 4, 6]));

export const ClassReadingProfileSchema = pipe(
  object({
    profileMuttasilHarakat: MuttasilMunfasilHarakatSchema,
    profileMunfasilHarakat: MuttasilMunfasilHarakatSchema,
    profileAridHarakat: AridLayyinHarakatSchema,
    profileLayyinHarakat: AridLayyinHarakatSchema,
  }),
  check(
    (profile) =>
      profile.profileMunfasilHarakat === null ||
      profile.profileMuttasilHarakat === null ||
      profile.profileMunfasilHarakat <= profile.profileMuttasilHarakat,
    'profile_munfasil_harakat cannot exceed profile_muttasil_harakat.',
  ),
  check(
    (profile) =>
      profile.profileLayyinHarakat === null ||
      profile.profileAridHarakat === null ||
      profile.profileLayyinHarakat <= profile.profileAridHarakat,
    'profile_layyin_harakat cannot exceed profile_arid_harakat.',
  ),
);

export type ClassReadingProfile = InferOutput<typeof ClassReadingProfileSchema>;
