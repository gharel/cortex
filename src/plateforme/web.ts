import { Dexie, type Table } from 'dexie';
import { cheminLibre, estNote, ignore } from '../coeur/chemins.ts';
import { ConnexionFinie } from '../coeur/connexion.ts';
import { depotGitHub, ErreurGitHub, type DepotGitHub } from '../coeur/github.ts';
import { base64, deBase64, empreinte, versOctets } from '../coeur/octets.ts';
import { synchroniser, type Local } from '../coeur/synchro.ts';
import { arrivee, jetonDe, lireConnexion } from '../connexion.ts';
import { reglages } from '../reglages.ts';
import type { Plateforme } from './types.ts';

interface Ligne {
  chemin: string;
  octets: Uint8Array;
  sha: string;
  /** Moment de la suppression, dans `.trash`. */
  quand?: number;
}
class Base extends Dexie {
  fichiers!: Table<Ligne, string>;
  base!: Table<{ chemin: string; contenu: Uint8Array | string }, string>;
  divers!: Table<{ cle: string; valeur: unknown }, string>;
  constructor() {
    super('cortex');
    this.version(1).stores({ fichiers: 'chemin', base: 'chemin', divers: 'cle' });
  }
}
export const bd = new Base();

export const localWeb: Omit<Local, 'supprimer'> & Pick<Plateforme, 'supprimer'> = {
  async empreintes() {
    const r = new Map<string, string>();
    await bd.fichiers.each((f) => void r.set(f.chemin, f.sha));
    return r;
  },
  lire: async (c) => (await bd.fichiers.get(c))?.octets ?? null,
  async ecrire(chemin, octets, attendu) {
    const sha = await empreinte(octets);
    return bd.transaction('rw', bd.fichiers, async () => {
      if (((await bd.fichiers.get(chemin))?.sha ?? '') !== attendu) return false;
      await bd.fichiers.put({ chemin, octets, sha });
      return true;
    });
  },
  supprimer: (chemin, attendu, sansTrace) =>
    bd.transaction('rw', bd.fichiers, async () => {
      const f = await bd.fichiers.get(chemin);
      if ((f?.sha ?? '') !== attendu) return false;
      if (f) {
        const cles = new Set(sansTrace ? [] : await bd.fichiers.where('chemin').startsWith('.trash/').primaryKeys());
        if (!sansTrace) await bd.fichiers.put({ ...f, chemin: cheminLibre(`.trash/${chemin}`, (c) => cles.has(c)), quand: Date.now() });
        await bd.fichiers.delete(chemin);
      }
      return true;
    }),
  async base() {
    const commit = ((await bd.divers.get('commit'))?.valeur as string) ?? '';
    return { commit, fichiers: new Map((await bd.base.toArray()).map((x) => [x.chemin, x.contenu])) };
  },
  async poserBase(chemin, o) {
    if (!o) await bd.base.delete(chemin);
    else await bd.base.put({ chemin, contenu: estNote(chemin) || chemin.startsWith('.cortex/') ? o : await empreinte(o) });
  },
  poserCommit: async (valeur) => void (await bd.divers.put({ cle: 'commit', valeur })),
};

// Clés chiffrées par une clé que le navigateur n'exporte pas. C'est moins fort que le coffre de Windows :
// un script exécuté dans la page pourrait les lire.
async function cleLocale(): Promise<CryptoKey> {
  const deja = (await bd.divers.get('cle'))?.valeur as CryptoKey | undefined;
  if (deja) return deja;
  const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return bd.transaction('rw', bd.divers, async () => {
    const x = (await bd.divers.get('cle'))?.valeur as CryptoKey | undefined;
    if (!x) await bd.divers.put({ cle: 'cle', valeur: k });
    return x ?? k;
  });
}

const depotRegle = (cle: string) => depotGitHub(reglages.value.depot, cle, reglages.value.branche || 'main');
/** La connexion l'emporte sur une clé. Un jeton refusé avant son terme est remplacé une fois ; ensuite, l'accès est retiré. */
async function avecDepot<T>(f: (d: DepotGitHub) => Promise<T>): Promise<T> {
  const refuse = (e: unknown) => e instanceof ErreurGitHub && e.statut === 401;
  const jeton = await jetonDe(web);
  try {
    return await f(depotRegle(jeton || (await web.secret('github'))));
  } catch (e) {
    if (!jeton || !refuse(e)) throw e;
    const neuf = await jetonDe(web, jeton);
    try {
      return await f(depotRegle(neuf));
    } catch (x) {
      throw refuse(x) ? new ConnexionFinie() : x;
    }
  }
}
/** Une base décrit un dépôt précis. Gardée pour un autre, elle ferait passer ses fichiers absents pour des suppressions. */
async function verifierBase(): Promise<void> {
  const ici = `${reglages.value.depot.toLowerCase()}#${reglages.value.branche || 'main'}`;
  await bd.transaction('rw', bd.divers, bd.base, async () => {
    const avant = (await bd.divers.get('depot'))?.valeur;
    if (avant === ici) return;
    if (avant) await Promise.all([bd.base.clear(), bd.divers.delete('commit')]);
    await bd.divers.put({ cle: 'depot', valeur: ici });
  });
}
/** Première synchro : les fichiers absents d'ici arrivent par six à la fois, et leur nombre s'affiche. */
async function parPaquets(d: DepotGitHub): Promise<DepotGitHub> {
  if ((await localWeb.base()).commit) return d;
  const ici = new Set((await localWeb.empreintes()).values());
  const avance = new Map<string, Promise<Uint8Array>>();
  return {
    ...d,
    async arbre(commit) {
      const a = await d.arbre(commit);
      const file = [...new Set([...a].filter(([c, s]) => !ignore(c) && !ici.has(s)).map(([, s]) => s))];
      let fait = 0;
      arrivee.value = { fait, total: file.length };
      const suivant = async (): Promise<void> => {
        const s = file.shift();
        if (!s) return;
        const p = d.blob(s);
        avance.set(s, p);
        await p;
        arrivee.value = { fait: ++fait, total: arrivee.value?.total ?? fait };
        return suivant();
      };
      await Promise.all(Array.from({ length: 6 }, suivant));
      return a;
    },
    blob: (sha) => avance.get(sha) ?? d.blob(sha),
  };
}

export const web: Plateforme = {
  genre: 'web',
  ouvert: async () => 'Cet appareil',
  lister: async () => [...(await localWeb.empreintes())].map(([chemin, marque]) => ({ chemin, marque })),
  lire: localWeb.lire,
  ecrire: localWeb.ecrire,
  supprimer: localWeb.supprimer,
  corbeille: async () => (await bd.fichiers.where('chemin').startsWith('.trash/').toArray()).map((f) => ({ chemin: f.chemin.slice(7), quand: f.quand ?? 0 })),
  restaurer: (chemin) =>
    bd.transaction('rw', bd.fichiers, async () => {
      const f = await bd.fichiers.get(`.trash/${chemin}`);
      if (!f) throw new Error('Ce fichier n’est plus dans la corbeille.');
      const cles = new Set((await bd.fichiers.toCollection().primaryKeys()).map((c) => c.toLowerCase()));
      const libre = cheminLibre(chemin, (c) => cles.has(c.toLowerCase()));
      await bd.fichiers.put({ chemin: libre, octets: f.octets, sha: f.sha });
      await bd.fichiers.delete(f.chemin);
      return libre;
    }),
  viderCorbeille: async () => void (await bd.fichiers.where('chemin').startsWith('.trash/').delete()),
  async synchroReglee() {
    // Dès l'ouverture : une base d'avant la 1.4.0 ne dit pas encore de quel dépôt elle vient.
    if (reglages.value.depot && !(await bd.divers.get('depot'))) await verifierBase();
    return Boolean(reglages.value.depot && ((await lireConnexion(web)) || (await web.secret('github'))));
  },
  async synchroniser(appareil) {
    const passe = async () => {
      await verifierBase();
      return avecDepot(async (d) => synchroniser(localWeb, await parPaquets(d), appareil)).finally(() => (arrivee.value = null));
    };
    // Un seul onglet synchronise à la fois.
    return navigator.locks ? navigator.locks.request('cortex-synchro', passe) : passe();
  },
  histoire: async (chemin, suite) => ((await web.synchroReglee()) ? avecDepot((d) => d.histoire(chemin, suite)) : null),
  lirePasse: (commit, chemin) => avecDepot((d) => d.lirePasse(commit, chemin)),
  async secret(nom) {
    const s = (await bd.divers.get(`secret:${nom}`))?.valeur as string | undefined;
    if (!s) return '';
    const o = deBase64(s);
    try {
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: o.slice(0, 12) }, await cleLocale(), o.slice(12)));
    } catch {
      return '';
    }
  },
  async poserSecret(nom, valeur) {
    if (!valeur) return void (await bd.divers.delete(`secret:${nom}`));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cleLocale(), versOctets(valeur)));
    const tout = new Uint8Array(12 + c.length);
    tout.set(iv);
    tout.set(c, 12);
    await bd.divers.put({ cle: `secret:${nom}`, valeur: base64(tout) });
  },
  fetch: (...a) => fetch(...a),
  async notifier(titre, corps, cle, chemin) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(titre, { body: corps, tag: cle, icon: 'pwa-192x192.png', data: { chemin } });
    else new Notification(titre, { body: corps, tag: cle });
  },
  permissionNotifier: async () => 'Notification' in window && (await Notification.requestPermission()) === 'granted',
  ouvrirLien: (u) => void window.open(u, '_blank', 'noopener,noreferrer'),
};
