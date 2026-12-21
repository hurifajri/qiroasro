import type {
  AssessmentState,
  AssessmentVerdict,
  SessionCheckCode,
} from '@/lib/tajwid-eval';

export type StudentFeedbackStatus =
  | 'ok'
  | 'valid_differs_from_class'
  | 'needs_improvement'
  | 'not_assessed'
  | 'unsure';

/**
 * Classifies a single target assessment for transparent student feedback.
 * Invariant: `not_assessed` and `unsure` NEVER map to `'ok'`.
 */
export function classifyStudentItemFeedback(
  input: Readonly<{
    state: AssessmentState;
    verdict: AssessmentVerdict;
    differsFromProfile: boolean | null;
  }>,
): StudentFeedbackStatus {
  if (input.state === 'not_assessed' || input.verdict === 'not_assessed') {
    return 'not_assessed';
  }
  if (input.state === 'unsure' || input.verdict === 'unsure') {
    return 'unsure';
  }
  if (input.verdict === 'ok' && input.differsFromProfile === true) {
    return 'valid_differs_from_class';
  }
  if (input.verdict === 'ok') {
    return 'ok';
  }
  return 'needs_improvement';
}

export function getSessionCheckReferenceUrl(
  checkCode: SessionCheckCode,
): string {
  switch (checkCode) {
    case 'muttasil_consistency':
    case 'munfasil_consistency':
    case 'arid_consistency':
    case 'layyin_consistency': {
      return '/reference/mad#taswiyyah-consistency';
    }
    case 'hierarchy_munfasil_le_muttasil': {
      return '/reference/mad#munfasil-le-muttasil';
    }
    case 'hierarchy_layyin_le_arid': {
      return '/reference/mad#layyin-le-arid';
    }
  }
}
