// Lien entre une note et son éditeur, sans charger celui-ci : il arrive à la première ouverture.
import { signal } from '@preact/signals';
import type { SurPlace } from '../coeur/ia.ts';

/** Ce que le reste de la note demande à son éditeur. */
export interface Edition {
  enregistrer: () => Promise<void>;
  /** Va à une ligne du fichier, comptée à partir de 0. */
  montrerLigne: (n: number) => void;
  aider: (a: SurPlace) => void;
  ecrire: () => void;
}
export const editions = new Map<string, Edition>();
/** Note où poser le curseur dès son ouverture : elle vient d'être créée ou renommée. */
export const aEcrire = signal<string | null>(null);
/** Notes dont une frappe n'est pas encore écrite. */
export const enAttente = signal<ReadonlySet<string>>(new Set());
export function marquer(c: string, oui: boolean): void {
  if (enAttente.value.has(c) === oui) return;
  const s = new Set(enAttente.value);
  if (oui) s.add(c);
  else s.delete(c);
  enAttente.value = s;
}
