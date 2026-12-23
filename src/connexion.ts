// Accès à GitHub de cet appareil : jeton gardé avec les clés, et renouvelé tout seul.
import { computed, signal } from '@preact/signals';
import { ConnexionFinie, enDirect, parRelais, renouveler, valable, type Connexion, type Demande, type Envoi } from './coeur/connexion.ts';
import type { Plateforme } from './plateforme/types.ts';

type Coffre = Pick<Plateforme, 'genre' | 'secret' | 'poserSecret' | 'fetch'>;
/** Adresses publiques, lues dans `public/connexion.json`. Tant qu'elles sont vides, seule la clé d'accès est proposée. */
interface Config {
  application: string;
  client: string;
  relais: string;
}
const config = signal<Config | null>(null);
let lecture: Promise<Config> | undefined;
function lireConfig(): Promise<Config> {
  return (lecture ??= (async () => {
    try {
      const c = (await (await fetch(`${import.meta.env.BASE_URL}connexion.json`)).json()) as Config;
      return (config.value = c);
    } catch {
      lecture = undefined; // hors ligne au premier lancement
      return { application: '', client: '', relais: '' };
    }
  })());
}
void lireConfig();
/** « Se connecter avec GitHub » est possible. L'adresse du relais est exigée partout : sans elle, l'application n'est pas encore déclarée. */
export const connexionPossible = computed(() => Boolean(config.value?.application && config.value.client && /^https:\/\//.test(config.value.relais)));
/** Page de GitHub où l'on choisit les dépôts ouverts à Cortex. */
export const pageAcces = (): string => `https://github.com/apps/${config.value?.application}/installations/new`;

export async function envoiDe(p: Coffre): Promise<Envoi> {
  const c = await lireConfig();
  return p.genre === 'windows' ? enDirect(c.client, p.fetch) : parRelais(c.relais, p.fetch);
}

/** Compte relié sur cet appareil ; null sans connexion, undefined tant qu'on ne l'a pas lu. */
export const compte = signal<{ nom: string; finie: boolean } | null | undefined>(undefined);
export async function lireConnexion(p: Coffre): Promise<Connexion | null> {
  let c: Connexion | null = null;
  try {
    c = JSON.parse((await p.secret('connexion')) || 'null') as Connexion | null;
  } catch {
    // Illisible : comme sans connexion.
  }
  if (compte.peek()?.nom !== c?.compte || compte.peek()?.finie !== Boolean(c?.finie)) compte.value = c && { nom: c.compte, finie: Boolean(c.finie) };
  return c;
}
export async function garderConnexion(p: Coffre, c: Connexion | null): Promise<void> {
  await p.poserSecret('connexion', c ? JSON.stringify(c) : '');
  await lireConnexion(p);
}
const seul = <T>(f: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request('cortex-connexion', f) as Promise<T>) : f());
/** Jeton à utiliser, '' sans connexion. `refuse` : jeton que GitHub vient de rejeter, à remplacer même s'il semble valable. */
export async function jetonDe(p: Coffre, refuse = ''): Promise<string> {
  const bon = (c: Connexion) => valable(c) && c.jeton !== refuse;
  const vu = await lireConnexion(p);
  if (!vu || bon(vu)) return vu?.jeton ?? '';
  // Le renouvellement ne sert qu'une fois : deux onglets ne doivent pas le demander ensemble.
  return seul(async () => {
    const c = await lireConnexion(p);
    if (!c || bon(c)) return c?.jeton ?? '';
    try {
      const n = await renouveler(await envoiDe(p), c);
      await garderConnexion(p, n);
      return n.jeton;
    } catch (e) {
      if (e instanceof ConnexionFinie && !c.finie) await garderConnexion(p, { ...c, finie: true });
      throw e;
    }
  });
}

/** Demande en cours, gardée comme une clé : sur un téléphone, l'aller-retour vers GitHub peut fermer Cortex. */
export async function lireDemande(p: Coffre): Promise<Demande | null> {
  try {
    const d = JSON.parse((await p.secret('connexion-attente')) || 'null') as Demande | null;
    return d && d.fin > Date.now() ? d : null;
  } catch {
    return null;
  }
}
export const garderDemande = (p: Coffre, d: Demande | null): Promise<void> => p.poserSecret('connexion-attente', d ? JSON.stringify(d) : '');

/** Notes reçues pendant la première synchro. */
export const arrivee = signal<{ fait: number; total: number } | null>(null);
