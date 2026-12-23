// Connexion à GitHub par un code à saisir (« device flow »). Le mot de passe ne passe jamais par Cortex.

export const PAGE_CODE = 'https://github.com/login/device';

/** Code montré à l'utilisateur, et ce qu'il faut pour en attendre l'accord. */
export interface Demande {
  appareil: string;
  code: string;
  /** En millisecondes. */
  fin: number;
  pause: number;
}
export interface Connexion {
  jeton: string;
  /** Fin du jeton, en millisecondes ; 0 s'il n'expire pas. */
  fin: number;
  /** Sert une seule fois, à obtenir le jeton suivant. */
  suite: string;
  compte: string;
  /** Numéro du compte, pour signer les commits sans dévoiler d'adresse. */
  numero: number;
  /** GitHub a refusé le renouvellement : seul l'utilisateur peut rouvrir l'accès. */
  finie?: boolean;
}
export class ConnexionFinie extends Error {
  constructor() {
    super('GitHub demande de te reconnecter.');
  }
}
/** Le relais ou GitHub ne répond pas : rien n'est perdu, on réessaiera. */
export class ConnexionMuette extends Error {
  constructor() {
    super('La connexion à GitHub ne répond pas : nouvel essai plus tard.');
  }
}

export type Envoi = (quoi: 'code' | 'jeton', corps: Record<string, string>) => Promise<Record<string, unknown>>;
async function poster(f: typeof fetch, url: string, corps: object): Promise<Record<string, unknown>> {
  let r: Response;
  try {
    r = await f(url, { method: 'POST', cache: 'no-store', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  } catch {
    throw new ConnexionMuette();
  }
  const v = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (!r.ok || !v) throw new ConnexionMuette();
  return v;
}
/** Sur le web : GitHub refuse ces demandes venues d'une page, un relais les transmet. */
export const parRelais = (relais: string, f: typeof fetch): Envoi => (quoi, corps) => poster(f, `${relais.replace(/\/+$/, '')}/${quoi}`, corps);
/** Sur Windows : sans intermédiaire. */
export const enDirect = (client: string, f: typeof fetch): Envoi => (quoi, corps) =>
  poster(f, `https://github.com/login/${quoi === 'code' ? 'device/code' : 'oauth/access_token'}`, { client_id: client, ...corps, ...(quoi === 'jeton' && { grant_type: corps['device_code'] ? 'urn:ietf:params:oauth:grant-type:device_code' : 'refresh_token' }) });

const texte = (v: unknown) => (typeof v === 'string' ? v : '');
const nombre = (v: unknown, defaut: number) => (typeof v === 'number' && v > 0 ? v : defaut);

export async function demander(envoi: Envoi, maintenant = Date.now()): Promise<Demande> {
  const r = await envoi('code', {});
  const [appareil, code] = [texte(r['device_code']), texte(r['user_code'])];
  if (!appareil || !code) throw new ConnexionMuette();
  return { appareil, code, fin: maintenant + nombre(r['expires_in'], 900) * 1000, pause: nombre(r['interval'], 5) * 1000 };
}
type Jetons = Pick<Connexion, 'jeton' | 'fin' | 'suite'>;
const jetons = (r: Record<string, unknown>, maintenant: number): Jetons | null => {
  const jeton = texte(r['access_token']);
  return jeton ? { jeton, suite: texte(r['refresh_token']), fin: typeof r['expires_in'] === 'number' ? maintenant + r['expires_in'] * 1000 : 0 } : null;
};
/** Rend le jeton si l'accord est donné, la nouvelle pause s'il se fait attendre, ou la raison de la fin. */
export async function interroger(envoi: Envoi, d: Demande, maintenant = Date.now()): Promise<Jetons | { pause: number } | 'perime' | 'refus'> {
  if (maintenant >= d.fin) return 'perime';
  const r = await envoi('jeton', { device_code: d.appareil });
  const j = jetons(r, maintenant);
  if (j) return j;
  const erreur = texte(r['error']);
  if (erreur === 'authorization_pending') return { pause: d.pause };
  if (erreur === 'slow_down') return { pause: Math.max(d.pause + 5000, nombre(r['interval'], 0) * 1000) };
  if (erreur === 'access_denied') return 'refus';
  if (erreur === 'expired_token' || erreur === 'incorrect_device_code' || erreur === 'token_expired') return 'perime';
  throw new ConnexionMuette();
}
export async function renouveler(envoi: Envoi, c: Connexion, maintenant = Date.now()): Promise<Connexion> {
  if (c.finie || !c.suite) throw new ConnexionFinie();
  const r = await envoi('jeton', { refresh_token: c.suite });
  const j = jetons(r, maintenant);
  if (j) return { ...c, ...j, suite: j.suite || c.suite };
  // Une suite déjà utilisée, retirée ou périmée reçoit d'ordinaire la seconde réponse, qui semble parler d'autre chose.
  if (['bad_refresh_token', 'incorrect_client_credentials'].includes(texte(r['error']))) throw new ConnexionFinie();
  throw new ConnexionMuette();
}
/** Dix minutes de marge : une longue synchro finit avec le jeton du départ. */
export const valable = (c: Connexion, maintenant = Date.now()): boolean => !c.finie && (!c.fin || c.fin - maintenant > 600_000);
