import { createHash } from 'node:crypto';

export const CONSENT_TYPES = [
  'adult_confirmation',
  'student_tier1_review',
  'student_tier2_ai_research',
  'teacher_pilot_terms',
] as const;

export type ConsentType = (typeof CONSENT_TYPES)[number];
export type ConsentAction = 'granted' | 'revoked';
export type ConsentStatus = 'draft' | 'final';
export type ConsentScope = 'offline_export' | 'cloud_shadow_analysis';

export type ConsentVersionEntry = Readonly<{
  consentType: ConsentType;
  version: string;
  status: ConsentStatus;
  scope: readonly ConsentScope[];
  canonicalText: string;
  textHash: string;
}>;

export type ConsentRegistry = Readonly<
  Record<
    ConsentType,
    Readonly<{
      activeVersion: string;
      versions: Readonly<Record<string, ConsentVersionEntry>>;
    }>
  >
>;

export class ConsentDraftInProductionError extends Error {
  constructor(consentType: ConsentType, version: string) {
    super(
      `Consent '${consentType}' version '${version}' is still a draft and cannot be used in production.`,
    );
    this.name = 'ConsentDraftInProductionError';
  }
}

export function computeConsentTextHash(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

function createEntry(
  consentType: ConsentType,
  version: string,
  status: ConsentStatus,
  scope: readonly ConsentScope[],
  canonicalText: string,
): ConsentVersionEntry {
  return {
    consentType,
    version,
    status,
    scope,
    canonicalText,
    textHash: computeConsentTextHash(canonicalText),
  };
}

const ADULT_CONFIRMATION_DRAFT_TEXT =
  'DRAFT (Pending UU PDP Legal Review): I confirm that I am an adult aged 18 years or older participating in this Qiroasro classroom pilot.';

const STUDENT_TIER1_DRAFT_TEXT =
  'DRAFT (Pending UU PDP Legal Review): I agree to upload recitation voice recordings solely for human review by my assigned class teacher and internal QA assessor. Voice recordings can identify the speaker even without a name and may be treated as sensitive personal data under Indonesian personal-data protection law (UU PDP). I may revoke this consent at any time; revocation immediately blocks new uploads, hides existing recordings from reviewer views, and queues hard deletion of my uploaded recordings and review voice notes.';

const STUDENT_TIER2_DRAFT_TEXT =
  'DRAFT (Pending UU PDP Legal Review): Optional research participation (OFF by default). I separately allow my recitation recordings to be used for offline research export and cloud shadow analysis. Voice recordings can identify the speaker even without a name and may be treated as sensitive personal data under Indonesian personal-data protection law (UU PDP). Exports strip container metadata and use only non-identifying manifest fields. Revoking this consent stops future exports and queues deletion of offline research copies within 14 days.';

const TEACHER_PILOT_TERMS_DRAFT_TEXT =
  'DRAFT (Pending UU PDP Legal Review): I agree to participate as a teacher or assessor in the Qiroasro pilot, including recording feedback voice notes, applying the pilot label ownership and licence terms, and allowing transparent active review duration tracking (review_duration_sec). Voice notes can identify the speaker even without a name and may be treated as sensitive personal data under Indonesian personal-data protection law (UU PDP).';

export const CONSENT_REGISTRY: ConsentRegistry = {
  adult_confirmation: {
    activeVersion: '1.0.0-draft',
    versions: {
      '1.0.0-draft': createEntry(
        'adult_confirmation',
        '1.0.0-draft',
        'draft',
        [],
        ADULT_CONFIRMATION_DRAFT_TEXT,
      ),
    },
  },
  student_tier1_review: {
    activeVersion: '1.0.0-draft',
    versions: {
      '1.0.0-draft': createEntry(
        'student_tier1_review',
        '1.0.0-draft',
        'draft',
        [],
        STUDENT_TIER1_DRAFT_TEXT,
      ),
    },
  },
  student_tier2_ai_research: {
    activeVersion: '1.0.0-draft',
    versions: {
      '1.0.0-draft': createEntry(
        'student_tier2_ai_research',
        '1.0.0-draft',
        'draft',
        ['offline_export', 'cloud_shadow_analysis'],
        STUDENT_TIER2_DRAFT_TEXT,
      ),
    },
  },
  teacher_pilot_terms: {
    activeVersion: '1.0.0-draft',
    versions: {
      '1.0.0-draft': createEntry(
        'teacher_pilot_terms',
        '1.0.0-draft',
        'draft',
        [],
        TEACHER_PILOT_TERMS_DRAFT_TEXT,
      ),
    },
  },
};

export function getConsentEntry(
  consentType: ConsentType,
  version?: string,
  registry: ConsentRegistry = CONSENT_REGISTRY,
): ConsentVersionEntry | null {
  const group = registry[consentType];
  const resolvedVersion = version ?? group.activeVersion;
  if (!Object.hasOwn(group.versions, resolvedVersion)) {
    return null;
  }
  return group.versions[resolvedVersion] ?? null;
}

/** Fails closed when a draft consent version is used in production mode. */
export function assertConsentEntryAllowed(
  entry: ConsentVersionEntry,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): void {
  if (nodeEnv === 'production' && entry.status === 'draft') {
    throw new ConsentDraftInProductionError(entry.consentType, entry.version);
  }
}

export function hasConsentScope(
  consentType: ConsentType,
  version: string,
  scope: ConsentScope,
  registry: ConsentRegistry = CONSENT_REGISTRY,
): boolean {
  const entry = getConsentEntry(consentType, version, registry);
  if (!entry) return false;
  return entry.scope.includes(scope);
}
