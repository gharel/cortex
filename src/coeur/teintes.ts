// Couleurs par type de note et par statut. Les noms servent d'attribut « data-t » ; les couleurs sont dans cortex.css.
// Aucune n'est commune aux deux familles : une couleur ne dit jamais tantôt un type, tantôt un statut.
export type TeinteType = 'projet' | 'client' | 'cr' | 'ressource' | 'autre';
export type TeinteStatut = 'reserve' | 'afaire' | 'encours' | 'attente' | 'fini';
export type Teinte = TeinteType | TeinteStatut;
const TYPES = ['projet', 'client', 'cr', 'ressource'] as const;
export const teinteType = (type: string): TeinteType => TYPES.find((t) => t === type) ?? 'autre';

const FINI = /^(done|termin|fini|fait|clos|clôtur|livr)/;
const STATUTS: [RegExp, TeinteStatut][] = [
  [FINI, 'fini'],
  [/^(valid|client$)/, 'fini'],
  [/^(in[-_ ]?progress|en cours|active?$|doing)/, 'encours'],
  [/^(todo|to[-_ ]do|à faire|a faire|planifi|prospect)/, 'afaire'],
  [/^(need|waiting|attente|en attente|info|bloqu|blocked)/, 'attente'],
  [/^(backlog|réserve|en réserve|idée|draft|brouillon|archiv)/, 'reserve'],
];
const LIBRES: TeinteStatut[] = ['afaire', 'encours', 'attente', 'reserve'];
/** Un statut inconnu garde toujours la même teinte, tirée de son nom. */
export function teinteStatut(statut: string): TeinteStatut {
  const s = statut.trim().toLowerCase();
  if (!s) return 'reserve';
  return STATUTS.find(([r]) => r.test(s))?.[1] ?? LIBRES[[...s].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 9973, 7) % LIBRES.length]!;
}
export const estStatut = (cle: string): boolean => /^(statut|status)/.test(cle);
/** Vrai si plus rien n'est attendu : ni retard, ni place en tête de liste. */
export const estFini = (statut: string): boolean => FINI.test(statut.trim().toLowerCase());
