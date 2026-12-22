// Demandes à l'IA, propositions à valider, automatisations. Rien n'est écrit dans les notes sans accord.
import { computed, effect, signal } from '@preact/signals';
import { dossierDe, nomDe } from './coeur/chemins.ts';
import {
  ACTIONS, demandeProposition, demander, demandeQuestion, demandeSurPlace, ErreurIA, lireProposition, lireSurPlace, MOTEURS, nomModele, texteAccepte,
  type Acces, type Action, type Extrait, type IdMoteur, type Moteur, type Precedent, type Proposition, type SurPlace,
} from './coeur/ia.ts';
import { finDeLigne, integres } from './coeur/md.ts';
import { champsDe } from './coeur/proprietes.ts';
import { jourLocal, plusJours } from './coeur/taches.ts';
import { estFini } from './coeur/teintes.ts';
import { valeur } from './coeur/vues.ts';
import { cheminDuJour, dater, modeles } from './coffre.ts';
import { actives, aTrier, boite, chercher, creerNote, deplacer, dire, direErreur, dossiers, ecrireJson, ecrireNote, estModele, fichiers, journal, lireJson, notes, supprimer, surDeplacement, viser, viserMedia } from './etat.ts';
import { pf } from './plateforme/index.ts';
import { reglages } from './reglages.ts';
import { prendre } from './versions.ts';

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

/** Notes que des éléments à trier pourraient compléter : celles qu'ils citent, puis celles qui leur ressemblent. */
function notesProches(chemins: string[]): string[] {
  const r = new Set<string>();
  for (const c of chemins) {
    const n = notes.value.get(c);
    if (!n) continue;
    n.liens.forEach((l) => r.add(viser(l) ?? ''));
    chercher(`${n.titre} ${n.corps.slice(0, 600)}`.replace(/[^\p{L}\p{N}\s]/gu, ' '), false).filter((x) => dossierDe(x.chemin) !== boite.value).slice(0, 3).forEach((x) => r.add(x.chemin));
  }
  return [...r].filter((c) => c && c.includes('/') && !chemins.includes(c) && actives.value.some((n) => n.chemin === c)).slice(0, 12);
}
export interface Probleme {
  chemin: string;
  genre: 'lien' | 'fichier' | 'retard' | 'statut' | 'date';
  /** Propriété à corriger, ou ce que vise le lien. */
  cle: string;
  probleme: string;
}
/** Problèmes certains du coffre, relevés sans IA : elle ne fait que proposer leur correction. */
export function controler(): Probleme[] {
  const auj = jourLocal();
  return actives.value.filter((n) => n.chemin.includes('/')).flatMap((n) => {
    const casses = [...new Set(n.liens)].filter((l) => !viser(l) && !viserMedia(l)).map((l) => ({ genre: 'lien' as const, cle: l, probleme: `lien vers une note absente : [[${l}]]` }));
    // Un son dicté sur un autre appareil peut n'être pas encore arrivé.
    const absents = valeur(n, 'transcription') === 'attente' ? [] : integres(n.corps).filter((l) => !viser(l) && !viserMedia(l)).map((l) => ({ genre: 'fichier' as const, cle: l, probleme: `fichier intégré introuvable : ${l}` }));
    const c = champsDe(n.texte);
    const type = valeur(n, 'type');
    const depassee = (cle: string) => /^\d{4}-\d\d-\d\d/.test(valeur(n, cle)) && valeur(n, cle).slice(0, 10) < auj;
    const statut = c.find((x) => /^statut/.test(x.cle));
    const p = [
      ...(statut && !statut.valeur ? [{ genre: 'statut' as const, cle: statut.cle, probleme: `${statut.cle} vide` }] : []),
      ...(type === 'projet' && depassee('echeance') && !estFini(valeur(n, 'statut_projet')) ? [{ genre: 'retard' as const, cle: 'echeance', probleme: 'échéance dépassée' }] : []),
      ...(type === 'client' && depassee('prochaine_action') && !estFini(valeur(n, 'statut_client')) ? [{ genre: 'retard' as const, cle: 'prochaine_action', probleme: 'prochaine action dépassée' }] : []),
      ...c.filter((x) => /^(created|updated|date|echeance|dernier_echange|prochaine_action)$/.test(x.cle) && x.valeur && !/^\d{4}-\d\d-\d\d/.test(x.valeur)).map((x) => ({ genre: 'date' as const, cle: x.cle, probleme: `${x.cle} n’est pas une date AAAA-MM-JJ : ${x.valeur}` })),
    ];
    return [...casses, ...absents, ...p].map((x) => ({ chemin: n.chemin, ...x }));
  });
}
/** Notes à fournir et consigne exacte d'une action ; null s'il n'y a rien à faire. */
function preparer(action: Action, chemins: string[], consigne: string): { extraits: string[]; consigne: string } | null {
  const base = consigne || ACTIONS[action].consigne;
  const auj = jourLocal();
  if (action === 'ranger') {
    const l = chemins.length ? chemins : aTrier.value.map((n) => n.chemin);
    const m = modeles.value.map((x) => `<modele nom="${x.nom}">\n${x.texte}\n</modele>`).join('\n');
    return l.length ? { extraits: [...l, ...notesProches(l)], consigne: `${base}\n\nÉléments à trier :\n${l.join('\n')}\n\nLes autres notes fournies sont à compléter s’il y a lieu.\n\nModèles, à remplir pour une note neuve :\n${m}` } : null;
  }
  if (action === 'journal') {
    const jour = cheminDuJour();
    const l = actives.value.filter((n) => n.chemin !== jour && n.chemin.includes('/') && (valeur(n, 'updated') === auj || valeur(n, 'created') === auj || n.texte.includes(`[completion:: ${auj}]`))).map((n) => n.chemin);
    if (!l.length) return null;
    return { extraits: [...(notes.value.has(jour) ? [jour] : []), ...l], consigne: `${base}\n\nNote du jour : ${jour}${notes.value.has(jour) ? '' : `, à créer avec cet en-tête : type journal, periode daily, created ${auj}`}` };
  }
  if (action === 'controle') {
    const l = controler().slice(0, 60);
    return l.length ? { extraits: [...new Set(l.map((x) => x.chemin))], consigne: `${base}\n\nProblèmes relevés :\n${l.map((x) => `- ${x.chemin} : ${x.probleme}`).join('\n')}` } : null;
  }
  if (action === 'bilan' && !chemins.length) {
    const debut = plusJours(auj, -7);
    const l = actives.value.filter((n) => n.taches.some((t) => !t.faite) || [valeur(n, 'updated'), valeur(n, 'created')].some((d) => d >= debut) || n.chemin.startsWith(`${journal.value}/`) && nomDe(n.chemin) >= debut);
    return l.length ? { extraits: l.map((n) => n.chemin), consigne: base } : null;
  }
  return { extraits: chemins, consigne: base };
}

async function proposer(action: Action, chemins: string[], consigne: string, id: IdMoteur): Promise<number> {
  const d = preparer(action, chemins, consigne);
  if (!d) return 0;
  let reste = LIMITE * 3;
  // Une note trop longue est écartée entière : tronquée, elle reviendrait amputée.
  const extraits = d.extraits.flatMap(extrait).filter((e) => (reste -= e.texte.length) >= 0);
  if (d.extraits.length && !extraits.length) throw new ErreurIA('Cette note est trop longue pour l’assistant.');
  const contexte = { dossiers: dossiers.value, notes: [...notes.value.keys()].filter((c) => !estModele(c)).slice(0, 3000) };
  const brut = await demander(await acces(id), demandeProposition(d.consigne, extraits, contexte, regles(), jourLocal()));
  const p = lireProposition(brut, extraits, (c) => fichiers.value.has(c), (c) => action === 'ranger' && dossierDe(c) === boite.value);
  if (!p.operations.length) return 0;
  const m = moteurDe(id);
  const tries = action === 'ranger' ? new Set(p.operations.map((o) => o.chemin).filter((c) => dossierDe(c) === boite.value)).size : 0;
  const n: Proposition = {
    id: neuf(), creee: new Date().toISOString(), moteur: nomModele(m.modele) || m.nom, action, ...p,
    titre: tries ? `Ranger ${tries > 1 ? `${tries} notes` : 'une note'} à trier` : `${ACTIONS[action].titre}${chemins.length === 1 ? ` : ${nomDe(chemins[0]!)}` : ''}`,
  };
  await ecrireJson(fichierProposition(n.id), n);
  await chargerPropositions();
  return 1;
}
/** Vrai si l'IA choisie est prête ; sinon, dit ce qui manque et mène aux réglages. */
export function iaPrete(): boolean {
  const id = reglages.value.moteur;
  const m = manque(id);
  if (m) dire(m === 'cle' ? `${moteurDe(id).nom} a besoin d’une clé d’accès.` : `Choisis un modèle pour ${moteurDe(id).nom}.`, { action: { nom: 'Régler', faire: () => (sessionStorage.setItem('cortex:ia', id), void (location.hash = 'reglages/ia')) } });
  return !m;
}
/** Aide sur un passage : le texte proposé revient à l'éditeur, qui le montre avant tout changement. */
export async function aiderSurPlace(action: SurPlace, passage: string, autour: string, surTexte: (t: string) => void, arret: AbortSignal): Promise<string> {
  const id = reglages.value.moteur;
  if (passeParPC(id)) throw new ErreurIA(`${moteurDe(id).nom} tourne sur ton PC : pour écrire ici, choisis une autre IA dans l’Assistant.`);
  return lireSurPlace(await demander(await acces(id), { ...demandeSurPlace(action, passage, autour.slice(-12_000), jourLocal()), surTexte: (t) => surTexte(lireSurPlace(t)), arret }));
}
export async function lancer(action: Action, chemins: string[], consigne = ''): Promise<void> {
  if (travail.value) return dire('Une demande est déjà en cours.');
  if (!iaPrete()) return;
  const id = reglages.value.moteur;
  travail.value = ACTIONS[action].titre;
  try {
    if (passeParPC(id)) {
      await deposer({ genre: 'action', action, chemins, texte: consigne, moteur: id });
      dire('Demande envoyée : le PC la traitera à sa prochaine synchro.');
    } else if (!(await proposer(action, chemins, consigne, id))) dire('L’assistant n’a rien à proposer.');
    // Déjà sur l'écran de l'assistant, la proposition se voit : un message la recouvrirait.
    else if (location.hash !== '#assistant') dire('Proposition prête à valider.', { action: { nom: 'Voir', faire: () => void (location.hash = 'assistant') } });
  } catch (e) {
    dire(e instanceof Error ? e.message : String(e), { erreur: true });
  } finally {
    travail.value = null;
  }
}
/** Ajoute à « log.md », s'il existe, l'entrée qui garde trace du traitement. */
async function noterAuJournal(p: Proposition, chemins: Map<string, string>): Promise<void> {
  const n = notes.value.get('log.md');
  if (p.action !== 'ranger' || !n) return;
  const mots = { creer: 'Créée', modifier: 'Complétée', deplacer: 'Rangée', retirer: '' };
  const l = p.operations.filter((o) => o.type !== 'retirer').map((o) => `- ${mots[o.type]} : [[${nomDe(chemins.get(o.chemin) ?? o.chemin)}]]`);
  const nl = finDeLigne(n.texte);
  await ecrireNote(n.chemin, `${n.texte.trimEnd()}${nl}${nl}## [${jourLocal()}] ingest | ${p.titre.replace(/^(?:Traiter|Ranger) (.)/, (_, c: string) => c.toUpperCase())}${nl}${nl}${l.join(nl)}${nl}`, n.texte);
}
export async function accepter(p: Proposition): Promise<void> {
  // Tout est vérifié avant la première écriture.
  const textes = p.operations.map((o) => {
    if (o.type === 'creer') return o.contenu;
    const actuel = notes.value.get(o.chemin)?.texte;
    if (o.type === 'modifier') return dater(texteAccepte(o, actuel));
    if (actuel === undefined) throw new ErreurIA(`« ${nomDe(o.chemin)} » n’existe plus.`);
    if (o.type === 'retirer' && actuel !== o.avant) throw new ErreurIA(`« ${nomDe(o.chemin)} » a changé depuis la proposition : refais la demande.`);
    return '';
  });
  for (const o of p.operations) if (o.type === 'modifier') await prendre(o.chemin);
  const deplacees = new Map<string, string>();
  const ordre = p.operations.map((o, i) => [i, o] as const).sort(([, a], [, b]) => Number(a.type === 'retirer') - Number(b.type === 'retirer'));
  for (const [i, o] of ordre) {
    if (o.type === 'creer') deplacees.set(o.chemin, await creerNote(dossierDe(o.chemin), nomDe(o.chemin), textes[i]!));
    // En dernier : l'original rejoint la corbeille quand son contenu est écrit ailleurs.
    else if (o.type === 'retirer') {
      await supprimer(o.chemin);
      surDeplacement.forEach((f) => f(o.chemin, null));
    }
    else if (o.type === 'modifier') {
      const c = deplacees.get(o.chemin) ?? o.chemin;
      await ecrireNote(c, textes[i]!, notes.value.get(c)!.texte);
    } else deplacees.set(o.chemin, await deplacer(o.chemin, o.vers));
  }
  await noterAuJournal(p, deplacees);
  await refuser(p);
}
/** Refuse une proposition, avec retour possible. */
export async function refuserAvecRetour(p: Proposition): Promise<void> {
  await refuser(p);
  dire('Proposition refusée.', { action: { nom: 'Annuler', faire: () => void ecrireJson(fichierProposition(p.id), p).then(chargerPropositions).catch(direErreur) } });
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

// ---------- Automatisations ----------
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
/** Proposées tant qu'elles n'ont pas été réglées ; elles ne font rien avant d'être activées. */
export const suggerees = computed((): Planifiee[] => {
  const s = (id: Action, nom: string, jours: number[], heure: string): Planifiee => ({ id, nom, action: id, consigne: '', moteur: reglages.value.moteur, jours, heure, active: false });
  return [s('ranger', ACTIONS.ranger.titre, [], '18:00'), s('journal', ACTIONS.journal.titre, [], '19:00'), s('controle', ACTIONS.controle.titre, [5], '17:00')].filter((x) => !planifiees.value.some((p) => p.action === x.action));
});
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
    const cibles = p.action === 'consigne' ? actives.value.filter((n) => n.taches.some((t) => !t.faite) || dossierDe(n.chemin) === boite.value).map((n) => n.chemin) : [];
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
