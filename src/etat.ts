// État de l'application : notes en mémoire, écritures protégées, synchro.
import { computed, signal } from '@preact/signals';
import MiniSearch from 'minisearch';
import { cheminConflit, cheminLibre, dossierDe, estNote, ignore, joindre, nomDe } from './coeur/chemins.ts';
import { fusionner } from './coeur/fusion.ts';
import { analyser, finDeLigne, resoudre, type Note, type Tache } from './coeur/md.ts';
import { empreinte, versOctets, versTexte } from './coeur/octets.ts';
import { cocher, jourLocal, modifierTache, type Saisie } from './coeur/taches.ts';
import { pf } from './plateforme/index.ts';
import { reglages } from './reglages.ts';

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
  return index.search(q, { combineWith: tous ? 'AND' : 'OR' }).flatMap((r) => notes.value.get(r.id as string) ?? []);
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
  corps.replace(/^# .*$/m, '').replace(/!?\[\[(?:[^\]|\n]*\|)?([^\]\n]*)\]\]/g, '$1').replace(/\[[a-z]+:: *[^\]]*\]/g, '').replace(/^\s*(?:#{1,6}|>|[-*+](?: \[[ xX]\])?)\s+/gm, '').replace(/[*_`|]+|-{3,}/g, ' ').replace(/\s+/g, ' ').trim();
/** Résultats avec le passage où se trouvent les mots cherchés. */
export function trouver(q: string, max: number): { total: number; liste: Trouvee[] } {
  const r = index.search(q, { combineWith: 'AND' });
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
      return [{ n, titre: surligner(nomDe(n.chemin), mots), extrait: surligner(passage, mots) }];
    }),
  };
}

// ---------- Dérivés ----------
export const chemins = computed(() => [...notes.value.keys()]);
export const viser = (cible: string): string | undefined => resoudre(cible, chemins.value);
export const viserMedia = (cible: string): string | undefined => {
  const n = cible.normalize('NFC').toLowerCase();
  return [...fichiers.value.keys()].find((c) => c.normalize('NFC').toLowerCase() === n || c.normalize('NFC').toLowerCase().endsWith(`/${n}`));
};
export const liens = computed(() => {
  const r: [string, string][] = [];
  for (const n of notes.value.values())
    for (const l of n.liens) {
      const c = resoudre(l, chemins.value);
      if (c && c !== n.chemin) r.push([n.chemin, c]);
    }
  return r;
});
export const dossiers = computed(() => {
  const r = new Set<string>();
  for (const c of fichiers.value.keys()) if (!c.startsWith('.')) for (let d = dossierDe(c); d; d = dossierDe(d)) r.add(d);
  return [...r].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
});
export const DOSSIERS_NEUFS = ['À trier', 'Projets', 'Domaines', 'Ressources', 'Archives'];
export const boite = computed(() => reglages.value.boite || dossiers.value.find((d) => /(^|[\s/])(inbox|[àa] trier)$/i.test(d.normalize('NFC'))) || 'À trier');
/** Note où vont les tâches ajoutées depuis l'écran Aujourd'hui. */
export const NOTE_TACHES = 'Taches';
// La note d'accueil du dossier (« Inbox.md » dans « 10 INBOX ») et celle des tâches ne sont pas à trier.
export const aTrier = computed(() => {
  const exclues = [nomDe(boite.value).toLowerCase(), nomDe(boite.value).toLowerCase().replace(/^\d+\s+/, ''), NOTE_TACHES.toLowerCase()];
  return [...notes.value.values()].filter((n) => dossierDe(n.chemin) === boite.value && !exclues.includes(nomDe(n.chemin).toLowerCase()))
    .sort((a, b) => a.titre.localeCompare(b.titre, 'fr', { numeric: true }));
});
const modifs = signal<string[]>([]);
export const recentes = computed(() => modifs.value.flatMap((c) => notes.value.get(c) ?? []).slice(0, 6));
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
    if (o && !(await pf.supprimer(chemin, await empreinte(o)))) throw new Error('Le fichier vient de changer : il n’a pas été supprimé.');
    await relire();
    bientot();
  });

/** Supprime une note, avec retour possible tant que le message est affiché. */
export async function supprimerNote(n: NoteLue): Promise<void> {
  await supprimer(n.chemin);
  dire('Note supprimée.', { action: { nom: 'Annuler', faire: () => void creerNote(dossierDe(n.chemin), nomDe(n.chemin), n.texte).catch(direErreur) } });
}

/** Déplace ou renomme une note, puis met à jour les liens qui ne la trouveraient plus. */
export async function deplacer(de: string, vers: string): Promise<string> {
  const n = notes.value.get(de);
  if (!n) throw new Error('Cette note n’existe plus.');
  const citent = [...notes.value.values()].filter((x) => x.liens.some((l) => viser(l) === de)).map((x) => ({ chemin: x.chemin, liens: x.liens.filter((l) => viser(l) === de) }));
  const arrivee = await enFile(async () => {
    const libre = de.toLowerCase() === vers.toLowerCase() ? vers : cheminLibre(vers, pris);
    // La nouvelle note est écrite avant que l'ancienne parte : une coupure laisse un double, jamais un trou.
    if (!(await pf.ecrire(libre, versOctets(n.texte), ''))) throw new Error('Un fichier porte déjà ce nom.');
    if (!(await pf.supprimer(de, n.sha))) {
      await pf.supprimer(libre, n.sha);
      throw new Error('La note vient de changer : réessaie.');
    }
    await relire();
    bientot();
    return libre;
  });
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

export async function ajouterTache(ligne: string): Promise<void> {
  const chemin = joindre(boite.value, `${NOTE_TACHES}.md`);
  const n = notes.value.get(chemin);
  if (n) await ecrireNote(chemin, `${n.texte.trimEnd()}\n${ligne}\n`.replace(/\r?\n/g, finDeLigne(n.texte)), n.texte);
  else await creerNote(boite.value, NOTE_TACHES, `# Tâches\n\n${ligne}\n`);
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
export type EtatSynchro = { etat: 'non' | 'cours' | 'ok' | 'hors-ligne' | 'echec'; quand?: Date; message?: string };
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
      synchro.value = { ...synchro.value, etat: 'cours' };
      for (const f of avantSynchro) await f();
      await enFile(async () => {}); // écritures déjà demandées
      // Sur le web, chaque écriture est déjà protégée par son empreinte : inutile de bloquer la saisie pendant le réseau.
      const passe = () => pf.synchroniser(reglages.value.appareil);
      const b = await (pf.genre === 'windows' ? enFile(passe) : passe());
      await relire();
      synchro.value = { etat: 'ok', quand: new Date() };
      if (b.conflits.length) dire(`${b.conflits.length > 1 ? `${b.conflits.length} notes ont` : 'Une note a'} changé au même endroit sur deux appareils : les deux versions sont gardées.`);
    } catch (e) {
      synchro.value = { ...synchro.value, etat: navigator.onLine ? 'echec' : 'hors-ligne', message: e instanceof Error ? e.message : String(e) };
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
