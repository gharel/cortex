/**
 * Relais des rappels de Cortex, à déployer sur son propre compte Cloudflare (docs/RELAIS.md).
 *
 * Il ne connaît que des heures et des adresses d'envoi : chaque minute, si une heure est arrivée, il réveille les
 * appareils par un message vide, et chacun affiche le rappel qu'il a en mémoire. Un seul fichier, aucune dépendance.
 *
 * Réglages du Worker : espace KV lié sous le nom DONNEES, secret MOT_DE_PASSE, déclencheur « * * * * * ».
 */
const ORIGINE = 'https://gharel.github.io';
const HOTES = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)+push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/;

const enc = new TextEncoder();
const b64url = (o) => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ALGO = { name: 'ECDSA', namedCurve: 'P-256' };

/** Clés d'envoi, créées au premier appel et gardées dans l'espace KV. */
async function cles(env) {
  const deja = await env.DONNEES.get('cles', 'json');
  if (deja) return deja;
  const p = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
  const c = { publique: b64url(await crypto.subtle.exportKey('raw', p.publicKey)), privee: await crypto.subtle.exportKey('jwk', p.privateKey) };
  await env.DONNEES.put('cles', JSON.stringify(c));
  return c;
}
async function autorisation({ publique, privee }, adresse) {
  const cle = await crypto.subtle.importKey('jwk', privee, ALGO, false, ['sign']);
  const partie = (o) => b64url(enc.encode(JSON.stringify(o)));
  const t = `${partie({ typ: 'JWT', alg: 'ES256' })}.${partie({ aud: new URL(adresse).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `${ORIGINE}/cortex/` })}`;
  return `vapid t=${t}.${b64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cle, enc.encode(t)))}, k=${publique}`;
}

/** Comparaison des empreintes : sa durée ne dit rien du mot de passe. */
async function permis(requete, env) {
  if (!env.MOT_DE_PASSE) return false;
  const [a, b] = await Promise.all([requete.headers.get('authorization') ?? '', `Bearer ${env.MOT_DE_PASSE}`].map(async (t) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t)))));
  return a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;
}

function lire(d) {
  if (typeof d?.id !== 'string' || !/^[\w-]{8,64}$/.test(d.id)) return null;
  if (!Array.isArray(d.heures) || d.heures.length > 500 || !d.heures.every(Number.isSafeInteger)) return null;
  let adresse = null;
  if (d.adresse != null) {
    try {
      const u = new URL(d.adresse);
      if (u.protocol !== 'https:' || u.port || !HOTES.test(u.hostname)) return null;
      adresse = u.href;
    } catch {
      return null;
    }
  }
  return { id: d.id, adresse, heures: d.heures };
}

export default {
  async fetch(requete, env) {
    const entetes = { 'access-control-allow-origin': ORIGINE, vary: 'Origin' };
    const rendre = (statut, corps) => Response.json(corps, { status: statut, headers: entetes });
    if (requete.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...entetes, 'access-control-allow-methods': 'PUT', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400' } });
    const { pathname } = new URL(requete.url);
    if (pathname === '/' && requete.method === 'GET') {
      const pret = Boolean(env.DONNEES && env.MOT_DE_PASSE);
      return rendre(200, { relais: 'Cortex', pret, ...(pret && { cle: (await cles(env)).publique }) });
    }
    if (pathname !== '/appareil' || requete.method !== 'PUT') return rendre(404, { erreur: 'introuvable' });
    if (!(await permis(requete, env))) return rendre(401, { erreur: 'mot de passe refusé' });
    const brut = await requete.text();
    let a = null;
    try {
      a = brut.length < 20_000 ? lire(JSON.parse(brut)) : null;
    } catch {
      // Refusé juste en dessous.
    }
    if (!a) return rendre(400, { erreur: 'demande illisible' });
    const tous = (await env.DONNEES.get('appareils', 'json')) ?? {};
    tous[a.id] = { adresse: a.adresse, heures: a.heures, vu: Date.now() };
    // Au-delà de dix appareils, le plus ancien est oublié.
    const garde = Object.entries(tous).sort(([, x], [, y]) => y.vu - x.vu).slice(0, 10);
    await env.DONNEES.put('appareils', JSON.stringify(Object.fromEntries(garde)));
    return rendre(200, { ok: true });
  },

  async scheduled(evenement, env) {
    const tous = (await env.DONNEES.get('appareils', 'json')) ?? {};
    // La minute qui vient de s'écouler : aucune écriture n'est nécessaire pour ne pas envoyer deux fois.
    const fin = evenement.scheduledTime;
    if (!Object.values(tous).some((a) => a.heures.some((h) => h > fin - 60_000 && h <= fin))) return;
    const c = await cles(env);
    const morts = [];
    await Promise.all(
      Object.entries(tous).map(async ([id, a]) => {
        if (!a.adresse) return;
        const r = await fetch(a.adresse, { method: 'POST', headers: { authorization: await autorisation(c, a.adresse), ttl: '3600', urgency: 'high', 'content-length': '0' } });
        if (r.status === 404 || r.status === 410) morts.push(id);
        else if (!r.ok) console.log(`Envoi refusé (${r.status}).`);
      }),
    );
    if (!morts.length) return;
    for (const id of morts) tous[id].adresse = null;
    await env.DONNEES.put('appareils', JSON.stringify(tous));
  },
};
