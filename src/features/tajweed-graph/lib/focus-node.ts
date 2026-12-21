import type { ArticulationPoint } from '../schemas/articulation';
import type { Trait } from '../schemas/trait';

/**
 * Resolves a `/playground?focus=<ruleCode>` query parameter to its React Flow node ID.
 * Supports `makhraj_<slug>` -> `point-<id>` and `sifat_<slug>` -> `trait-<id>`.
 */
export function resolveFocusNodeId(
  focusParam: string | null,
  data: Readonly<{
    articulationPoints: readonly ArticulationPoint[];
    traits: readonly Trait[];
  }>,
): string | null {
  if (!focusParam) return null;

  if (focusParam.startsWith('makhraj_')) {
    const slug = focusParam.slice('makhraj_'.length);
    const point = data.articulationPoints.find((p) => p.slug === slug);
    return point ? `point-${point.id}` : null;
  }

  if (focusParam.startsWith('sifat_')) {
    const slug = focusParam.slice('sifat_'.length);
    const trait = data.traits.find((t) => t.slug === slug);
    return trait ? `trait-${trait.id}` : null;
  }

  return null;
}

export function getFocusCategory(
  focusParam: string | null,
): 'articulation' | 'trait' | null {
  if (!focusParam) return null;
  if (focusParam.startsWith('makhraj_')) return 'articulation';
  if (focusParam.startsWith('sifat_')) return 'trait';
  return null;
}
