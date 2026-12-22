// Versions d'une note : regrouper l'historique du dépôt, comparer deux textes, reprendre un passage.
import { diffIndices } from 'node-diff3';
import { decouper, lireTableau, type Bloc } from './blocs.ts';
import { separer } from './md.ts';
import { champsDe } from './proprietes.ts';

/** Un état passé du fichier, tel que le dépôt le connaît. */
export interface Passe {
  commit: string;
  quand: number;
  message: string;
  /** Chemin du fichier à ce moment-là : une note a pu être renommée. */
  chemin: string;
}
/** Où reprendre la lecture de l'historique. */
export interface Suite {
  chemin: string;
  depuis: string;
  page: number;
}
/** État gardé sur cet appareil. */
export interface Locale {
  id: number;
  coffre: string;
  chemin: string;
  /** Chemin quand la version a été écrite : son titre en vient. */
  origine: string;
  /** Première et dernière écritures de la période. */
  debut: number;
  quand: number;
  sha: string;
  texte: string;
  appareil: string;
  /** Prise avant une restauration ou un changement de l'assistant : l'écriture suivante ne la remplace pas. */
  scellee: boolean;
}
/** Version nommée, dans `.cortex/versions/<id>.json`. */
export interface Nommee {
  id: string;
  /** Version d'origine, si le nom a été donné après coup. */
  de: string;
  chemin: string;
  origine: string;
  nom: string;
  quand: number;
  sha: string;
  appareil: string;
  texte: string;
}
export interface Version {
  id: string;
  quand: number;
  appareil: string;
  nom: string;
  /** Chemin de la note à ce moment-là. */
  chemin: string;
  /** Fichier de la version nommée. */
  fichier?: string;
  /** Texte déjà connu ; sinon il se lit dans le dépôt. */
  texte?: string;
  passe?: Passe;
}

const PAUSE = 15 * 60_000;
const PERIODE = 2 * 3_600_000;
export const JOURS_GARDES = 90;
/** Vrai si cette écriture prolonge la période commencée à `debut` et reprise à `dernier`. */
export const memePeriode = (debut: number, dernier: number, quand: number): boolean => quand - dernier < PAUSE && quand - debut < PERIODE;
export const appareilDe = (message: string): string => /^Cortex : (?:.* )?depuis (.+)$/m.exec(message)?.[1]?.trim() ?? '';

/** Chaque synchro est un commit : ceux d'un même appareil, rapprochés, ne font qu'une version, la dernière. */
export function grouper(passes: Passe[]): Version[] {
  const r: (Version & { fin: number })[] = [];
  let debut = 0;
  for (const p of [...passes].sort((a, b) => a.quand - b.quand)) {
    const appareil = appareilDe(p.message);
    const v = { id: `d-${p.commit}`, quand: p.quand, fin: p.quand, appareil, nom: '', chemin: p.chemin, passe: p };
    const avant = r.at(-1);
    if (avant && appareil && avant.appareil === appareil && memePeriode(debut, avant.fin, p.quand)) r[r.length - 1] = v;
    else {
      r.push(v);
      debut = p.quand;
    }
  }
  return r.reverse().map(({ fin: _, ...v }) => v);
}

/**
 * Réunit les versions du dépôt, celles de cet appareil et les versions nommées, de la plus récente à la plus ancienne.
 * Quand le dépôt répond, il suffit : de l'appareil ne restent que les états pas encore envoyés et ceux pris exprès.
 */
export function assembler(depot: Version[] | null, locales: Locale[], nommees: Nommee[]): Version[] {
  const envoye = depot?.[0]?.quand ?? 0;
  const r: (Version & { sha?: string })[] = [
    ...(depot ?? []),
    ...locales.filter((l) => !depot || l.scellee || l.quand > envoye).map((l) => ({ id: `l-${l.id}`, quand: l.quand, appareil: l.appareil, nom: '', chemin: l.origine, texte: l.texte, sha: l.sha })),
  ];
  for (const n of nommees) {
    const nomme = { nom: n.nom, fichier: n.id, texte: n.texte };
    const v = r.find((x) => x.id === n.de) ?? r.find((x) => !x.nom && x.sha === n.sha);
    if (v) Object.assign(v, nomme);
    else r.push({ id: `n-${n.id}`, quand: n.quand, appareil: n.appareil, chemin: n.origine, sha: n.sha, ...nomme });
  }
  return r.sort((a, b) => b.quand - a.quand).map(({ sha: _, ...v }) => v);
}

// ---------- Différences ----------
const lignes = (t: string) => t.replace(/^\uFEFF/, '').split(/\r?\n/);
/** Lignes ajoutées et retirées entre deux textes, sans compter les lignes vides ni la date de modification. */
export function compter(avant: string, apres: string): { plus: number; moins: number } {
  const utiles = (t: string) => lignes(t).filter((l) => l.trim() && !/^updated:/.test(l));
  let [plus, moins] = [0, 0];
  for (const d of diffIndices(utiles(avant), utiles(apres))) {
    moins += d.buffer1[1];
    plus += d.buffer2[1];
  }
  return { plus, moins };
}

export interface Morceau {
  lignes: string[];
  bloc: Bloc;
}
/** Suite de blocs : inchangé, disparu depuis, ajouté depuis, ou modifié. */
export type Ecart = { s: '='; a: Morceau; b: Morceau } | { s: '-'; a: Morceau } | { s: '+'; b: Morceau } | { s: '~'; a: Morceau; b: Morceau };
const morceaux = (l: string[]): Morceau[] => decouper(l).map((bloc) => ({ bloc, lignes: l.slice(bloc.debut, bloc.fin + 1) }));
const texteDe = (m: Morceau) => m.lignes.map((x) => x.trimEnd()).join('\n');

/** Compare deux corps de note, bloc par bloc. */
export function ecarts(avant: string[], apres: string[]): Ecart[] {
  const [A, B] = [morceaux(avant), morceaux(apres)];
  const r: Ecart[] = [];
  let [i, j] = [0, 0];
  const egaux = (jusqua: number) => {
    while (i < jusqua) r.push({ s: '=', a: A[i++]!, b: B[j++]! });
  };
  for (const d of diffIndices(A.map(texteDe), B.map(texteDe))) {
    egaux(d.buffer1[0]);
    const [m, p] = [A.slice(i, (i += d.buffer1[1])), B.slice(j, (j += d.buffer2[1]))];
    // Deux blocs de même nature, au même endroit : c'est le même, modifié.
    while (m.length && p.length && m[0]!.bloc.genre === p[0]!.bloc.genre) r.push({ s: '~', a: m.shift()!, b: p.shift()! });
    m.forEach((a) => r.push({ s: '-', a }));
    p.forEach((b) => r.push({ s: '+', b }));
  }
  egaux(A.length);
  return r;
}

/** Remet dans `apres` le bloc que donne l'écart `n`, sans toucher aux autres lignes. */
export function reprendre(apres: string[], l: Ecart[], n: number): string[] {
  const x = l[n]!;
  if (x.s === '~') return [...apres.slice(0, x.b.bloc.debut), ...x.a.lignes, ...apres.slice(x.b.bloc.fin + 1)];
  if (x.s !== '-') return apres;
  const enListe = (m: Morceau | undefined) => ['li', 'ol', 'todo'].includes(m?.bloc.genre ?? '') && ['li', 'ol', 'todo'].includes(x.a.bloc.genre);
  const voisin = (o: Ecart | undefined) => (o && o.s !== '-' ? o.b : undefined);
  const avant = l.slice(0, n).map(voisin).findLast(Boolean);
  const suivant = l.slice(n + 1).map(voisin).find(Boolean);
  const place = avant ? avant.bloc.fin + 1 : (suivant?.bloc.debut ?? apres.length);
  const reste = apres.slice(place);
  const debut = apres.slice(0, place);
  if (avant && !enListe(avant)) debut.push('');
  const colle = !reste.length || !reste[0]!.trim() || enListe(suivant);
  return [...debut, ...x.a.lignes, ...(colle ? [] : ['']), ...reste];
}

export type Mot = { t: string; s: '=' | '-' | '+' };
/** Texte d'une ligne sans ses marques, pour comparer ce qui se lit. */
export const lu = (t: string): string => t.replace(/!?\[\[(?:[^\]|\n]*\|)?([^\]\n]*)\]\]/g, '$1').replace(/ ?\[(due|rappel|repeat|completion):: *[^\]]*\]/g, '').replace(/^\s*(?:#{1,6}|>\s*(?:\[!\w+\][+-]?)?|[-*+](?: \[[ xX]\])?|\d+[.)])\s+/gm, '').replace(/[*_`]{1,3}(\S(?:.*?\S)?)[*_`]{1,3}/g, '$1');
/** Mots disparus et mots ajoutés ; les mots voisins de même sort forment un seul passage. */
export function mots(avant: string, apres: string): { avant: Mot[]; apres: Mot[] } {
  const couper = (t: string) => lu(t).match(/\S+\s*/g) ?? [];
  const [a, b] = [couper(avant), couper(apres)];
  const r = { avant: [] as Mot[], apres: [] as Mot[] };
  const mettre = (l: Mot[], t: string[], s: Mot['s']) => {
    if (!t.length) return;
    const brut = t.join('');
    const net = s === '=' ? brut : brut.trimEnd();
    l.push({ t: net, s });
    if (net !== brut) l.push({ t: brut.slice(net.length), s: '=' });
  };
  let [i, j] = [0, 0];
  for (const d of diffIndices(a.map((x) => x.trim()), b.map((x) => x.trim()))) {
    mettre(r.avant, a.slice(i, d.buffer1[0]), '=');
    mettre(r.apres, b.slice(j, d.buffer2[0]), '=');
    mettre(r.avant, a.slice(d.buffer1[0], (i = d.buffer1[0] + d.buffer1[1])), '-');
    mettre(r.apres, b.slice(d.buffer2[0], (j = d.buffer2[0] + d.buffer2[1])), '+');
  }
  mettre(r.avant, a.slice(i), '=');
  mettre(r.apres, b.slice(j), '=');
  return r;
}
/** Lignes de deux tableaux, chacune avec son sort. */
export function rangs(avant: string[], apres: string[]): { s: '=' | '-' | '+'; cases: string[] }[] | null {
  const [a, b] = [lireTableau(avant)?.cases, lireTableau(apres)?.cases];
  if (!a || !b) return null;
  const cle = (r: string[]) => r.join('|');
  const r: { s: '=' | '-' | '+'; cases: string[] }[] = [];
  let j = 0;
  let i = 0;
  for (const d of diffIndices(a.map(cle), b.map(cle))) {
    while (j < d.buffer2[0]) r.push({ s: '=', cases: b[j++]! });
    i = d.buffer1[0];
    for (const c of a.slice(i, i + d.buffer1[1])) r.push({ s: '-', cases: c });
    for (const c of b.slice(j, (j += d.buffer2[1]))) r.push({ s: '+', cases: c });
  }
  while (j < b.length) r.push({ s: '=', cases: b[j++]! });
  return r;
}
/** Propriétés qui n'ont plus la même valeur, avec leur valeur dans chaque texte. */
export function proprietesChangees(avant: string, apres: string, cachees: string[]): { cle: string; avant: string; apres: string }[] {
  const lire = (t: string) => new Map(champsDe(t).filter((c) => !cachees.includes(c.cle)).map((c) => [c.cle, c.items?.join(', ') ?? c.valeur]));
  const [a, b] = [lire(avant), lire(apres)];
  return [...new Set([...a.keys(), ...b.keys()])].map((cle) => ({ cle, avant: a.get(cle) ?? '', apres: b.get(cle) ?? '' })).filter((x) => x.avant !== x.apres);
}
/** Corps d'une note, sans en-tête ni titre, en lignes. */
export const corpsDe = (t: string, estNom: (titre: string) => boolean): string[] => separer(t, estNom).corps.replace(/\r\n/g, '\n').split('\n');
