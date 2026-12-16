import { diff3Merge } from 'node-diff3';

/** Fusion à trois textes, ligne à ligne. null si les deux côtés ont changé le même passage. */
export function fusionner(moi: string, base: string, autre: string): string | null {
  if (moi === autre || base === autre) return moi;
  if (base === moi) return autre;
  const r = diff3Merge(moi.split('\n'), base.split('\n'), autre.split('\n'), { excludeFalseConflicts: true });
  if (r.some((b) => b.conflict)) return null;
  return r.flatMap((b) => b.ok ?? []).join('\n');
}
