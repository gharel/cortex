import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error le relais est un fichier JavaScript seul, collé tel quel dans Cloudflare
import relais from '../../relais/worker.js';

function banc() {
  const kv = new Map<string, string>();
  const env = {
    MOT_DE_PASSE: 'secret',
    DONNEES: { get: async (c: string) => (kv.has(c) ? JSON.parse(kv.get(c)!) : null), put: async (c: string, v: string) => void kv.set(c, v) },
  };
  const poser = (corps: unknown, mdp = 'secret') =>
    relais.fetch(new Request('https://r.workers.dev/appareil', { method: 'PUT', headers: { authorization: `Bearer ${mdp}` }, body: JSON.stringify(corps) }), env) as Promise<Response>;
  return { env, kv, poser };
}
const H = Date.UTC(2026, 11, 16, 8, 0);
const APPLE = 'https://web.push.apple.com/abc';
afterEach(() => vi.unstubAllGlobals());

describe('relais', () => {
  it('réveille les appareils à l’heure dite, une seule fois, par un message vide et signé', async () => {
    const { env, poser } = banc();
    const { cle } = (await (await relais.fetch(new Request('https://r.workers.dev/'), env)).json()) as { cle: string };
    expect((await poser({ id: 'telephone', adresse: APPLE, heures: [] })).status).toBe(200);
    expect((await poser({ id: 'ordinateur', adresse: null, heures: [H] })).status).toBe(200);
    const envois: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', async (u: string, o: RequestInit) => (envois.push([u, o]), new Response(null, { status: 201 })));
    for (const t of [H - 60_000, H, H + 60_000]) await relais.scheduled({ scheduledTime: t }, env);
    expect(envois).toHaveLength(1);
    expect(envois[0]![0]).toBe(APPLE);
    expect(envois[0]![1].body).toBeUndefined();
    const [, jeton, k] = /^vapid t=(.+), k=(.+)$/.exec((envois[0]![1].headers as Record<string, string>)['authorization']!)!;
    expect(k).toBe(cle);
    const oct = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const [a, b, s] = jeton!.split('.');
    const pub = await crypto.subtle.importKey('raw', oct(k!), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, oct(s!), new TextEncoder().encode(`${a}.${b}`))).toBe(true);
    expect(JSON.parse(atob(b!)).aud).toBe('https://web.push.apple.com');
  });
  it('refuse un mauvais mot de passe et une adresse inconnue', async () => {
    const { env, poser } = banc();
    expect((await poser({ id: 'telephone', adresse: APPLE, heures: [] }, 'faux')).status).toBe(401);
    for (const adresse of ['http://web.push.apple.com/a', 'https://exemple.com/a', 'https://push.apple.com.exemple.com/a', 'https://169.254.169.254/'])
      expect((await poser({ id: 'telephone', adresse, heures: [] })).status, adresse).toBe(400);
    const sans = { ...env, MOT_DE_PASSE: '' };
    expect((await relais.fetch(new Request('https://r.workers.dev/appareil', { method: 'PUT', headers: { authorization: 'Bearer ' }, body: '{}' }), sans)).status).toBe(401);
  });
  it('oublie une adresse morte', async () => {
    const { env, kv, poser } = banc();
    await poser({ id: 'telephone', adresse: APPLE, heures: [H] });
    vi.stubGlobal('fetch', async () => new Response(null, { status: 410 }));
    await relais.scheduled({ scheduledTime: H }, env);
    expect(JSON.parse(kv.get('appareils')!).telephone.adresse).toBeNull();
  });
});
