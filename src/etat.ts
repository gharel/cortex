// État de l'application : notes en mémoire, écritures protégées, synchro.
import { computed, effect, signal } from '@preact/signals';
import MiniSearch from 'minisearch';
import { cheminConflit, cheminLibre, dossierDe, estNote, ignore, joindre, nomDe, nomFichier } from './coeur/chemins.ts';
import { ConnexionFinie } from './coeur/connexion.ts';
import { fusionner } from './coeur/fusion.ts';
import { analyser, indexer, type Note, type Tache } from './coeur/md.ts';
import { empreinte, versOctets, versTexte } from './coeur/octets.ts';
import { dossiersCites } from './coeur/modeles.ts';
import { cocher, jourLocal, modifierTache, saisieDe, type Saisie } from './coeur/taches.ts';
import { pf } from './plateforme/index.ts';
import { reglages } from './reglages.ts';
import { valeur } from './coeur/vues.ts';

export interface NoteLue extends Note {
  texte: string;
  sha: string;
}
/** null : aucun dossier choisi ; undefined : on ne sait pas encore. */
export const ouvert = signal<string | null | undefined>(undefined);
export const pret = signal(false);
export const notes = signal<Map<string, NoteLue>>(new Map());
/** Tous les fichiers, avec leur marque de version ; les notes illisibles en UTF-8 sont rangées ici aussi. */
export const fichiers = signal<Map<string, string>>(new Map());
export const avis = signal<{ texte: string; erreur?: boolean; action?: { nom: string; faire: () => void } } | null>(null);

let minuterie: ReturnType<typeof setTimeout>;
export function dire(texte: string, o: { erreur?: boolean; action?: { nom: string; faire: () => void } } = {}): void {
  avis.value = { texte, ...o };
  clearTimeout(minuterie);
  minuterie = setTimeout(() => (avis.value = null), o.erreur || o.action ? 8000 : 3000);
}
export const direErreur = (e: unknown): void => dire(e instanceof Error ? e.message : String(e), { erreur: true });

// ---------- Recherche ----------
const plat = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const index = new MiniSearch<NoteLue & { id: string; nom: string }>({
  fields: ['titre', 'nom', 'etiquettes', 'corps'],
  extractField: (d, f) => (f === 'etiquettes' ? d.etiquettes.join(' ') : (d[f as 'titre'] as string)),
  processTerm: (t) => plat(t) || null,
  searchOptions: { prefix: (t) => t.length > 2, fuzzy: (t) => (t.length > 4 ? 0.2 : false), boost: { titre: 4, nom: 3, etiquettes: 2 } },
});
export function chercher(q: string, tous = true): NoteLue[] {
  return index.search(q, { combineWith: tous ? 'AND' : 'OR' }).flatMap((r) => (estModele(r.id as string) ? [] : notes.value.get(r.id as string) ?? []));
}

export interface Trouvee {
  n: NoteLue;
  /** Morceaux du titre et du passage trouvé ; `oui` pour les mots à surligner. */
  titre: Morceau[];
  extrait: Morceau[];
}
export type Morceau = { t: string; oui: boolean };
const surligner = (t: string, mots: Set<string>): Morceau[] => t.split(/([\p{L}\p{N}]+)/u).filter(Boolean).map((x) => ({ t: x, oui: mots.has(plat(x)) }));
/** Texte lisible d'une note : ni balises de lien, ni champs de tâche, ni signes de mise en forme. */
export const lisible = (corps: string): string =>
  corps.replace(/^# .*$/m, '').replace(/!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\)|\[!\w+\][+-]?/g, '').replace(/\[\[(?:[^\]|\n]*\|)?([^\]\n]*)\]\]/g, '$1').replace(/\[[a-z]+:: *[^\]]*\]/g, '').replace(/^\s*(?:#{1,6}|>|[-*+](?: \[[ xX]\])?)\s+/gm, '').replace(/[*_`|]+|-{3,}/g, ' ').replace(/\s+/g, ' ').trim();
/** Début d'une note, une idée par ligne : ni titres, ni tableau brut, ni lignes vides. */
export const enLignes = (corps: string, max = 6): string =>
  corps.split('\n').filter((l) => !/^\s*(#{1,6} |\|?[\s|:-]+$)/.test(l)).map((l) => lisible(/^\s*\|/.test(l) ? l.split('|').map((x) => x.trim()).filter(Boolean).join(', ') : l)).filter(Boolean).slice(0, max).join('\n');
const MOTS_VIDES = new Set('avec avoir cette comme dans depuis elle elles encore entre etre faire fait leur leurs mais meme moins notre nous plus pour quand quel quelle sans selon sera sont sous tous tout toute toutes tres votre vers voir jour note notes completer'.split(' '));
/** Note à relier peut-être : citée par son nom sans lien, sinon celle qui partage le plus de mots peu courants. */
export function aRelier(n: NoteLue): { n: NoteLue; raison: string } | null {
  if (estModele(n.chemin)) return null;
  const lies = new Set([n.chemin, ...liens.value.flatMap(([a, b]) => (a === n.chemin ? [b] : b === n.chemin ? [a] : []))]);
  const bonnes = (x: NoteLue) => !lies.has(x.chemin) && x.chemin.includes('/') && dossierDe(x.chemin) !== boite.value && actives.value.includes(x) && valeur(x, 'type') !== 'journal';
  const mot = (x: string) => ` ${plat(x).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const t = lisible(n.corps);
  const plein = mot(t);
  const citee = actives.value.find((x) => bonnes(x) && nomDe(x.chemin).length > 4 && plein.includes(mot(nomDe(x.chemin))));
  if (citee) return { n: citee, raison: 'Ta note cite son nom, sans lien.' };
  const compte = new Map<string, number>();
  const ecrit = new Map<string, string>();
  for (const x of `${n.titre} ${n.titre} ${t}`.match(/[\p{L}]{4,}/gu) ?? []) {
    const m = plat(x);
    if (MOTS_VIDES.has(m)) continue;
    compte.set(m, (compte.get(m) ?? 0) + 1);
    if (!ecrit.has(m)) ecrit.set(m, x.toLowerCase());
  }
  const mots = [...compte].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([m]) => m);
  if (mots.length < 4) return null;
  const r = index.search(mots.join(' '), { combineWith: 'OR', prefix: false, fuzzy: false }).slice(0, 12);
  for (const x of r) {
    const v = notes.value.get(x.id as string);
    const communs = mots.filter((m) => x.terms.includes(m)).sort((a, b) => b.length - a.length);
    if (v && bonnes(v) && communs.length >= 4) return { n: v, raison: `Mots en commun : ${communs.slice(0, 4).map((m) => ecrit.get(m)).join(', ')}.` };
  }
  return null;
}
/** Dossier où sont rangées les notes qui ressemblent le plus à celle-ci. */
export function dossierProbable(n: NoteLue): string | null {
  const q = `${n.titre} ${n.corps.slice(0, 400)}`.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((m) => m.length > 3 && !MOTS_VIDES.has(plat(m))).join(' ');
  const x = q && chercher(q, false).find((y) => y !== n && dossierDe(y.chemin) && dossierDe(y.chemin) !== boite.value && actives.value.includes(y) && !y.chemin.startsWith(`${journal.value}/`));
  return x ? dossierDe(x.chemin) : null;
}

/** Résultats avec le passage où se trouvent les mots cherchés. */
export function trouver(q: string, max: number): { total: number; liste: Trouvee[] } {
  const r = index.search(q, { combineWith: 'AND' }).filter((x) => !estModele(x.id as string));
  return {
    total: r.length,
    liste: r.slice(0, max).flatMap((x) => {
      const n = notes.value.get(x.id as string);
      if (!n) return [];
      const mots = new Set(x.terms);
      const t = lisible(n.corps);
      let i = -1;
      for (const m of t.matchAll(/[\p{L}\p{N}]+/gu)) if (mots.has(plat(m[0]))) { i = m.index; break; }
      const debut = i < 45 ? 0 : t.lastIndexOf(' ', i - 35) + 1;
      const passage = i < 0 ? '' : `${debut ? '… ' : ''}${t.slice(debut, debut + 130)}${t.length > debut + 130 ? '…' : ''}`;
      return [{ n, titre: surligner(nomFichier(n.titre).toLowerCase() === nomFichier(nomDe(n.chemin)).toLowerCase() ? n.titre : nomDe(n.chemin), mots), extrait: surligner(passage, mots) }];
    }),
  };
}

// ---------- Dérivés ----------
export const chemins = computed(() => [...notes.value.keys()]);
const resolution = computed(() => indexer(chemins.value));
export const viser = (cible: string): string | undefined => resolution.value(cible);
const plie = (c: string) => c.normalize('NFC').toLowerCase();
/** Fichiers rangés par nom : une cible se trouve sans parcourir tout le coffre. */
const parNomDeFichier = computed(() => {
  const m = new Map<string, string[]>();
  for (const c of fichiers.value.keys()) {
    const nom = plie(c).split('/').pop()!;
    const deja = m.get(nom);
    if (deja) deja.push(c);
    else m.set(nom, [c]);
  }
  return m;
});
export const viserMedia = (cible: string): string | undefined => {
  const n = plie(cible);
  return parNomDeFichier.value.get(n.split('/').pop()!)?.find((c) => plie(c) === n || plie(c).endsWith(`/${n}`));
};
export const liens = computed(() => {
  const r: [string, string][] = [];
  for (const n of notes.value.values())
    for (const l of estModele(n.chemin) ? [] : n.liens) {
      const c = viser(l);
      if (c && c !== n.chemin) r.push([n.chemin, c]);
    }
  return r;
});
/** Dossiers voulus même vides, choisis au premier lancement et partagés entre appareils. */
export const DOSSIERS_VOULUS = '.cortex/dossiers.json';
const dossiersVoulus = signal<string[]>([]);
let marqueVoulus: string | undefined;
effect(() => {
  const m = fichiers.value.get(DOSSIERS_VOULUS);
  if (m === marqueVoulus) return;
  marqueVoulus = m;
  void lireJson<string[]>(DOSSIERS_VOULUS).then((l) => void (dossiersVoulus.value = Array.isArray(l) ? l.filter((x) => typeof x === 'string' && x && !x.startsWith('.')) : []));
});
export const dossiers = computed(() => {
  const r = new Set<string>();
  for (const c of fichiers.value.keys()) if (!c.startsWith('.')) for (let d = dossierDe(c); d; d = dossierDe(d)) r.add(d);
  // Git ne garde pas les dossiers vides : ceux que citent les consignes du coffre restent proposés.
  for (const c of dossiersVoulus.value) for (let d = c; d; d = dossierDe(d)) r.add(d);
  for (const c of dossiersCites(notes.value.get('AGENTS.md')?.texte ?? '')) for (let d = c; d; d = dossierDe(d)) r.add(d);
  return [...r].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
});
export const DOSSIERS_NEUFS = ['À trier', 'Projets', 'Clients', 'Ressources', 'Archives', 'Journal'];
const nomme = (re: RegExp) => dossiers.value.find((d) => re.test(d.normalize('NFC')));
export const boite = computed(() => reglages.value.boite || nomme(/(^|[\s/])(inbox|[àa] trier)$/i) || 'À trier');
export const archives = computed(() => reglages.value.archives || nomme(/(^|[\s/])archives?$/i) || 'Archives');
export const journal = computed(() => reglages.value.journal || nomme(/(^|[\s/])(daily|quotidien)$/i) || nomme(/(^|[\s/])journal$/i) || 'Journal');
export const dossierModeles = computed(() => reglages.value.modeles || nomme(/(^|[\s/])(templates?|mod[eè]les)$/i) || '');
const dans = (c: string, d: string) => d !== '' && c.startsWith(`${d}/`);
export const estModele = (c: string): boolean => dans(c, dossierModeles.value);
/** « 10 notes », « 10 notes et 4 modèles » : les modèles sont comptés à part partout, comme dans « Toutes les notes ». */
export function compteNotes(): string {
  const m = [...notes.value.keys()].filter(estModele).length;
  const n = notes.value.size - m;
  return `${n} ${n > 1 ? 'notes' : 'note'}${m ? ` et ${m} ${m > 1 ? 'modèles' : 'modèle'}` : ''}`;
}
/** Notes vivantes : ni modèle, ni archive. Seules à compter pour les tâches, les rappels et les vues. */
export const actives = computed(() => [...notes.value.values()].filter((n) => !estModele(n.chemin) && !dans(n.chemin, archives.value)));
/** Note où allaient les tâches ajoutées depuis Aujourd'hui avant la 1.0.0. */
export const NOTE_TACHES = 'Taches';
// La note d'accueil du dossier (« Inbox.md » dans « 10 INBOX ») et celle des tâches ne sont pas à trier.
export const aTrier = computed(() => {
  const exclues = [nomDe(boite.value).toLowerCase(), nomDe(boite.value).toLowerCase().replace(/^\d+\s+/, ''), NOTE_TACHES.toLowerCase()];
  return [...notes.value.values()].filter((n) => dossierDe(n.chemin) === boite.value && !exclues.includes(nomDe(n.chemin).toLowerCase()))
    .sort((a, b) => a.titre.localeCompare(b.titre, 'fr', { numeric: true }));
});
const modifs = signal<string[]>([]);
/** Date que porte une note : sa modification, sinon sa création. */
export const dateDe = (n: NoteLue): string => valeur(n, 'updated') || valeur(n, 'created') || valeur(n, 'date');
/** Modifiées sur cet appareil, puis selon la date qu'elles portent. */
export const recentes = computed(() => {
  const ici = modifs.value.flatMap((c) => notes.value.get(c) ?? []);
  const autres = actives.value.filter((n) => dateDe(n) && !ici.includes(n)).sort((a, b) => dateDe(b).localeCompare(dateDe(a)));
  return [...ici.filter((n) => actives.value.includes(n)), ...autres].filter((n) => dossierDe(n.chemin) !== boite.value).slice(0, 8);
});
try {
  modifs.value = JSON.parse(localStorage.getItem('cortex:recentes') ?? '[]') as string[];
} catch {
  // Liste vide.
}
function noterRecente(c: string): void {
  modifs.value = [c, ...modifs.value.filter((x) => x !== c)].slice(0, 20);
  localStorage.setItem('cortex:recentes', JSON.stringify(modifs.value));
}

// ---------- Lecture ----------
function poser(m: Map<string, NoteLue>, chemin: string, n: NoteLue | null): void {
  if (index.has(chemin)) index.discard(chemin);
  if (n) {
    m.set(chemin, n);
    index.add({ ...n, id: chemin, nom: nomDe(chemin) });
  } else m.delete(chemin);
}
async function lireNote(chemin: string): Promise<NoteLue | null> {
  const o = await pf.lire(chemin);
  const t = o && versTexte(o);
  return o && t !== null ? { ...analyser(chemin, t), texte: t, sha: await empreinte(o) } : null;
}
let lecture: Promise<void> = Promise.resolve();
/** Relit ce qui a changé sur le disque ou par la synchro. */
export function relire(): Promise<void> {
  return (lecture = lecture.catch(() => {}).then(async () => {
    const liste = new Map((await pf.lister()).filter((f) => !ignore(f.chemin)).map((f) => [f.chemin, f.marque]));
    const avant = fichiers.value;
    const changes = [...liste].filter(([c, m]) => estNote(c) && avant.get(c) !== m).map(([c]) => c);
    const partis = [...notes.value.keys()].filter((c) => !liste.has(c));
    const lues = await Promise.all(changes.map(async (c) => [c, await lireNote(c)] as const));
    if (changes.length || partis.length) {
      const m = new Map(notes.value);
      partis.forEach((c) => poser(m, c, null));
      lues.forEach(([c, n]) => poser(m, c, n));
      notes.value = m;
    }
    if (liste.size !== avant.size || [...liste].some(([c, m]) => avant.get(c) !== m)) fichiers.value = liste;
    pret.value = true;
  }));
}

// ---------- Écriture ----------
let file: Promise<unknown> = Promise.resolve();
const enFile = <T>(f: () => Promise<T>): Promise<T> => {
  const p = file.catch(() => {}).then(f);
  file = p;
  return p;
};
/** Prévenus de chaque note écrite, avec son texte d'avant (null si elle est neuve) : les versions en partent. */
export const surEcriture = new Set<(chemin: string, avant: string | null, apres: string) => void>();
const pris = (c: string) => [...fichiers.value.keys()].some((x) => x.toLowerCase() === c.toLowerCase());

/**
 * Écrit une note en partant du texte `base` affiché à l'écran. Si le fichier a changé entre-temps, les deux
 * versions sont fusionnées, ou l'autre est gardée à part. Rend le texte réellement écrit.
 */
export const ecrireNote = (chemin: string, texte: string, base: string): Promise<string> =>
  enFile(async () => {
    for (let i = 0; i < 5; i++) {
      const actuelle = await lireNote(chemin);
      let final = texte;
      if (actuelle && actuelle.texte !== base && actuelle.texte !== texte) {
        const f = fusionner(texte, base, actuelle.texte);
        if (f === null) {
          const copie = cheminConflit(chemin, 'autre version', new Date(), pris);
          await pf.ecrire(copie, versOctets(actuelle.texte), '');
          dire(`Cette note a changé ailleurs : l’autre version est gardée dans « ${nomDe(copie)} ».`);
        } else final = f;
      }
      if (actuelle?.texte === final || (await pf.ecrire(chemin, versOctets(final), actuelle?.sha ?? ''))) {
        if (actuelle?.texte !== final) surEcriture.forEach((f) => f(chemin, actuelle?.texte ?? null, final));
        await relire();
        noterRecente(chemin);
        bientot();
        return final;
      }
    }
    throw new Error('La note change sans cesse sur le disque : elle n’a pas été enregistrée.');
  });

export const creerNote = (dossier: string, nom: string, texte: string): Promise<string> =>
  enFile(async () => {
    const chemin = cheminLibre(joindre(dossier, `${nom}.md`), pris);
    if (!(await pf.ecrire(chemin, versOctets(texte), ''))) throw new Error('Ce fichier existe déjà.');
    surEcriture.forEach((f) => f(chemin, null, texte));
    await relire();
    noterRecente(chemin);
    bientot();
    return chemin;
  });

export const ecrireMedia = (dossier: string, nom: string, octets: Uint8Array): Promise<string> =>
  enFile(async () => {
    const chemin = cheminLibre(joindre(dossier, nom), pris);
    if (!(await pf.ecrire(chemin, octets, ''))) throw new Error('Ce fichier existe déjà.');
    await relire();
    return chemin;
  });

export const supprimer = (chemin: string): Promise<void> =>
  enFile(async () => {
    const o = await pf.lire(chemin);
    if (o && !(await pf.supprimer(chemin, await empreinte(o), chemin.startsWith('.cortex/')))) throw new Error('Le fichier vient de changer : il n’a pas été supprimé.');
    await relire();
    bientot();
  });

/** Remet un fichier de la corbeille à sa place. Rend son chemin. */
export const restaurer = (chemin: string): Promise<string> =>
  enFile(async () => {
    const c = await pf.restaurer(chemin);
    await relire();
    bientot();
    return c;
  });
/** Met une note à la corbeille, avec retour possible tant que le message est affiché. */
export async function supprimerNote(n: NoteLue, retour?: (chemin: string) => void): Promise<void> {
  const avant = new Set((await pf.corbeille()).map((x) => x.chemin));
  await supprimer(n.chemin);
  const jetee = (await pf.corbeille()).find((x) => !avant.has(x.chemin))?.chemin ?? n.chemin;
  surDeplacement.forEach((f) => f(n.chemin, null));
  dire('Note dans la corbeille.', { action: { nom: 'Annuler', faire: () => void restaurer(jetee).then(async (c) => retour?.(c === n.chemin ? c : await deplacer(c, n.chemin)), direErreur) } });
}
/** Prévenus quand une note change de chemin, ou disparaît (null) : onglets, favoris. */
export const surDeplacement = new Set<(de: string, vers: string | null) => void>();

/** Déplace ou renomme une note, puis met à jour les liens qui ne la trouveraient plus. */
export async function deplacer(de: string, vers: string): Promise<string> {
  const n = notes.value.get(de);
  if (!n) throw new Error('Cette note n’existe plus.');
  const citent = [...notes.value.values()].filter((x) => x.liens.some((l) => viser(l) === de)).map((x) => ({ chemin: x.chemin, liens: x.liens.filter((l) => viser(l) === de) }));
  const arrivee = await enFile(async () => {
    const libre = de.toLowerCase() === vers.toLowerCase() ? vers : cheminLibre(vers, pris);
    // La nouvelle note est écrite avant que l'ancienne parte : une coupure laisse un double, jamais un trou.
    if (!(await pf.ecrire(libre, versOctets(n.texte), ''))) throw new Error('Un fichier porte déjà ce nom.');
    if (!(await pf.supprimer(de, n.sha, true))) {
      await pf.supprimer(libre, n.sha, true);
      throw new Error('La note vient de changer : réessaie.');
    }
    await relire();
    bientot();
    return libre;
  });
  surDeplacement.forEach((f) => f(de, arrivee));
  for (const c of citent) {
    const chemin = c.chemin === de ? arrivee : c.chemin;
    const texte = notes.value.get(chemin)?.texte;
    if (!texte) continue;
    let t = texte;
    for (const l of c.liens)
      if (viser(l) !== arrivee) {
        const cible = viser(nomDe(arrivee)) === arrivee && !l.includes('/') ? nomDe(arrivee) : arrivee.replace(/\.md$/i, '');
        t = t.replace(/\[\[([^\]|#\n]+)/g, (tout, x: string) => (x.trim() === l ? `[[${cible}` : tout));
      }
    if (t !== texte) await ecrireNote(chemin, t, texte);
  }
  return arrivee;
}

export async function cocherTache(chemin: string, t: Tache, faite: boolean): Promise<void> {
  const n = notes.value.get(chemin);
  if (!n) return;
  try {
    const ecrit = await ecrireNote(chemin, cocher(n.texte, t, faite, jourLocal()), n.texte);
    if (faite) dire('Tâche faite.', { action: { nom: 'Annuler', faire: () => void ecrireNote(chemin, n.texte, ecrit).catch(direErreur) } });
  } catch (e) {
    direErreur(e);
    notes.value = new Map(notes.value); // la case revient à l'état réel
  }
}

/** Change ou retire une tâche, avec retour possible. */
export async function changerTache(chemin: string, t: Tache, s: Saisie | null): Promise<void> {
  const n = notes.value.get(chemin);
  if (!n) return;
  const texte = modifierTache(n.texte, t, s, jourLocal());
  if (texte === n.texte) return;
  const ecrit = await ecrireNote(chemin, texte, n.texte);
  dire(s ? 'Tâche modifiée.' : 'Tâche supprimée.', { action: { nom: 'Annuler', faire: () => void ecrireNote(chemin, n.texte, ecrit).catch(direErreur) } });
}

/** Donne le même jour à plusieurs tâches, avec un seul retour possible pour toutes. */
export async function reporterTaches(l: { n: NoteLue; t: Tache }[], jour: string, annonce: string): Promise<void> {
  const retours: [string, string, string][] = [];
  try {
    for (const chemin of new Set(l.map((x) => x.n.chemin))) {
      const n = notes.value.get(chemin);
      if (!n) continue;
      const texte = l.filter((x) => x.n.chemin === chemin).reduce((s, { t }) => modifierTache(s, t, { ...saisieDe(t), echeance: jour, ...(!jour && { heure: '', repeter: '' }) }, jourLocal()), n.texte);
      if (texte !== n.texte) retours.push([chemin, n.texte, await ecrireNote(chemin, texte, n.texte)]);
    }
  } finally {
    if (retours.length) dire(annonce, { action: { nom: 'Annuler', faire: () => void Promise.all(retours.map(([c, avant, ecrit]) => ecrireNote(c, avant, ecrit))).catch(direErreur) } });
  }
}

// ---------- JSON partagé entre appareils (.cortex) ----------
export async function lireJson<T>(chemin: string): Promise<T | null> {
  const o = await pf.lire(chemin);
  try {
    return o ? (JSON.parse(versTexte(o) ?? '') as T) : null;
  } catch {
    return null;
  }
}
export const ecrireJson = (chemin: string, v: unknown): Promise<void> =>
  enFile(async () => {
    const o = await pf.lire(chemin);
    if (!(await pf.ecrire(chemin, versOctets(JSON.stringify(v, null, 2) + '\n'), o ? await empreinte(o) : ''))) throw new Error('Enregistrement interrompu : réessaie.');
    await relire();
    bientot();
  });

// ---------- Synchro ----------
export type EtatSynchro = { etat: 'non' | 'cours' | 'ok' | 'hors-ligne' | 'echec'; quand?: Date; message?: string; reconnecter?: boolean };
export const synchro = signal<EtatSynchro>({ etat: 'non' });
/** Fonctions à appeler avant de synchroniser, pour enregistrer une saisie en cours. */
export const avantSynchro = new Set<() => Promise<unknown>>();
let retard: ReturnType<typeof setTimeout> | undefined;
let enCours: Promise<void> | null = null;

function bientot(): void {
  clearTimeout(retard);
  retard = setTimeout(() => void lancerSynchro(), 4000);
}
/** Appelée pendant une synchro, elle en lance une autre ensuite : ce qui vient d'être écrit n'attend pas. */
let encore = false;
export function lancerSynchro(): Promise<void> {
  if (enCours) encore = true;
  return (enCours ??= (async () => {
    try {
      if (!ouvert.value || !(await pf.synchroReglee())) return void (synchro.value = { etat: 'non' });
      if (!navigator.onLine) return void (synchro.value = { ...synchro.value, etat: 'hors-ligne' });
      synchro.value = { ...synchro.value, etat: 'cours', reconnecter: false };
      for (const f of avantSynchro) await f();
      await enFile(async () => {}); // écritures déjà demandées
      // Sur le web, chaque écriture est déjà protégée par son empreinte : inutile de bloquer la saisie pendant le réseau.
      const passe = () => pf.synchroniser(reglages.value.appareil);
      const b = await (pf.genre === 'windows' ? enFile(passe) : passe());
      await relire();
      synchro.value = { etat: 'ok', quand: new Date() };
      if (b.conflits.length) dire(`${b.conflits.length > 1 ? `${b.conflits.length} notes ont` : 'Une note a'} changé au même endroit sur deux appareils : les deux versions sont gardées.`, { action: { nom: 'Voir', faire: () => void (location.hash = `note/${encodeURIComponent(b.conflits[0]!)}`) } });
    } catch (e) {
      synchro.value = { ...synchro.value, etat: navigator.onLine ? 'echec' : 'hors-ligne', message: e instanceof Error ? e.message : String(e), reconnecter: e instanceof ConnexionFinie };
    } finally {
      enCours = null;
      if (encore) {
        encore = false;
        if (synchro.value.etat === 'ok') bientot();
      }
    }
  })());
}

export async function demarrer(): Promise<void> {
  ouvert.value = await pf.ouvert();
  if (ouvert.value) await relire();
  void lancerSynchro();
  const actif = () => document.visibilityState === 'visible';
  addEventListener('online', () => void lancerSynchro());
  document.addEventListener('visibilitychange', () => void (actif() ? lancerSynchro() : Promise.all([...avantSynchro].map((f) => f()))));
  setInterval(() => void ((actif() || pf.genre === 'windows') && lancerSynchro()), 60_000);
  // Sous Windows, Obsidian ou un autre outil peut modifier le dossier pendant que Cortex est ouvert.
  if (pf.genre === 'windows') setInterval(() => void (ouvert.value && relire()), 4000);
  if (pf.genre === 'web') void navigator.storage?.persist?.();
}
