// Couleurs par type de note et par statut. Les noms servent d'attribut « data-t » ; les couleurs sont dans cortex.css.
export type Teinte = 'projet' | 'client' | 'cr' | 'ressource' | 'autre' | 'fini';
const TYPES = ['projet', 'client', 'cr', 'ressource'] as const;
export const teinteType = (type: string): Teinte => TYPES.find((t) => t === type) ?? 'autre';

const STATUTS: [RegExp, Teinte][] = [
  [/^(done|termin|fini|fait|clos|clôtur|valid|livr|client$)/, 'fini'],
  [/^(in[-_ ]?progress|en cours|active?$|doing)/, 'projet'],
  [/^(todo|to[-_ ]do|à faire|a faire|planifi)/, 'ressource'],
  [/^(need|waiting|attente|en attente|info|bloqu|blocked)/, 'client'],
  [/^(backlog|réserve|en réserve|prospect|idée|draft|brouillon|archiv)/, 'autre'],
];
const LIBRES: Teinte[] = ['cr', 'projet', 'ressource', 'client', 'autre'];
/** Un statut inconnu garde toujours la même teinte, tirée de son nom. */
export function teinteStatut(statut: string): Teinte {
  const s = statut.trim().toLowerCase();
  if (!s) return 'autre';
  return STATUTS.find(([r]) => r.test(s))?.[1] ?? LIBRES[[...s].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 9973, 7) % LIBRES.length]!;
}
export const estStatut = (cle: string): boolean => /^(statut|status)/.test(cle);
