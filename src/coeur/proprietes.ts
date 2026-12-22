// Propriétés d'une note : en-tête YAML lu et modifié ligne à ligne, sans réécrire ce qui n'est pas visé.
import { enTete, finDeLigne } from './md.ts';

export interface Champ {
  cle: string;
  /** Texte lisible : les listes sont séparées par des virgules, les [[liens]] réduits à leur nom. */
  valeur: string;
  /** Présent si la valeur est une liste. */
  items?: string[];
  /** Vrai si la valeur est un [[lien]] vers une note. */
  lien: boolean;
  /** Commentaire de fin de ligne, sans le #. */
  commentaire: string;
}
const LIEN = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/;
const CLE = /^([^\s#:'"-][^:]*):(?:\s+(.*))?$/;
const denuder = (v: string): string => {
  const t = v.trim();
  if (/^"(?:[^"\\]|\\.)*"$/.test(t)) return t.slice(1, -1).replace(/\\(["\\])/g, '$1').trim();
  return /^'.*'$/.test(t) ? t.slice(1, -1).replace(/''/g, "'").trim() : t;
};
/** Sépare la valeur du commentaire YAML ; un # entre guillemets n'en ouvre pas un. */
function couper(v: string): [string, string] {
  const m = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*(?:#\s*(.*))?$/.exec(v);
  if (m) return [m[1]!, m[2] ?? ''];
  const i = v.search(/(^|\s)#/);
  return i < 0 ? [v, ''] : [v.slice(0, i), v.slice(i).trim().slice(1).trim()];
}
export const nomLien = (v: string): string => LIEN.exec(v)?.[1]!.trim().split('/').pop() ?? v;

export function champs(lignes: string[]): Champ[] {
  const r: Champ[] = [];
  for (const l of lignes) {
    const m = CLE.exec(l.trimEnd());
    const d = r.at(-1);
    if (m) {
      const [brut, commentaire] = couper((m[2] ?? '').trim());
      const v = brut.trim();
      const items = /^\[(?!\[).*\]$/.test(v) || v === '[]' ? v.slice(1, -1).split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(denuder).filter(Boolean) : undefined;
      const nu = denuder(v);
      r.push({ cle: m[1]!.trim(), valeur: items ? items.map(nomLien).join(', ') : nomLien(nu), lien: LIEN.test(nu), commentaire, ...(items && { items }) });
    } else if (d && /^\s*-(\s|$)/.test(l)) {
      const x = denuder(couper(l.replace(/^\s*-\s*/, ''))[0]);
      if (x) (d.items ??= []).push(x);
      d.items ??= [];
      d.valeur = d.items.map(nomLien).join(', ');
    }
  }
  return r;
}
export const champsDe = (texte: string): Champ[] => champs(enTete(texte).lignes);

const enYaml = (v: string): string => (v && (/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(v) || /:(\s|$)|\s#|\s$/.test(v)) ? `"${v.replace(/(["\\])/g, '\\$1')}"` : v);

/**
 * Pose, remplace ou retire (null) une propriété. Le reste de l'en-tête, son commentaire et l'ordre sont gardés.
 * `valeur` est un texte simple ou une liste ; les guillemets sont ajoutés s'il en faut.
 */
export function poser(texte: string, cle: string, valeur: string | string[] | null): string {
  const bom = texte.startsWith('\uFEFF') ? '\uFEFF' : '';
  const nl = finDeLigne(texte);
  const l = texte.slice(bom.length).split(nl);
  const fin = l[0] === '---' ? l.findIndex((x, i) => i > 0 && x.trimEnd() === '---') : -1;
  const lignes = (commentaire: string, enLigne = false): string[] => {
    const c = commentaire ? ` # ${commentaire}` : '';
    if (enLigne && Array.isArray(valeur) && valeur.length) return [`${cle}: [${valeur.map((x) => (/[,[\]{}]/.test(x) ? JSON.stringify(x) : enYaml(x))).join(', ')}]${c}`];
    if (Array.isArray(valeur)) return valeur.length ? [`${cle}:${c}`, ...valeur.map((x) => `  - ${enYaml(x)}`)] : [`${cle}: []${c}`];
    return [`${cle}:${valeur ? ` ${enYaml(valeur)}` : ''}${c}`];
  };
  if (fin < 0) return valeur === null ? texte : bom + ['---', ...lignes(''), '---', ...l].join(nl);
  const i = l.findIndex((x, k) => k > 0 && k < fin && CLE.exec(x.trimEnd())?.[1]!.trim() === cle);
  if (i < 0) {
    if (valeur === null) return texte;
    l.splice(fin, 0, ...lignes(''));
  } else {
    // La valeur peut continuer sur les lignes suivantes, en retrait ou en liste.
    let n = 1;
    while (i + n < fin && /^(\s+\S|\s*-(\s|$))/.test(l[i + n]!)) n++;
    l.splice(i, n, ...(valeur === null ? [] : lignes(champs([l[i]!])[0]?.commentaire ?? '', /:\s*\[(?!\s*\])/.test(l[i]!))));
  }
  return bom + l.join(nl);
}

/** Noms affichés ; les clés et les valeurs du fichier ne changent jamais. */
export const NOMS: Record<string, string> = {
  type: 'Type', statut_projet: 'Statut', statut_client: 'Statut', statut: 'Statut', status: 'Statut', client: 'Client', echeance: 'Échéance', livrables: 'Livrables',
  parent: 'Rattaché à', secteur: 'Secteur', site_web: 'Site web', facebook: 'Facebook', responsable: 'Responsable', debut_relation: 'Début de la relation',
  dernier_echange: 'Dernier échange', prochaine_action: 'Prochaine action', projet: 'Projet', date: 'Date', participants: 'Participants', format: 'Format',
  categorie: 'Catégorie', source: 'Source', periode: 'Période', created: 'Créée le', updated: 'Modifiée le', tags: 'Étiquettes', aliases: 'Autres noms', transcription: 'Transcription', title: 'Titre',
};
export const nomChamp = (cle: string): string => NOMS[cle.toLowerCase()] ?? cle.charAt(0).toUpperCase() + cle.slice(1).replace(/[_-]+/g, ' ');
const ETATS: Record<string, string> = {
  backlog: 'En réserve', todo: 'À faire', 'in-progress': 'En cours', 'need-info': 'Info attendue', done: 'Terminé', prospect: 'Prospect', client: 'Client',
  projet: 'Projet', cr: 'Compte rendu', ressource: 'Ressource', process: 'Procédure', journal: 'Journal', note: 'Note', attente: 'En attente', faite: 'Faite',
  daily: 'Quotidien', weekly: 'Hebdomadaire', monthly: 'Mensuel', yearly: 'Annuel', draft: 'Brouillon', active: 'Active', archived: 'Archivée',
};
export const nomValeur = (v: string): string => ETATS[v.toLowerCase()] ?? v;
/** Montrées en une ligne sous le titre, pas dans la liste des propriétés. */
export const DISCRETES = ['type', 'periode', 'created', 'updated'];

export type Genre = 'choix' | 'note' | 'date' | 'liste' | 'texte';
const CHOIX: Record<string, string[]> = {
  statut_projet: ['backlog', 'todo', 'in-progress', 'need-info', 'done'],
  statut_client: ['prospect', 'client'],
};
const NOTES: Record<string, string> = { client: 'client', parent: 'client', projet: 'projet' };
const DATES = ['echeance', 'date', 'dernier_echange', 'prochaine_action', 'debut_relation', 'created', 'updated', 'due'];
/** Valeurs annoncées par le commentaire d'un modèle : « # backlog / todo / done ». */
export const valeursAnnoncees = (c: string): string[] => (c.includes(' / ') ? c.replace(/^[^:/]*:\s/, '').split(' / ').map((x) => x.trim()).filter((x) => /^[\p{L}\p{N}_-]+$/u.test(x)) : []);
export const ordreChoix = (cle: string): string[] => CHOIX[cle] ?? [];
/** Type de note attendu derrière une propriété qui en désigne une autre. */
export const typeVise = (cle: string): string | undefined => NOTES[cle];

export function genreDe(c: Pick<Champ, 'cle' | 'valeur' | 'items' | 'lien'>, annoncees: string[] = []): Genre {
  if (NOTES[c.cle] && !c.items) return 'note';
  if (CHOIX[c.cle] || annoncees.length > 1) return 'choix';
  if (c.items || c.cle === 'tags' || c.cle === 'livrables' || c.cle === 'participants') return 'liste';
  if (/^\d{4}-\d\d-\d\d$/.test(c.valeur) || (!c.valeur && DATES.includes(c.cle))) return 'date';
  return 'texte';
}
