/**
 * Relais de connexion de Cortex, à déployer sur Cloudflare (docs/CONNEXION.md).
 *
 * GitHub n'accepte pas qu'une page web demande elle-même un accès. Ce relais transmet deux demandes, et rien d'autre :
 * « /code » (obtenir un code à saisir sur GitHub) et « /jeton » (échanger ce code, ou renouveler l'accès).
 * Il ne garde rien, n'écrit rien dans ses journaux, et ne voit jamais les notes. Un seul fichier, aucun secret.
 */
const ORIGINE = 'https://gharel.github.io';
/** Identifiant public de l'application GitHub (« Client ID »). */
const CLIENT = 'Iv23liCa15abcH8d74rS';

const GITHUB = 'https://github.com/login';
const forme = /^[\w.-]{10,1024}$/;
/** Seuls ces champs de la réponse sont rendus. */
const RENDUS = ['device_code', 'user_code', 'expires_in', 'interval', 'access_token', 'refresh_token', 'refresh_token_expires_in', 'error'];

export default {
  async fetch(requete, env = {}) {
    const client = env.CLIENT || CLIENT;
    const entetes = { 'access-control-allow-origin': ORIGINE, vary: 'Origin', 'cache-control': 'no-store' };
    const rendre = (statut, corps) => Response.json(corps, { status: statut, headers: entetes });
    if (requete.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...entetes, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    const { pathname } = new URL(requete.url);
    const pret = client !== 'A_REMPLACER';
    if (pathname === '/' && requete.method === 'GET') return rendre(200, { relais: 'Cortex, connexion', pret });
    if (requete.method !== 'POST' || !['/code', '/jeton'].includes(pathname)) return rendre(404, { error: 'introuvable' });
    // Une autre page web ne peut pas se servir du relais.
    if (requete.headers.get('origin') !== ORIGINE) return rendre(403, { error: 'origine refusée' });
    if (!pret) return rendre(503, { error: 'relais à régler' });

    let vers = `${GITHUB}/device/code`;
    const corps = { client_id: client };
    if (pathname === '/jeton') {
      const brut = await requete.text();
      let d = null;
      try {
        d = brut.length < 4000 ? JSON.parse(brut) : null;
      } catch {
        // Refusé juste en dessous.
      }
      vers = `${GITHUB}/oauth/access_token`;
      if (typeof d?.device_code === 'string' && forme.test(d.device_code)) Object.assign(corps, { device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
      else if (typeof d?.refresh_token === 'string' && forme.test(d.refresh_token)) Object.assign(corps, { refresh_token: d.refresh_token, grant_type: 'refresh_token' });
      else return rendre(400, { error: 'demande illisible' });
    }
    try {
      const r = await fetch(vers, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'cortex-connexion' }, body: JSON.stringify(corps) });
      const recu = await r.json();
      return rendre(r.ok ? 200 : 502, Object.fromEntries(RENDUS.filter((k) => k in recu).map((k) => [k, recu[k]])));
    } catch {
      return rendre(502, { error: 'github injoignable' });
    }
  },
};
