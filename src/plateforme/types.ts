import type { Bilan } from '../coeur/synchro.ts';
import type { Passe, Suite } from '../coeur/versions.ts';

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
  /** Met le fichier dans `.trash`, sauf `sansTrace` : pour un fichier qui vient d'être recopié ailleurs, ou un fichier technique. */
  supprimer(chemin: string, attendu: string, sansTrace?: boolean): Promise<boolean>;
  /** Contenu de `.trash` : chemin d'origine, et moment de la suppression en millisecondes (0 si inconnu). */
  corbeille(): Promise<{ chemin: string; quand: number }[]>;
  /** Remet un fichier de la corbeille à sa place, ou à côté si elle est prise. Rend son chemin. */
  restaurer(chemin: string): Promise<string>;
  /** Supprime définitivement le contenu de `.trash`. */
  viderCorbeille(): Promise<void>;
  synchroReglee(): Promise<boolean>;
  /** Windows : récupérer un dépôt dans un dossier, ou y relier un dossier de notes. */
  depot?: {
    /** Git est installé sur ce PC. */
    git(): Promise<boolean>;
    /** Dépôt du dossier ouvert ; `connexion` s'il a été relié par Cortex, et non par l'accès git du PC. */
    relie(): Promise<{ depot: string; connexion: boolean } | null>;
    /** Dossier libre où récupérer un dépôt, dans `parent` ou dans les Documents. */
    proposer(nom: string, parent?: string): Promise<string>;
    choisirParent(): Promise<string | null>;
    /** Récupère le dépôt dans ce dossier. S'il contient déjà des notes, elles sont ajoutées au dépôt. Puis l'ouvre. */
    relier(dossier: string, depot: string, branche: string, appareil: string): Promise<Bilan>;
  };
  synchroniser(appareil: string): Promise<Bilan>;
  /** États passés d'un fichier dans le dépôt, du plus récent au plus ancien ; null sans dépôt. `suite` reprend où on s'est arrêté. */
  histoire(chemin: string, suite: Suite | null): Promise<{ passes: Passe[]; suite: Suite | null } | null>;
  /** Contenu d'un fichier à un commit donné ; null s'il n'y était pas. */
  lirePasse(commit: string, chemin: string): Promise<Uint8Array | null>;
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
    /** Version portable : elle se remplace à la main, ses données restent à côté d'elle. */
    portable(): Promise<boolean>;
    telecharger(): Promise<void>;
    /** Ferme Cortex, installe et le rouvre. */
    installer(): Promise<void>;
  };
}
