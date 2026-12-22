// Ce que Cortex tire de l'organisation du coffre : modèles, note du jour, vues, favoris, onglets.
import { computed, effect, signal } from '@preact/signals';
import { dossierDe, fichierDe, joindre, nomDe, nomFichier } from './coeur/chemins.ts';
import { finDeLigne } from './coeur/md.ts';
import { formater, JOURNAL_FOURNI, MODELES_FOURNIS, remplir } from './coeur/modeles.ts';
import { champsDe, ordreChoix, poser, valeursAnnoncees } from './coeur/proprietes.ts';
import { insererTache, jourLocal } from './coeur/taches.ts';
import { valeur, VUES, vuesDe, type Vue } from './coeur/vues.ts';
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
export const nomNote = (n: Pick<NoteLue, 'chemin' | 'titre'>): string => {
  const f = nomDe(n.chemin);
  return cle(n.titre) === cle(f) ? n.titre : f;
};
export const nomDeChemin = (c: string): string => {
  const n = notes.value.get(c);
  return n ? nomNote(n) : nomDe(c);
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
  const rang = (m: Modele) => (ordre.indexOf(m.type) + 5) % 5 || 9;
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

/** Crée une note, vide ou depuis un modèle, à la place que lui donne le coffre. */
export async function creerDepuis(m: Modele | null, titre: string, dossier: string): Promise<string> {
  let t = titre.trim();
  if (m?.type === 'cr' && !/^\d{4}-\d\d-\d\d/.test(t)) t = `${jourLocal()} CR ${t}`.trim();
  const nom = nomFichier(t) || (m ? m.nom : 'Sans titre');
  if (!m) return creerNote(dossier, nom, `# ${t || nom}\n\n`);
  let texte = remplir(m.texte, t || nom, new Date());
  const champs = champsDe(texte);
  // « Objet - Client » : le client est rempli s'il a déjà sa fiche.
  const client = / - ([^-]+?)(?: - |$)/.exec(nom)?.[1] ?? /\bCR (.+?) - /.exec(nom)?.[1];
  const fiche = client && actives.value.find((n) => valeur(n, 'type') === 'client' && cle(nomDe(n.chemin)) === cle(client));
  if (fiche && champs.some((c) => c.cle === 'client' && !c.valeur)) texte = poser(texte, 'client', `[[${nomDe(fiche.chemin)}]]`);
  if (champs.some((c) => c.cle === 'created' && !c.valeur)) texte = poser(texte, 'created', jourLocal());
  // Une fiche client a son propre dossier, du même nom.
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
export const vues = signal<Vue[]>(VUES);
let marquesBases = '';
effect(() => {
  const l = [...fichiers.value].filter(([c]) => c.endsWith('.base'));
  const m = l.join();
  if (m === marquesBases) return;
  marquesBases = m;
  void Promise.all(l.map(async ([c]) => {
    const o = await pf.lire(c);
    return { nom: fichierDe(c).replace(/\.base$/, ''), texte: (o && versTexte(o)) || '' };
  })).then((b) => void (vues.value = vuesDe(b)), () => {});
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
/** Notes qui citent `c`, avec la phrase où elles le font. */
export function citations(c: string): { n: NoteLue; extrait: string }[] {
  return actives.value.flatMap((n) => {
    if (n.chemin === c || !n.liens.some((l) => viser(l) === c)) return [];
    const l = n.corps.split('\n').find((x) => [...x.matchAll(/\[\[([^\]|#\n]+)/g)].some((m) => viser(m[1]!.trim()) === c));
    return [{ n, extrait: l ?? '' }];
  });
}
export { estModele };
