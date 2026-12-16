// Demandes à l'IA, propositions à valider, tâches planifiées. Rien n'est écrit dans les notes sans accord.
import { computed, effect, signal } from '@preact/signals';
import { dossierDe, nomDe } from './coeur/chemins.ts';
import {
  ACTIONS, demandeProposition, demander, demandeQuestion, ErreurIA, lireProposition, MOTEURS, texteAccepte,
  type Acces, type Action, type Extrait, type IdMoteur, type Moteur, type Precedent, type Proposition,
} from './coeur/ia.ts';
import { jourLocal, plusJours } from './coeur/taches.ts';
import { aTrier, boite, chercher, creerNote, deplacer, dire, dossiers, ecrireJson, ecrireNote, fichiers, lireJson, notes, supprimer, viser } from './etat.ts';
import { pf } from './plateforme/index.ts';
import { reglages } from './reglages.ts';

export const moteurDe = (id: IdMoteur): Moteur => {
  const m = MOTEURS.find((x) => x.id === id)!;
  const r = reglages.value.moteurs[id];
  return { ...m, url: r?.url || m.url, modele: r?.modele || m.modele };
};
export const moteur = computed(() => moteurDe(reglages.value.moteur));
export async function acces(id: IdMoteur): Promise<Acces> {
  const m = moteurDe(id);
  // Claude et OpenAI acceptent le navigateur ; un serveur local est appelé hors CORS quand c'est possible.
  return { moteur: m, cle: await pf.secret(id), fetch: pf.fetch };
}
/** Un moteur local n'est pas joignable depuis un téléphone : la demande attend le PC. */
export const passeParPC = (id: IdMoteur): boolean => pf.genre === 'web' && moteurDe(id).local && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);

/** IA dont la clé est enregistrée sur cet appareil ; null tant qu'on ne l'a pas lue. */
export const cles = signal<Set<IdMoteur> | null>(null);
export async function lireCles(): Promise<void> {
  const l = await Promise.all(MOTEURS.map(async (m) => ((await pf.secret(m.id)) ? m.id : null)));
  cles.value = new Set(l.filter((x) => x !== null));
}
/** Ce qui manque pour interroger cette IA, ou null si elle est prête. */
export const manque = (id: IdMoteur): 'cle' | 'modele' | null => {
  if (passeParPC(id) || !cles.value) return null;
  const m = moteurDe(id);
  return !m.local && !cles.value.has(id) ? 'cle' : m.modele ? null : 'modele';
};

const DOSSIER = '.cortex';
const regles = () => notes.value.get('AGENTS.md')?.texte.slice(0, 20_000) ?? '';
const LIMITE = 60_000;
const extrait = (chemin: string): Extrait[] => {
  const n = notes.value.get(chemin);
  return n ? [{ chemin, texte: n.texte }] : [];
};
const neuf = () => `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${crypto.randomUUID().slice(0, 8)}`;

// ---------- Questions ----------
export interface Echange {
  question: string;
  reponse: string;
  sources: string[];
  etat: 'cours' | 'fini' | 'echec' | 'attente';
}
const FIL = 'cortex:conversation';
const lireFil = (): Echange[] => {
  try {
    const l = JSON.parse(localStorage.getItem(FIL) ?? '[]') as Echange[];
    return Array.isArray(l) ? l.map((e) => (e.etat === 'cours' ? { ...e, etat: 'echec', reponse: 'La réponse a été interrompue.' } : e)) : [];
  } catch {
    return [];
  }
};
export const fil = signal<Echange[]>(lireFil());
effect(() => {
  const v = JSON.stringify(fil.value.slice(-20));
  try {
    localStorage.setItem(FIL, v);
  } catch {
    // La conversation dure le temps de la session.
  }
});

async function repondre(question: string, id: IdMoteur, avant: Precedent[], citeesAvant: string[], surTexte?: (t: string) => void): Promise<{ reponse: string; sources: string[] }> {
  const mots = question.replace(/[^\p{L}\p{N}\s'’-]/gu, ' ');
  let reste = LIMITE;
  const extraits: Extrait[] = [];
  // Les notes de la réponse précédente restent sous la main : « et le prix ? » n'a pas assez de mots pour les retrouver.
  const utiles = new Set([...citeesAvant.slice(0, 4).flatMap((c) => notes.value.get(c) ?? []), ...chercher(mots, false).slice(0, 12)]);
  for (const n of utiles) {
    const texte = n.texte.slice(0, Math.min(8000, reste));
    if (!texte) break;
    reste -= texte.length;
    extraits.push({ chemin: n.chemin, texte });
  }
  const reponse = await demander(await acces(id), { ...demandeQuestion(question, extraits, regles(), jourLocal(), avant), ...(surTexte && { surTexte }) });
  const citees = [...reponse.matchAll(/\[\[([^\]|#]+)/g)].map((m) => viser(m[1]!.trim()));
  // Seules les notes réellement transmises au modèle comptent comme sources.
  return { reponse, sources: [...new Set(citees)].filter((c): c is string => Boolean(c) && extraits.some((e) => e.chemin === c)) };
}
export async function interroger(question: string): Promise<void> {
  const finis = fil.value.filter((e) => e.etat === 'fini').slice(-3);
  const avant = finis.map(({ question: q, reponse }) => ({ question: q, reponse: reponse.slice(0, 4000) }));
  const citees = finis.at(-1)?.sources ?? [];
  const i = fil.value.length;
  const poser = (e: Partial<Echange>) => (fil.value = fil.value.map((x, k) => (k === i ? { ...x, ...e } : x)));
  fil.value = [...fil.value, { question, reponse: '', sources: [], etat: 'cours' }];
  const id = reglages.value.moteur;
  try {
    if (passeParPC(id)) {
      await deposer({ genre: 'question', texte: question, moteur: id, avant, citees });
      poser({ etat: 'attente' });
    } else poser({ ...(await repondre(question, id, avant, citees, (reponse) => poser({ reponse }))), etat: 'fini' });
  } catch (e) {
    poser({ etat: 'echec', reponse: e instanceof Error ? e.message : String(e) });
  }
}

// ---------- Propositions ----------
export const propositions = signal<Proposition[]>([]);
export const travail = signal<string | null>(null);
const fichierProposition = (id: string) => `${DOSSIER}/propositions/${id}.json`;

export async function chargerPropositions(): Promise<void> {
  const l = [...fichiers.value.keys()].filter((c) => c.startsWith(`${DOSSIER}/propositions/`) && c.endsWith('.json'));
  const r = (await Promise.all(l.map((c) => lireJson<Proposition>(c)))).filter((p): p is Proposition => Boolean(p?.id && Array.isArray(p.operations)));
  propositions.value = r.sort((a, b) => b.creee.localeCompare(a.creee));
}

async function proposer(action: Action, chemins: string[], consigne: string, id: IdMoteur): Promise<number> {
  let reste = LIMITE * 3;
  // Une note trop longue est écartée entière : tronquée, elle reviendrait amputée.
  const extraits = chemins.flatMap(extrait).filter((e) => (reste -= e.texte.length) >= 0);
  if (chemins.length && !extraits.length) throw new ErreurIA('Cette note est trop longue pour l’assistant.');
  const contexte = { dossiers: dossiers.value, notes: [...notes.value.keys()].slice(0, 3000) };
  const brut = await demander(await acces(id), demandeProposition(consigne || ACTIONS[action].consigne, extraits, contexte, regles(), jourLocal()));
  const p = lireProposition(brut, extraits, (c) => fichiers.value.has(c));
  if (!p.operations.length) return 0;
  const n: Proposition = {
    id: neuf(), creee: new Date().toISOString(), moteur: moteurDe(id).nom, ...p,
    titre: `${ACTIONS[action].titre}${chemins.length === 1 ? ` : ${nomDe(chemins[0]!)}` : ''}`,
  };
  await ecrireJson(fichierProposition(n.id), n);
  await chargerPropositions();
  return 1;
}
export async function lancer(action: Action, chemins: string[], consigne = ''): Promise<void> {
  if (travail.value) return dire('Une demande est déjà en cours.');
  const id = reglages.value.moteur;
  const m = manque(id);
  if (m) return dire(m === 'cle' ? `${moteurDe(id).nom} a besoin d’une clé.` : `Choisis un modèle pour ${moteurDe(id).nom}.`, { action: { nom: 'Régler', faire: () => void (location.hash = 'reglages/ia') } });
  travail.value = ACTIONS[action].titre;
  try {
    if (passeParPC(id)) {
      await deposer({ genre: 'action', action, chemins, texte: consigne, moteur: id });
      dire('Demande envoyée : le PC la traitera à sa prochaine synchro.');
    } else dire((await proposer(action, chemins, consigne, id)) ? 'Proposition prête à valider.' : 'L’assistant n’a rien à proposer.', { action: { nom: 'Voir', faire: () => void (location.hash = 'assistant') } });
  } catch (e) {
    dire(e instanceof Error ? e.message : String(e), { erreur: true });
  } finally {
    travail.value = null;
  }
}
export async function accepter(p: Proposition): Promise<void> {
  // Tout est vérifié avant la première écriture.
  const textes = p.operations.map((o) => {
    if (o.type === 'creer') return o.contenu;
    const actuel = notes.value.get(o.chemin)?.texte;
    if (o.type === 'modifier') return texteAccepte(o, actuel);
    if (actuel === undefined) throw new ErreurIA(`« ${nomDe(o.chemin)} » n’existe plus.`);
    return '';
  });
  const deplacees = new Map<string, string>();
  for (const [i, o] of p.operations.entries()) {
    if (o.type === 'creer') await creerNote(dossierDe(o.chemin), nomDe(o.chemin), textes[i]!);
    else if (o.type === 'modifier') {
      const c = deplacees.get(o.chemin) ?? o.chemin;
      await ecrireNote(c, textes[i]!, notes.value.get(c)!.texte);
    } else deplacees.set(o.chemin, await deplacer(o.chemin, o.vers));
  }
  await refuser(p);
}
export async function refuser(p: Proposition): Promise<void> {
  await supprimer(fichierProposition(p.id));
  await chargerPropositions();
}

// ---------- Demandes du téléphone, traitées par le PC ----------
interface Attente {
  id: string;
  genre: 'question' | 'action';
  texte: string;
  moteur: IdMoteur;
  action?: Action;
  chemins?: string[];
  avant?: Precedent[];
  citees?: string[];
  reponse?: string;
  sources?: string[];
  erreur?: string;
}
const dossierDemandes = `${DOSSIER}/demandes/`;
const deposer = (d: Omit<Attente, 'id'>) => {
  const id = neuf();
  return ecrireJson(`${dossierDemandes}${id}.json`, { id, ...d });
};
let occupe = false;
export async function traiterDemandes(): Promise<void> {
  if (occupe) return;
  occupe = true;
  try {
    for (const c of [...fichiers.value.keys()].filter((x) => x.startsWith(dossierDemandes))) {
      const d = await lireJson<Attente>(c);
      if (!d) continue;
      const finie = d.reponse !== undefined || d.erreur !== undefined;
      if (pf.genre === 'web' && finie) {
        // Réponse revenue du PC : elle rejoint le fil, puis le fichier disparaît.
        const e: Echange = { question: d.texte, reponse: d.reponse ?? d.erreur!, sources: d.sources ?? [], etat: d.erreur ? 'echec' : 'fini' };
        const i = fil.value.findIndex((x) => x.etat === 'attente' && x.question === d.texte);
        fil.value = i < 0 ? [...fil.value, e] : fil.value.map((x, k) => (k === i ? e : x));
        await supprimer(c);
      } else if (pf.genre === 'windows' && !finie && MOTEURS.some((m) => m.id === d.moteur)) {
        try {
          if (d.genre === 'question') await ecrireJson(c, { ...d, ...(await repondre(d.texte, d.moteur, d.avant ?? [], d.citees ?? [])) });
          else {
            await proposer(d.action ?? 'consigne', d.chemins ?? [], d.texte, d.moteur);
            await supprimer(c);
          }
        } catch (e) {
          await ecrireJson(c, { ...d, erreur: e instanceof Error ? e.message : String(e) });
        }
      }
    }
  } finally {
    occupe = false;
  }
}

// ---------- Planifié ----------
export interface Planifiee {
  id: string;
  nom: string;
  action: Action;
  consigne: string;
  moteur: IdMoteur;
  /** 0 = dimanche ; vide = tous les jours. */
  jours: number[];
  heure: string;
  active: boolean;
}
export const planifiees = signal<Planifiee[]>([]);
const PLAN = `${DOSSIER}/planifie.json`;
export const chargerPlan = async (): Promise<void> => {
  const l = await lireJson<Planifiee[]>(PLAN);
  planifiees.value = Array.isArray(l) ? l : [];
};
export async function poserPlan(l: Planifiee[]): Promise<void> {
  await ecrireJson(PLAN, l);
  planifiees.value = l;
}

/** Dernière heure prévue avant `maintenant`, en remontant d'une semaine au plus. */
export function dernierPassage(p: Pick<Planifiee, 'jours' | 'heure'>, maintenant: Date): number | null {
  for (let i = 0; i < 8; i++) {
    const d = new Date(`${plusJours(jourLocal(maintenant), -i)}T${p.heure}:00`);
    if (d <= maintenant && (!p.jours.length || p.jours.includes(d.getDay()))) return d.getTime();
  }
  return null;
}
/** Exécutées par le PC seulement, et rattrapées au lancement suivant s'il était éteint. */
export async function executerPlan(maintenant = new Date()): Promise<void> {
  if (pf.genre !== 'windows' || travail.value) return;
  for (const p of planifiees.value.filter((x) => x.active)) {
    const prevu = dernierPassage(p, maintenant);
    const cle = `cortex:plan:${p.id}`;
    const fait = localStorage.getItem(cle);
    // Première rencontre : on part de maintenant, sans rattraper le passé.
    if (fait === null) localStorage.setItem(cle, String(maintenant.getTime()));
    if (fait === null || prevu === null || prevu <= Number(fait)) continue;
    localStorage.setItem(cle, String(maintenant.getTime()));
    const semaine = plusJours(jourLocal(maintenant), -7);
    const cibles = p.action === 'ranger' ? aTrier.value.map((n) => n.chemin)
      : [...notes.value.values()].filter((n) => n.taches.some((t) => !t.faite) || n.texte.includes(semaine.slice(0, 8)) || dossierDe(n.chemin) === boite.value).map((n) => n.chemin);
    if (!cibles.length && p.action === 'ranger') continue;
    travail.value = p.nom;
    try {
      if (await proposer(p.action, cibles, p.consigne, p.moteur)) await pf.notifier(p.nom, 'Une proposition attend ta validation.', p.id, '');
    } catch (e) {
      dire(`${p.nom} : ${e instanceof Error ? e.message : String(e)}`, { erreur: true });
    } finally {
      travail.value = null;
    }
  }
}
