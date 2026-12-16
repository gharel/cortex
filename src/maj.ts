// Code commun des mises à jour des applis installables : enregistrement du service worker, recherche d’une nouvelle
// version (au lancement, au retour dans l’appli, à la demande), application choisie par l’utilisateur.
// Fichier maître : perso/socle/maj.ts. Chaque appli en garde une copie identique, sans la modifier : toute évolution se
// fait ici puis se recopie (vérifier avec cmp). Aucune dépendance, aucun framework.
//
// Le service worker doit attendre le message { type: 'SKIP_WAITING' } avant de s’activer (Workbox en mode « prompt »).
// S’il s’active seul, appliquerMaj() recharge simplement la page.

export type EtatMaj = 'repos' | 'recherche' | 'telechargement' | 'prete' | 'a-jour' | 'hors-ligne' | 'echec';

export interface OptionsMaj {
  /** Adresse du service worker. */
  url: string;
  /** Clé de sessionStorage posée avant le rechargement, pour ne pas réafficher l’écran de lancement. */
  cle?: string;
  /** Vrai si la page affichée est déjà la nouvelle version (page servie par le réseau d’abord). */
  dejaAJour?: () => Promise<boolean>;
}

/** Textes français de chaque état, pour la ligne affichée à côté du bouton. */
export const TEXTES_MAJ: Record<EtatMaj, string> = {
  repos: '',
  recherche: 'Recherche en cours…',
  telechargement: 'Téléchargement de la nouvelle version…',
  prete: 'Nouvelle version prête.',
  'a-jour': 'Vous avez la dernière version.',
  'hors-ligne': 'Pas de connexion. Réessayez une fois en ligne.',
  echec: 'La recherche a échoué. Réessayez dans un instant.',
};

/** Au retour dans l’appli, pas plus d’une recherche toutes les cinq minutes. */
const DELAI_RETOUR = 5 * 60_000;

let options: OptionsMaj | null = null;
let etat: EtatMaj = 'repos';
let derniere = 0;
const abonnes = new Set<() => void>();
const suivis = new WeakSet<object>();

export const etatMaj = (): EtatMaj => etat;

/** Une recherche ou un téléchargement est en cours : le bouton attend. */
export const majOccupee = (e: EtatMaj): boolean => e === 'recherche' || e === 'telechargement';

/** Prévient à chaque changement d’état ; renvoie la fonction de désabonnement. */
export function abonnerMaj(f: () => void): () => void {
  abonnes.add(f);
  return () => {
    abonnes.delete(f);
  };
}

function changer(nouveau: EtatMaj): void {
  if (etat === nouveau) return;
  etat = nouveau;
  for (const f of abonnes) f();
}

async function installee(): Promise<void> {
  const inutile = await options?.dejaAJour?.().catch(() => false);
  changer(inutile ? 'a-jour' : 'prete');
}

/** Suit un service worker neuf jusqu’à la fin de son téléchargement. */
function suivre(sw: ServiceWorker): void {
  if (suivis.has(sw)) return;
  suivis.add(sw);
  if (etatMaj() !== 'prete') changer('telechargement');
  let finie = false;
  const noter = () => {
    if (finie || sw.state === 'installing') return;
    finie = true;
    if (sw.state !== 'redundant') void installee();
    else if (etatMaj() !== 'prete') changer('echec');
  };
  sw.addEventListener('statechange', noter);
  noter();
}

async function chercher(manuelle: boolean): Promise<void> {
  if (!options || majOccupee(etat)) return;
  derniere = Date.now();
  if (manuelle && etat !== 'prete') changer('recherche');
  try {
    const reg = await navigator.serviceWorker.register(options.url);
    // Sans version active, c’est la première installation : rien à annoncer.
    const examiner = () => {
      const sw = reg.installing ?? reg.waiting;
      if (sw && reg.active) suivre(sw);
    };
    if (!suivis.has(reg)) {
      suivis.add(reg);
      reg.addEventListener('updatefound', examiner);
      examiner();
    }
    await reg.update();
    examiner();
    if (etatMaj() === 'recherche') changer('a-jour');
  } catch {
    if (etatMaj() === 'recherche') changer(navigator.onLine ? 'echec' : 'hors-ligne');
  }
}

/** À appeler une fois au démarrage, dans la version construite seulement. */
export function demarrerMaj(o: OptionsMaj): void {
  if (options || !('serviceWorker' in navigator)) return;
  options = o;
  void chercher(false);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - derniere > DELAI_RETOUR) void chercher(false);
  });
}

/** Recherche demandée par l’utilisateur : l’état passe par « recherche » puis donne le résultat. */
export const rechercherMaj = (): Promise<void> => chercher(true);

/** Recherche silencieuse, pour une appli qui reste ouverte des heures. */
export const verifierMaj = (): Promise<void> => chercher(false);

/** Active la version prête et recharge la page ; seul l’onglet qui l’a demandé se recharge. */
export async function appliquerMaj(): Promise<void> {
  if (options?.cle) {
    try {
      sessionStorage.setItem(options.cle, '1');
    } catch {
      // Stockage bloqué : l’écran de lancement s’affichera, sans gravité.
    }
  }
  let recharge = false;
  const recharger = () => {
    if (recharge) return;
    recharge = true;
    location.reload();
  };
  const sw = (await navigator.serviceWorker.getRegistration())?.waiting;
  if (!sw) {
    recharger();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', recharger);
  sw.addEventListener('statechange', () => {
    if (sw.state === 'activated') recharger();
  });
  sw.postMessage({ type: 'SKIP_WAITING' });
}
