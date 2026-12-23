import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { fetch as fetchNatif } from '@tauri-apps/plugin-http';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { openUrl } from '@tauri-apps/plugin-opener';
import { ConnexionFinie } from '../coeur/connexion.ts';
import { base64, deBase64 } from '../coeur/octets.ts';
import { momentFichier } from '../coeur/chemins.ts';
import type { Bilan } from '../coeur/synchro.ts';
import type { Passe } from '../coeur/versions.ts';
import { jetonDe, lireConnexion } from '../connexion.ts';
import type { Plateforme } from './types.ts';

const relie = () => invoke<{ depot: string; connexion: boolean } | null>('depot_relie');
/** Git reçoit le jeton de la connexion. S'il est refusé avant son terme, il est remplacé une fois. */
async function avecJeton<T>(f: (jeton: string) => Promise<T>): Promise<T> {
  const refuse = (e: unknown) => /^Accès refusé par GitHub/.test(String(e));
  const jeton = await jetonDe(windows);
  if (!jeton) throw new ConnexionFinie();
  try {
    return await f(jeton);
  } catch (e) {
    if (!refuse(e)) throw e;
    const neuf = await jetonDe(windows, jeton);
    try {
      return await f(neuf);
    } catch (x) {
      throw refuse(x) ? new ConnexionFinie() : x;
    }
  }
}

// Le dossier du coffre est tenu côté Rust : l'interface ne peut désigner que des chemins relatifs à ce dossier.
export const windows: Plateforme = {
  genre: 'windows',
  ouvert: () => invoke<string | null>('dossier'),
  async choisirDossier() {
    const d = await open({ directory: true, title: 'Choisir le dossier des notes' });
    return d ? invoke<string>('ouvrir_dossier', { dossier: d }) : null;
  },
  creerDossier: () => invoke<string>('creer_dossier'),
  lister: () => invoke('lister'),
  async lire(chemin) {
    const b = await invoke<string | null>('lire', { chemin });
    return b === null ? null : deBase64(b);
  },
  ecrire: (chemin, octets, attendu) => invoke('ecrire', { chemin, contenu: base64(octets), attendu }),
  supprimer: (chemin, attendu, sansTrace = false) => invoke('supprimer', { chemin, attendu, sansTrace }),
  corbeille: () => invoke('corbeille'),
  restaurer: (chemin) => invoke('restaurer', { chemin }),
  viderCorbeille: () => invoke('vider_corbeille'),
  async synchroReglee() {
    const [r, c] = await Promise.all([relie(), lireConnexion(windows)]);
    return Boolean(r && (!r.connexion || c));
  },
  async synchroniser(appareil) {
    const passe = (jeton: string) => invoke<Bilan>('synchroniser', { appareil, quand: momentFichier(), jeton });
    return (await relie())?.connexion ? avecJeton(passe) : passe('');
  },
  depot: {
    git: () => invoke<boolean>('git_present'),
    relie,
    proposer: (nom, parent) => invoke<string>('proposer_dossier', { nom, parent: parent ?? null }),
    choisirParent: () => open({ directory: true, title: 'Où ranger le dossier des notes ?' }),
    async relier(dossier, depot, branche, appareil) {
      const c = await lireConnexion(windows);
      const auteur = { nom: c?.compte ?? '', adresse: c ? `${c.numero}+${c.compte}@users.noreply.github.com` : '' };
      return avecJeton((jeton) => invoke<Bilan>('relier_dossier', { dossier, depot, branche, auteur, appareil, quand: momentFichier(), jeton }));
    },
  },
  async histoire(chemin, suite) {
    const saut = suite?.page ?? 0;
    const passes = await invoke<Passe[] | null>('histoire', { chemin, saut });
    return passes && { passes, suite: passes.length < 300 ? null : { chemin, depuis: '', page: saut + 300 } };
  },
  async lirePasse(commit, chemin) {
    const b = await invoke<string | null>('lire_passe', { commit, chemin });
    return b === null ? null : deBase64(b);
  },
  secret: (nom) => invoke('secret', { nom }),
  poserSecret: (nom, valeur) => invoke('poser_secret', { nom, valeur }),
  fetch: fetchNatif as typeof fetch,
  async notifier(title, body) {
    if (await isPermissionGranted()) sendNotification({ title, body });
  },
  permissionNotifier: async () => (await isPermissionGranted()) || (await requestPermission()) === 'granted',
  ouvrirLien: (u) => void openUrl(u),
  maj: {
    chercher: () => invoke<string | null>('chercher_maj'),
    portable: () => invoke<boolean>('est_portable'),
    telecharger: () => invoke('telecharger_maj'),
    installer: () => invoke('installer_maj'),
  },
};
