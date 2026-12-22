import type { Bilan } from '../coeur/synchro.ts';

/** Tout ce qui diffère entre le navigateur et l'application Windows. */
export interface Plateforme {
  genre: 'web' | 'windows';
  /** Dossier ouvert (Windows), ou nom affiché de la copie locale (web) ; null si rien n'est ouvert. */
  ouvert(): Promise<string | null>;
  choisirDossier?(): Promise<string | null>;
  /** Crée « Cortex » dans les Documents, ou l'ouvre s'il existe. */
  creerDossier?(): Promise<string | null>;
  lister(): Promise<{ chemin: string; marque: string }[]>;
  lire(chemin: string): Promise<Uint8Array | null>;
  /** `attendu` : empreinte git vue avant d'écrire, '' si le fichier ne doit pas exister. false s'il a changé. */
  ecrire(chemin: string, octets: Uint8Array, attendu: string): Promise<boolean>;
  /** Met le fichier dans `.trash`. */
  supprimer(chemin: string, attendu: string): Promise<boolean>;
  synchroReglee(): Promise<boolean>;
  synchroniser(appareil: string): Promise<Bilan>;
  secret(nom: string): Promise<string>;
  poserSecret(nom: string, valeur: string): Promise<void>;
  /** Requête sans la limite CORS quand la plateforme le permet. */
  fetch: typeof fetch;
  notifier(titre: string, corps: string, cle: string, chemin: string): Promise<void>;
  permissionNotifier(): Promise<boolean>;
  ouvrirLien(url: string): void;
  /** Mise à jour de l'application Windows ; sur le web, c'est le service worker (maj.ts). */
  maj?: {
    /** Numéro de la version plus récente, ou null. */
    chercher(): Promise<string | null>;
    telecharger(): Promise<void>;
    /** Ferme Cortex, installe et le rouvre. */
    installer(): Promise<void>;
  };
}
