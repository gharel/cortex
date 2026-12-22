// Rappels : affichés par l'application ouverte, ou par le service worker réveillé par le relais.
import { effect } from '@preact/signals';
import { rappels, type Rappel } from './coeur/taches.ts';
import { actives } from './etat.ts';
import { pf } from './plateforme/index.ts';
import { regler, reglages } from './reglages.ts';

export interface EtatRappels {
  rappels: Rappel[];
  /** Rappels déjà montrés sur cet appareil. */
  montres: Record<string, number>;
}
// Base à part, lue aussi par public/rappels-sw.js.
function base(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('cortex-rappels', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('etat');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
async function changer(f: (e: EtatRappels) => void): Promise<EtatRappels> {
  const bd = await base();
  return new Promise((ok, ko) => {
    const t = bd.transaction('etat', 'readwrite');
    const s = t.objectStore('etat');
    const l = s.get('etat');
    let e: EtatRappels;
    l.onsuccess = () => {
      e = (l.result as EtatRappels | undefined) ?? { rappels: [], montres: {} };
      f(e);
      s.put(e, 'etat');
    };
    t.oncomplete = () => (bd.close(), ok(e));
    t.onerror = () => ko(t.error);
  });
}

let envoyees = '';
const identifiant = () => {
  let id = localStorage.getItem('cortex:relais-id');
  if (!id) localStorage.setItem('cortex:relais-id', (id = crypto.randomUUID()));
  return id;
};
/** Donne au relais les heures à venir et, sur le web, l'adresse où réveiller cet appareil. Jamais le texte des tâches. */
async function prevenirRelais(force = false): Promise<void> {
  const { relais, heureRappel } = reglages.value;
  const mdp = relais && (await pf.secret('relais'));
  if (!relais || !mdp) return;
  const l = rappels(actives.value, heureRappel, Date.now(), 0);
  const heures = [...new Set(l.map((r) => r.quand))].slice(0, 500);
  const reg = pf.genre === 'web' ? await navigator.serviceWorker?.getRegistration() : undefined;
  const adresse = (await reg?.pushManager?.getSubscription())?.endpoint ?? null;
  const v = JSON.stringify({ id: identifiant(), adresse, heures });
  if (v === envoyees && !force) return;
  const r = await pf.fetch(`${relais.replace(/\/+$/, '')}/appareil`, { method: 'PUT', headers: { Authorization: `Bearer ${mdp}`, 'Content-Type': 'application/json' }, body: v });
  if (!r.ok) throw new Error(r.status === 401 ? 'Le relais refuse ce mot de passe.' : `Le relais répond ${r.status}.`);
  envoyees = v;
}

/** Relie cet appareil au relais, pour être prévenu application fermée. */
export async function relier(): Promise<void> {
  const r = await pf.fetch(reglages.value.relais).catch(() => null);
  const etat = r?.ok ? ((await r.json()) as { cle?: string; pret?: boolean }) : null;
  if (!etat) throw new Error('Le relais est injoignable : vérifie son adresse.');
  if (!etat.pret || !etat.cle) throw new Error('Le relais répond, mais il lui manque un réglage.');
  if (!(await pf.secret('relais'))) throw new Error('Enregistre d’abord le mot de passe du relais.');
  if (pf.genre === 'web') {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg?.pushManager) throw new Error('Sur iPhone, ajoute d’abord Cortex à l’écran d’accueil, puis ouvre-le de là.');
    const cle = Uint8Array.from(atob(etat.cle.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle });
  }
  await prevenirRelais(true);
}

/** Active ou coupe les notifications de cet appareil. */
export async function activerRappels(oui: boolean): Promise<void> {
  if (oui && !(await pf.permissionNotifier())) {
    regler({ rappels: false });
    throw new Error('Les notifications sont refusées : autorise-les dans les réglages du système. Sur iPhone, ajoute d’abord Cortex à l’écran d’accueil.');
  }
  regler({ rappels: oui });
}

export function demarrerRappels(): void {
  let attente: ReturnType<typeof setTimeout>;
  effect(() => {
    const l = rappels(actives.value, reglages.value.heureRappel);
    void changer((e) => void (e.rappels = l)).catch(() => {});
    clearTimeout(attente);
    attente = setTimeout(() => void prevenirRelais().catch(() => {}), 5000);
  });
  const passer = async () => {
    if (!reglages.value.rappels) return;
    const maintenant = Date.now();
    const dus: Rappel[] = [];
    await changer((e) => {
      for (const r of e.rappels)
        if (r.quand <= maintenant && !e.montres[r.cle]) {
          e.montres[r.cle] = maintenant;
          dus.push(r);
        }
      for (const [c, q] of Object.entries(e.montres)) if (q < maintenant - 30 * 864e5) delete e.montres[c];
    });
    for (const r of dus) await pf.notifier(r.titre, r.chemin.replace(/\.md$/, ''), r.cle, r.chemin);
  };
  setInterval(() => void passer().catch(() => {}), 20_000);
  setTimeout(() => void passer().catch(() => {}), 3000);
}
