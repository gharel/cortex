// Vues : les notes d'un même type, en tableau, kanban, calendrier ou galerie.
import type { Note } from './md.ts';
import { estFini } from './teintes.ts';

export type Affichage = 'tableau' | 'kanban' | 'calendrier' | 'galerie';
export interface Vue {
  id: string;
  nom: string;
  type: string;
  colonnes: string[];
  /** Propriété des colonnes du kanban, et date du calendrier. */
  statut: string;
  jour: string;
  /** Créée ou réglée dans Cortex : visible même sans note. */
  perso?: boolean;
}
/** Une vue dans `.cortex/vues.json` : créée ici, ou retirée si elle est fournie. */
export type VueGardee = Omit<Vue, 'perso'> & { retiree?: boolean };
export interface Choix {
  affichage: Affichage;
  statut: string;
  client: string;
  tri: string;
  sens: 1 | -1;
  /** Montrer aussi les tâches datées dans le calendrier. */
  taches: boolean;
}
export const CHOIX_VUE: Choix = { affichage: 'tableau', statut: '', client: '', tri: 'jour', sens: 1, taches: true };
export const VUES: Vue[] = [
  { id: 'projets', nom: 'Projets', type: 'projet', colonnes: ['statut_projet', 'client', 'echeance', 'livrables'], statut: 'statut_projet', jour: 'echeance' },
  { id: 'clients', nom: 'Clients', type: 'client', colonnes: ['statut_client', 'parent', 'secteur', 'dernier_echange', 'prochaine_action', 'responsable'], statut: 'statut_client', jour: 'prochaine_action' },
];

/** Lit d'un fichier Obsidian Bases (.base) ce que Cortex sait montrer : le type de note et ses colonnes. */
export function lireBase(texte: string): { type: string; colonnes: string[] } | null {
  const type = /\btype\s*==\s*["']([^"']+)["']/.exec(texte)?.[1];
  if (!type) return null;
  const l = texte.split(/\r?\n/);
  const i = l.findIndex((x) => /^\s*(- )?order:\s*$/.test(x));
  const colonnes: string[] = [];
  for (let k = i + 1; i >= 0 && k < l.length; k++) {
    const m = /^\s*-\s+(?:note\.)?["']?([\p{L}\p{N}_.-]+)["']?\s*$/u.exec(l[k]!);
    if (!m) break;
    if (!m[1]!.startsWith('file.') && !m[1]!.startsWith('formula.')) colonnes.push(m[1]!);
  }
  return { type, colonnes };
}
/** Vues fournies, complétées par les fichiers .base du coffre. */
export function vuesDe(bases: { nom: string; texte: string }[]): Vue[] {
  const r = VUES.map((v) => ({ ...v }));
  for (const b of bases) {
    const x = lireBase(b.texte);
    if (!x) continue;
    const deja = r.find((v) => v.type === x.type);
    if (deja) {
      deja.nom = b.nom;
      if (x.colonnes.length) deja.colonnes = x.colonnes;
    } else r.push({ id: b.nom.toLowerCase(), nom: b.nom, type: x.type, colonnes: x.colonnes, statut: x.colonnes.find((c) => /^(statut|status)/.test(c)) ?? '', jour: x.colonnes.find((c) => /date|echeance/.test(c)) ?? 'created' });
  }
  return r;
}

/** Vues à montrer : celles réglées dans Cortex remplacent les autres, ou les retirent. */
export function composerVues(fournies: Vue[], gardees: VueGardee[]): Vue[] {
  const r = fournies.flatMap((v) => {
    const g = gardees.find((x) => x.id === v.id);
    return g ? (g.retiree ? [] : [{ ...g, perso: true }]) : [v];
  });
  return [...r, ...gardees.filter((g) => !g.retiree && !fournies.some((v) => v.id === g.id)).map((g) => ({ ...g, perso: true }))].map(({ retiree: _, ...v }: Vue & { retiree?: boolean }) => v);
}
const PLURIELS: Record<string, string> = { projet: 'Projets', client: 'Clients', cr: 'Comptes rendus', ressource: 'Ressources', process: 'Procédures', journal: 'Journal', note: 'Notes' };
export const plurielType = (type: string): string => PLURIELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1).replace(/[_-]+/g, ' ');
const LIEES: Record<string, string> = { projet: 'Projets liés', client: 'Clients liés', cr: 'Comptes rendus liés', ressource: 'Ressources liées' };
export const titreLiees = (type: string): string => LIEES[type] ?? 'Autres notes liées';
const NOUVEAU: Record<string, string> = { projet: 'Nouveau projet', client: 'Nouveau client', cr: 'Nouveau compte rendu', ressource: 'Nouvelle ressource' };
export const nouveauType = (type: string): string => NOUVEAU[type] ?? 'Nouvelle note';

export const valeur = (n: Pick<Note, 'proprietes'>, cle: string): string => n.proprietes.find(([k]) => k === cle)?.[1] ?? '';
/** Notes d'une vue, filtrées puis triées ; une valeur vide passe toujours en dernier, et par date, ce qui est terminé aussi. */
export function trier<T extends Note>(notes: Iterable<T>, v: Vue, c: Choix, nom: (n: T) => string): T[] {
  const cle = c.tri === 'jour' ? v.jour || 'nom' : c.tri;
  const fini = (n: T) => (c.tri === 'jour' && v.statut && estFini(valeur(n, v.statut)) ? 1 : 0);
  const lire = (n: T) => (cle === 'nom' ? nom(n) : valeur(n, cle));
  return [...notes]
    .filter((n) => valeur(n, 'type') === v.type && (!c.statut || valeur(n, v.statut) === c.statut) && (!c.client || valeur(n, 'client') === c.client))
    .sort((a, b) => {
      const [x, y] = [lire(a), lire(b)];
      return fini(a) - fini(b) || (x ? 0 : 1) - (y ? 0 : 1) || c.sens * x.localeCompare(y, 'fr', { numeric: true }) || nom(a).localeCompare(nom(b), 'fr', { numeric: true });
    });
}
