// Ce que Cortex tire de l'organisation du coffre : modèles, note du jour, vues, favoris, onglets.
import { computed, effect, signal } from '@preact/signals';
import { dossierDe, fichierDe, joindre, nomDe, nomFichier } from './coeur/chemins.ts';
import { finDeLigne } from './coeur/md.ts';
import { formater, JOURNAL_FOURNI, MODELES_FOURNIS, remplir } from './coeur/modeles.ts';
import { champsDe, DISCRETES, ordreChoix, poser, valeursAnnoncees } from './coeur/proprietes.ts';
import { insererTache, jourLocal } from './coeur/taches.ts';
import { composerVues, titreLiees, valeur, VUES, vuesDe, type Vue, type VueGardee } from './coeur/vues.ts';
import {
  actives, boite, creerNote, dire, direErreur, dossierModeles, dossiers, ecrireJson, ecrireNote, estModele, fichiers, journal, lireJson, notes, pret, surDeplacement, viser, type NoteLue,
} from './etat.ts';
import { pf } from './plateforme/index.ts';
import { versTexte } from './coeur/octets.ts';

// ---------- Noms ----------
const cle = (t: string) => nomFichier(t).toLowerCase();
/** Vrai si ce titre est celui du fichier, aux accents et signes interdits près. */
export const memeNom = (chemin: string) => (titre: string): boolean => cle(titre) === cle(nomDe(chemin));
/** Nom d'une note : celui du fichier, avec les accents de son titre quand c'est le même. */
export const nomEcrit = (n: Pick<NoteLue, 'chemin' | 'titre'>): string => {
  const f = nomDe(n.chemin);
  return cle(n.titre) === cle(f) ? n.titre : f;
};
/** « 2026-12-22 » se lit « Mardi 22 décembre » ; le fichier, lui, garde son nom. */
const enDate = (nom: string): string | null => {
  const d = /^\d{4}-\d\d-\d\d$/.test(nom) ? new Date(`${nom}T12:00:00`) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const t = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).replace(/ 1 /, ' 1er ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};
/** Vrai si la note est celle d'un jour : la renommer la détacherait de sa date. */
export const estDuJour = (chemin: string): boolean => enDate(nomDe(chemin)) !== null;
/** Nom affiché. Ne jamais l'écrire dans un fichier : voir `nomEcrit`. */
export const nomNote = (n: Pick<NoteLue, 'chemin' | 'titre'>): string => enDate(nomDe(n.chemin)) ?? nomEcrit(n);
/** Pour ranger par nom : les jours dans l'ordre des dates. */
export const nomTri = (n: Pick<NoteLue, 'chemin' | 'titre'>): string => (estDuJour(n.chemin) ? nomDe(n.chemin) : nomEcrit(n));
export const nomDeChemin = (c: string): string => {
  const n = notes.value.get(c);
  return n ? nomNote(n) : (enDate(nomDe(c)) ?? nomDe(c));
};

// ---------- Modèles ----------
export interface Modele {
  nom: string;
  type: string;
  texte: string;
}
const tousModeles = computed((): Modele[] => {
  const l = [...notes.value.values()].filter((n) => dossierModeles.value && dossierDe(n.chemin) === dossierModeles.value);
  return l.map((n) => ({ nom: nomDe(n.chemin), type: valeur(n, 'type'), texte: n.texte }));
});
const periodique = (m: Modele) => Boolean(champsDe(m.texte).find((c) => c.cle === 'periode')?.valeur) || /^(daily|weekly|monthly|yearly|quotidien|hebdo|mensuel|annuel)/i.test(m.nom);
export const modeles = computed((): Modele[] => {
  const l = tousModeles.value.filter((m) => !periodique(m));
  const r = l.length ? l : Object.entries(MODELES_FOURNIS).map(([nom, texte]) => ({ nom, texte, type: champsDe(texte)[0]!.valeur }));
  const ordre = ['projet', 'client', 'cr', 'ressource'];
  const rang = (m: Modele) => ordre.indexOf(m.type) >>> 0;
  return r.sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom, 'fr'));
});
export const modeleDe = (type: string): Modele | undefined => modeles.value.find((m) => m.type === type);

/** Valeurs proposées pour une propriété : ordre connu, puis modèles, puis valeurs déjà utilisées. */
const annoncees = computed(() => {
  const r = new Map<string, Set<string>>();
  for (const m of tousModeles.value)
    for (const c of champsDe(m.texte)) {
      const l = valeursAnnoncees(c.commentaire);
      if (l.length > 1) r.set(c.cle, new Set([...(r.get(c.cle) ?? []), ...l]));
    }
  return r;
});
export const valeursDe = (c: string): string[] => {
  const base = [...new Set([...ordreChoix(c), ...(annoncees.value.get(c) ?? [])])];
  if (!base.length) return [];
  const vues = new Set(actives.value.map((n) => valeur(n, c)).filter(Boolean));
  return [...new Set([...base, ...[...vues].sort((a, b) => a.localeCompare(b, 'fr'))])];
};

const DESTINATIONS: Record<string, RegExp[]> = {
  projet: [/(^|[\s/])proje(c?ts?|ts?)$/i],
  client: [/(^|[\s/])clients?$/i],
  cr: [/(^|[\s/])commercial$/i, /(^|[\s/])(comptes? rendus?|r[ée]unions?)$/i],
  ressource: [/(^|[\s/])extern(e|al)$/i, /(^|[\s/])res+ources?$/i],
};
export const dossierPour = (type: string): string => {
  for (const re of DESTINATIONS[type] ?? []) {
    const l = dossiers.value.filter((d) => re.test(d.normalize('NFC')) && !/process/i.test(d));
    if (l.length) return l.sort((a, b) => a.split('/').length - b.split('/').length)[0]!;
  }
  return boite.value;
};

/** Crée une note, vide ou depuis un modèle, à la place que lui donne le coffre. `props` : propriétés déjà connues. */
export async function creerDepuis(m: Modele | null, titre: string, dossier: string, props: Record<string, string> = {}): Promise<string> {
  let t = titre.trim();
  if (m?.type === 'cr' && !/^\d{4}-\d\d-\d\d/.test(t)) t = `${jourLocal()} CR ${t}`.trim();
  const nom = nomFichier(t) || (m ? m.nom : 'Sans titre');
  const completer = (x: string) => Object.entries(props).reduce((y, [k, v]) => poser(y, k, v), x);
  if (!m) return creerNote(dossier, nom, completer(`# ${t || nom}\n\n`));
  let texte = remplir(m.texte, t || nom, new Date());
  const champs = champsDe(texte);
  // « Objet - Client » : le client est rempli s'il a déjà sa note.
  const client = / - ([^-]+?)(?: - |$)/.exec(nom)?.[1] ?? /\bCR (.+?) - /.exec(nom)?.[1];
  const noteClient = client && actives.value.find((n) => valeur(n, 'type') === 'client' && cle(nomDe(n.chemin)) === cle(client));
  if (noteClient && champs.some((c) => c.cle === 'client' && !c.valeur)) texte = poser(texte, 'client', `[[${nomDe(noteClient.chemin)}]]`);
  if (champs.some((c) => c.cle === 'created' && !c.valeur)) texte = poser(texte, 'created', jourLocal());
  texte = completer(texte);
  // Un client a son propre dossier, du même nom.
  return creerNote(m.type === 'client' && nomDe(dossier) !== nom ? joindre(dossier, nom) : dossier, nom, texte);
}

// ---------- Note du jour ----------
export const cheminDuJour = (d = new Date()): string => joindre(journal.value, `${jourLocal(d)}.md`);
export async function noteDuJour(): Promise<string> {
  const c = cheminDuJour();
  if (notes.value.has(c)) return c;
  const m = tousModeles.value.find((x) => champsDe(x.texte).some((p) => p.cle === 'periode' && p.valeur === 'daily') || /^(daily|quotidien|note du jour)/i.test(x.nom));
  return creerNote(journal.value, jourLocal(), remplir(m?.texte ?? JOURNAL_FOURNI, formater(new Date(), 'YYYY-MM-DD'), new Date()));
}
/** Ajoute une tâche à la note donnée, sinon à la note du jour. Rend le chemin de la note. */
export async function ajouterTache(ligne: string, vers = ''): Promise<string> {
  const chemin = vers || (await noteDuJour());
  const n = notes.value.get(chemin);
  if (!n) throw new Error('Cette note n’existe plus.');
  await ecrireNote(chemin, insererTache(n.texte, ligne), n.texte);
  return chemin;
}
/** Change une propriété, avec retour possible si `annonce` est donnée. */
export async function changerPropriete(chemin: string, c: string, v: string | string[] | null, annonce?: string): Promise<void> {
  const n = notes.value.get(chemin);
  if (!n) return;
  let t = poser(n.texte, c, v);
  if (t === n.texte) return;
  t = dater(t);
  const ecrit = await ecrireNote(chemin, t, n.texte);
  if (annonce) dire(annonce, { action: { nom: 'Annuler', faire: () => void ecrireNote(chemin, n.texte, ecrit).catch(direErreur) } });
}
/** Met « updated » au jour présent, si la note a cette propriété. */
export const dater = (texte: string): string => {
  const c = champsDe(texte).find((x) => x.cle === 'updated');
  return c && c.valeur !== jourLocal() ? poser(texte, 'updated', jourLocal()) : texte;
};
/** Ajoute une ligne à la fin d'une note, comme elle finit ses lignes. */
export async function ajouterLigne(chemin: string, ligne: string): Promise<void> {
  const n = notes.value.get(chemin);
  if (!n) return;
  const nl = finDeLigne(n.texte);
  await ecrireNote(chemin, dater(`${n.texte.trimEnd()}${nl}${nl}${ligne}${nl}`), n.texte);
}

// ---------- Vues ----------
const GARDEES = '.cortex/vues.json';
const fournies = signal<Vue[]>(VUES);
const gardees = signal<VueGardee[]>([]);
export const vues = computed(() => composerVues(fournies.value, gardees.value));
/** Vues utiles : celles qui ont des notes à montrer, et celles réglées dans Cortex. */
export const vuesVisibles = computed(() => {
  const types = new Set(actives.value.map((n) => valeur(n, 'type')));
  return vues.value.filter((v) => v.perso || types.has(v.type));
});
let marqueGardees: string | undefined;
effect(() => {
  const m = fichiers.value.get(GARDEES);
  if (m === marqueGardees) return;
  marqueGardees = m;
  void lireJson<VueGardee[]>(GARDEES).then((l) => void (gardees.value = Array.isArray(l) ? l.filter((v) => typeof v?.id === 'string' && typeof v.type === 'string' && typeof v.nom === 'string' && Array.isArray(v.colonnes)) : []));
});
const poserGardees = (l: VueGardee[]): Promise<void> => {
  gardees.value = l;
  return ecrireJson(GARDEES, l);
};
export const garderVue = (v: VueGardee): Promise<void> => poserGardees(gardees.value.some((x) => x.id === v.id) ? gardees.value.map((x) => (x.id === v.id ? v : x)) : [...gardees.value, v]);
/** Retire une vue ; les notes ne changent pas. Rend de quoi la remettre. */
export async function retirerVue(v: Vue): Promise<() => Promise<void>> {
  const avant = gardees.value;
  const autres = avant.filter((x) => x.id !== v.id);
  await poserGardees(fournies.value.some((x) => x.id === v.id) ? [...autres, { ...v, retiree: true }] : autres);
  return () => poserGardees(avant);
}
/** Types de notes du coffre, du plus courant au plus rare. */
export const typesPresents = computed((): [string, number][] => {
  const m = new Map<string, number>();
  for (const n of actives.value) {
    const t = valeur(n, 'type');
    if (t) m.set(t, (m.get(t) ?? 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
});
/** Propriétés que portent les notes d'un type, ou que prévoit son modèle. */
export const colonnesDe = (type: string): string[] => {
  const r = new Set(tousModeles.value.filter((m) => m.type === type).flatMap((m) => champsDe(m.texte).map((c) => c.cle)));
  for (const n of actives.value) if (valeur(n, 'type') === type) n.proprietes.forEach(([k]) => r.add(k));
  return [...r].filter((k) => !DISCRETES.includes(k) && !['transcription', 'page', 'aliases', 'title', 'tags'].includes(k));
};
let marquesBases = '';
effect(() => {
  const l = [...fichiers.value].filter(([c]) => c.endsWith('.base'));
  const m = l.join();
  if (m === marquesBases) return;
  marquesBases = m;
  void Promise.all(l.map(async ([c]) => {
    const o = await pf.lire(c);
    return { nom: fichierDe(c).replace(/\.base$/, ''), texte: (o && versTexte(o)) || '' };
  })).then((b) => void (fournies.value = vuesDe(b)), () => {});
});

// ---------- Corbeille ----------
/** Fichiers supprimés sur cet appareil, du plus récent au plus ancien. */
export const jetees = signal<{ chemin: string; quand: number }[]>([]);
export const relireCorbeille = async (): Promise<void> => void (jetees.value = (await pf.corbeille()).sort((a, b) => b.quand - a.quand || a.chemin.localeCompare(b.chemin, 'fr')));
let attenteCorbeille: ReturnType<typeof setTimeout>;
effect(() => {
  if (!pret.value || !fichiers.value) return;
  clearTimeout(attenteCorbeille);
  attenteCorbeille = setTimeout(() => void relireCorbeille().catch(() => {}), 400);
});

// ---------- Favoris, partagés entre appareils ----------
const FAVORIS = '.cortex/favoris.json';
export const favoris = signal<string[]>([]);
let marqueFavoris: string | undefined;
effect(() => {
  const m = fichiers.value.get(FAVORIS);
  if (m === marqueFavoris) return;
  marqueFavoris = m;
  void lireJson<string[]>(FAVORIS).then((l) => void (favoris.value = Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []));
});
const poserFavoris = (l: string[]) => {
  favoris.value = l;
  void ecrireJson(FAVORIS, l).catch(direErreur);
};
export const basculerFavori = (c: string): void => poserFavoris(favoris.value.includes(c) ? favoris.value.filter((x) => x !== c) : [...favoris.value, c]);

// ---------- Onglets ----------
const ONGLETS = 'cortex:onglets';
const lus = (): string[] => {
  try {
    const l = JSON.parse(localStorage.getItem(ONGLETS) ?? '[]') as unknown;
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
export const onglets = signal<string[]>(lus());
/** Note ouverte à côté de la note courante. */
export const cote = signal<string | null>(null);
effect(() => {
  const v = JSON.stringify(onglets.value);
  try {
    localStorage.setItem(ONGLETS, v);
  } catch {
    // Les onglets durent le temps de la session.
  }
});
export const MAX_ONGLETS = 6;
export function gardeOnglet(c: string): void {
  if (!onglets.value.includes(c)) onglets.value = [...onglets.value, c].slice(-MAX_ONGLETS);
  if (cote.value === c) cote.value = null;
}
surDeplacement.add((de, vers) => {
  const suivre = (l: string[]) => l.flatMap((x) => (x === de ? vers ?? [] : x));
  if (onglets.value.includes(de)) onglets.value = suivre(onglets.value);
  if (favoris.value.includes(de)) poserFavoris(suivre(favoris.value));
  if (cote.value === de) cote.value = vers;
});

// ---------- Liens ----------
const RATTACHE = ['client', 'projet', 'parent'];
const rattachee = (n: NoteLue, c: string) => n.chemin !== c && n.proprietes.some(([k, v]) => RATTACHE.includes(k) && v && viser(v) === c);
/** Notes rattachées à `c` par une propriété, rangées sous leur titre ; les projets d'abord. */
export function liees(c: string): [string, NoteLue[]][] {
  const m = new Map<string, NoteLue[]>();
  for (const n of actives.value) {
    if (!rattachee(n, c)) continue;
    const t = titreLiees(valeur(n, 'type'));
    m.set(t, [...(m.get(t) ?? []), n]);
  }
  const jour = (n: NoteLue) => valeur(n, 'echeance') || valeur(n, 'date') || '9';
  const rang = (t: string) => ['Projets liés', 'Clients liés', 'Comptes rendus liés', 'Ressources liées'].indexOf(t) >>> 0;
  return [...m].sort(([a], [b]) => rang(a) - rang(b)).map(([t, l]) => [t, l.sort((a, b) => jour(a).localeCompare(jour(b)))]);
}
/** Noms des notes d'un type, pour les listes à choisir. */
const nomsParType = computed(() => {
  const m = new Map<string, string[]>();
  for (const n of actives.value) {
    const t = valeur(n, 'type');
    if (t) m.set(t, [...(m.get(t) ?? []), n.chemin]);
  }
  for (const l of m.values()) l.sort((a, b) => nomDe(a).localeCompare(nomDe(b), 'fr'));
  return m;
});
export const notesDuType = (t: string | undefined): string[] => nomsParType.value.get(t ?? '') ?? [];
/** Notes qui citent `c` dans leur texte, avec la phrase où elles le font. Celles qui lui sont rattachées sont montrées à part. */
export function citations(c: string): { n: NoteLue; extrait: string }[] {
  return actives.value.flatMap((n) => {
    if (n.chemin === c || !n.liens.some((l) => viser(l) === c) || rattachee(n, c)) return [];
    const l = n.corps.split('\n').find((x) => [...x.matchAll(/\[\[([^\]|#\n]+)/g)].some((m) => viser(m[1]!.trim()) === c));
    return [{ n, extrait: l ?? '' }];
  });
}
export { estModele };
