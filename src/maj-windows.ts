// Mise à jour de l'application Windows : cherchée et téléchargée sans rien demander, installée au redémarrage
// choisi par l'utilisateur, ou quand il quitte Cortex.
import { signal } from '@preact/signals';
import { avantSynchro, avis, dire, direErreur } from './etat.ts';
import { majOccupee, type EtatMaj } from './maj.ts';
import { pf } from './plateforme/index.ts';
import { captureEnCours } from './ui/capture.tsx';

export const majWindows = signal<{ etat: EtatMaj; version?: string }>({ etat: 'repos' });

/** Vrai pour le programme sans installation : on ouvre la page de téléchargement au lieu d'installer. */
export const portable = signal(false);
export const PAGE_VERSION = 'https://github.com/gharel/cortex/releases/latest';

/** Sans demande de l'utilisateur, un échec reste muet : la recherche suivante réessaiera. */
export async function chercherMajWindows(manuelle = false): Promise<void> {
  const avant = majWindows.value;
  if (!pf.maj || majOccupee(avant.etat)) return;
  if (manuelle) majWindows.value = { etat: 'recherche' };
  try {
    const version = await pf.maj.chercher();
    if (!version) return void (majWindows.value = { etat: manuelle ? 'a-jour' : 'repos' });
    if (!portable.value && (avant.etat !== 'prete' || avant.version !== version)) {
      majWindows.value = { etat: 'telechargement', version };
      await pf.maj.telecharger();
    }
    majWindows.value = { etat: 'prete', version };
  } catch {
    majWindows.value = avant.etat === 'prete' ? avant : { etat: !manuelle ? 'repos' : navigator.onLine ? 'echec' : 'hors-ligne' };
  }
}

export async function installerMajWindows(): Promise<void> {
  if (portable.value) return pf.ouvrirLien(PAGE_VERSION);
  if (captureEnCours()) return dire('Une capture n’est pas enregistrée : termine-la, puis redémarre.');
  avis.value = null;
  for (const f of avantSynchro) await f();
  if (avis.peek()?.erreur) return; // la saisie n'a pas pu être enregistrée
  await pf.maj?.installer().catch(direErreur);
}

/** Cortex reste ouvert des jours près de l'horloge : on cherche au lancement, puis toutes les six heures. */
export function demarrerMajWindows(): void {
  void chercherMajWindows();
  setInterval(() => void chercherMajWindows(), 6 * 3_600_000);
}
