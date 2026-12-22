import { effect, signal } from '@preact/signals';
import type { IdMoteur } from './coeur/ia.ts';
import type { Choix } from './coeur/vues.ts';

/** Réglages propres à cet appareil. Les clés n'y sont jamais : voir Plateforme.secret. */
export interface Reglages {
  appareil: string;
  depot: string;
  branche: string;
  boite: string;
  /** Dossiers du coffre ; vides, ils sont reconnus à leur nom. */
  archives: string;
  journal: string;
  modeles: string;
  heureRappel: string;
  rappels: boolean;
  relais: string;
  moteur: IdMoteur;
  moteurs: Partial<Record<IdMoteur, { url?: string; modele?: string }>>;
  transcription: 'appareil' | 'openai' | 'non';
  garderSon: boolean;
  /** Affichage, filtres et tri gardés pour chaque vue. */
  vues: Record<string, Partial<Choix>>;
  panneau: boolean;
}
const CLE = 'cortex:reglages';
const telephone = /iPhone|iPad|Android/.exec(navigator.userAgent)?.[0];
const defaut: Reglages = {
  appareil: telephone ?? 'PC',
  depot: '',
  branche: 'main',
  boite: '',
  archives: '',
  journal: '',
  modeles: '',
  heureRappel: '08:00',
  rappels: false,
  relais: '',
  moteur: 'claude',
  moteurs: {},
  transcription: 'non',
  garderSon: true,
  vues: {},
  panneau: true,
};
function lire(): Reglages {
  try {
    return { ...defaut, ...(JSON.parse(localStorage.getItem(CLE) ?? '{}') as Partial<Reglages>) };
  } catch {
    return defaut;
  }
}
export const reglages = signal<Reglages>(lire());
export const regler = (r: Partial<Reglages>): void => void (reglages.value = { ...reglages.value, ...r });
effect(() => {
  const v = JSON.stringify(reglages.value);
  try {
    localStorage.setItem(CLE, v);
  } catch {
    // Stockage bloqué : les réglages durent le temps de la session.
  }
});
