import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { fetch as fetchNatif } from '@tauri-apps/plugin-http';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { openUrl } from '@tauri-apps/plugin-opener';
import { base64, deBase64 } from '../coeur/octets.ts';
import type { Bilan } from '../coeur/synchro.ts';
import type { Passe } from '../coeur/versions.ts';
import type { Plateforme } from './types.ts';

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
  synchroReglee: () => invoke('synchro_reglee'),
  synchroniser: (appareil) => invoke<Bilan>('synchroniser', { appareil, quand: new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '') }),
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
