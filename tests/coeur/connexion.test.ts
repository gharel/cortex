import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnexionFinie, ConnexionMuette, demander, enDirect, interroger, parRelais, renouveler, valable, type Connexion, type Envoi } from '../../src/coeur/connexion.ts';
import { depotsOuverts } from '../../src/coeur/github.ts';
// @ts-expect-error le relais est un fichier JavaScript seul, collé tel quel dans Cloudflare
import relais from '../../relais/connexion.js';

const SITE = 'https://gharel.github.io';
const env = { CLIENT: 'Iv23essai' };
const appeler = (chemin: string, corps?: unknown, o: { origin?: string; method?: string; env?: object } = {}): Promise<Response> =>
  relais.fetch(new Request(`https://r.workers.dev${chemin}`, { method: o.method ?? 'POST', headers: { origin: o.origin ?? SITE }, ...(corps !== undefined && { body: typeof corps === 'string' ? corps : JSON.stringify(corps) }) }), o.env ?? env);
/** Faux GitHub : note ce qu'il reçoit et rend `reponse`. */
function github(reponse: unknown, statut = 200) {
  const recus: { url: string; corps: Record<string, string> }[] = [];
  vi.stubGlobal('fetch', async (url: string, i: RequestInit) => (recus.push({ url, corps: JSON.parse(i.body as string) }), Response.json(reponse, { status: statut })));
  return recus;
}
afterEach(() => vi.unstubAllGlobals());
const APPAREIL = 'appareil-1234567890';
const c: Connexion = { jeton: 'a', fin: 1_000_000, suite: 'suite-1234567890', compte: 'moi', numero: 1 };
const rend = (r: Record<string, unknown>): Envoi => async () => r;

describe('relais de connexion', () => {
  it('transmet les demandes avec l’identifiant de l’application, et ne rend que les champs prévus', async () => {
    const recus = github({ device_code: APPAREIL, user_code: 'WDJB-MJHT', interval: 5, expires_in: 900, autre: 'x' });
    const r = await appeler('/code');
    expect(await r.json()).toEqual({ device_code: APPAREIL, user_code: 'WDJB-MJHT', interval: 5, expires_in: 900 });
    expect(r.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(r.headers.get('cache-control')).toBe('no-store');
    await appeler('/jeton', { device_code: APPAREIL, client_id: 'pirate', scope: 'repo' });
    await appeler('/jeton', { refresh_token: c.suite });
    expect(recus).toEqual([
      { url: 'https://github.com/login/device/code', corps: { client_id: 'Iv23essai' } },
      { url: 'https://github.com/login/oauth/access_token', corps: { client_id: 'Iv23essai', device_code: APPAREIL, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' } },
      { url: 'https://github.com/login/oauth/access_token', corps: { client_id: 'Iv23essai', refresh_token: c.suite, grant_type: 'refresh_token' } },
    ]);
  });
  it('refuse une autre page, une demande illisible et un relais pas encore réglé, sans appeler GitHub', async () => {
    const recus = github({});
    expect((await appeler('/code', undefined, { origin: 'https://exemple.invalid' })).status).toBe(403);
    for (const x of ['{', 'null', {}, { device_code: 'a b' }, { device_code: 12 }, { refresh_token: 'x'.repeat(5000) }]) expect((await appeler('/jeton', x)).status).toBe(400);
    expect((await appeler('/code', undefined, { env: { CLIENT: 'A_REMPLACER' } })).status).toBe(503);
    expect((await appeler('/autre')).status).toBe(404);
    expect((await appeler('/', undefined, { method: 'OPTIONS' })).status).toBe(204);
    expect(await (await appeler('/', undefined, { method: 'GET', env: { CLIENT: 'A_REMPLACER' } })).json()).toMatchObject({ pret: false });
    expect(recus).toEqual([]);
  });
  it('dit que GitHub ne répond pas', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('réseau'); });
    expect((await appeler('/code')).status).toBe(502);
  });
});

describe('connexion par code', () => {
  it('va de la demande au jeton, par le relais comme en direct', async () => {
    github({ device_code: APPAREIL, user_code: 'WDJB-MJHT', interval: 7, expires_in: 900 });
    const versRelais = (async (u: string, i: RequestInit) => relais.fetch(new Request(u, { method: 'POST', headers: { origin: SITE }, body: i.body as string }), env)) as unknown as typeof fetch;
    for (const envoi of [parRelais('https://r.workers.dev/', versRelais), enDirect('Iv23essai', (...a) => fetch(...a))]) {
      github({ device_code: APPAREIL, user_code: 'WDJB-MJHT', interval: 7, expires_in: 900 });
      const d = await demander(envoi, 0);
      expect(d).toEqual({ appareil: APPAREIL, code: 'WDJB-MJHT', fin: 900_000, pause: 7000 });
      const recus = github({ access_token: 'ghu_a', refresh_token: 'ghr_a', expires_in: 28_800 });
      expect(await interroger(envoi, d, 0)).toEqual({ jeton: 'ghu_a', suite: 'ghr_a', fin: 28_800_000 });
      expect(recus[0]!.corps).toEqual({ client_id: 'Iv23essai', device_code: APPAREIL, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
    }
  });
  it('attend, ralentit quand GitHub le demande, et s’arrête quand c’est fini', async () => {
    const d = { appareil: APPAREIL, code: 'X', fin: 1000, pause: 5000 };
    expect(await interroger(rend({ error: 'authorization_pending' }), d, 0)).toEqual({ pause: 5000 });
    expect(await interroger(rend({ error: 'slow_down', interval: 12 }), d, 0)).toEqual({ pause: 12_000 });
    expect(await interroger(rend({ error: 'slow_down' }), d, 0)).toEqual({ pause: 10_000 });
    expect(await interroger(rend({ error: 'access_denied' }), d, 0)).toBe('refus');
    expect(await interroger(rend({ error: 'expired_token' }), d, 0)).toBe('perime');
    expect(await interroger(rend({}), d, 1000)).toBe('perime');
    await expect(interroger(rend({ error: 'inconnu' }), d, 0)).rejects.toBeInstanceOf(ConnexionMuette);
  });
  it('renouvelle, et ne demande de se reconnecter que si GitHub refuse', async () => {
    expect(valable(c, 1_000_000 - 600_001)).toBe(true);
    expect(valable(c, 1_000_000 - 600_000)).toBe(false);
    expect(valable({ ...c, fin: 0 })).toBe(true);
    expect(await renouveler(rend({ access_token: 'b', refresh_token: 's2', expires_in: 10 }), c, 0)).toEqual({ ...c, jeton: 'b', suite: 's2', fin: 10_000 });
    for (const error of ['bad_refresh_token', 'incorrect_client_credentials']) await expect(renouveler(rend({ error }), c)).rejects.toBeInstanceOf(ConnexionFinie);
    await expect(renouveler(rend({}), { ...c, finie: true })).rejects.toBeInstanceOf(ConnexionFinie);
    await expect(renouveler(rend({ error: 'autre' }), c)).rejects.toBeInstanceOf(ConnexionMuette);
    const muet = parRelais('https://r.workers.dev', (async () => new Response('', { status: 502 })) as unknown as typeof fetch);
    await expect(renouveler(muet, c)).rejects.toBeInstanceOf(ConnexionMuette);
  });
  it('ne propose que les dépôts privés où écrire, le plus récent d’abord', async () => {
    const depots = [
      { full_name: 'moi/vieux', private: true, pushed_at: '2026-01-01T00:00:00Z', permissions: { push: true } },
      { full_name: 'moi/notes', private: true, pushed_at: '2026-12-01T00:00:00Z', permissions: { push: true } },
      { full_name: 'moi/public', private: false, pushed_at: '2026-12-02T00:00:00Z', permissions: { push: true } },
      { full_name: 'elle/lecture', private: true, pushed_at: '2026-12-03T00:00:00Z', permissions: { push: false } },
    ];
    const f = (async (u: string) => Response.json(u.endsWith('/user') ? { login: 'moi', id: 42 } : u.includes('/repositories') ? { repositories: depots } : { installations: [{ id: 7 }] })) as unknown as typeof fetch;
    const o = await depotsOuverts('j', f);
    expect(o).toMatchObject({ compte: 'moi', numero: 42, publics: true });
    expect(o.depots.map((d) => d.nom)).toEqual(['moi/notes', 'moi/vieux']);
  });
});
