// Filet de la dernière seconde : la frappe est gardée aussitôt dans le navigateur, avant que la note soit écrite.
import { effect } from '@preact/signals';
import { nomDe, dossierDe } from './coeur/chemins.ts';
import { dater } from './coffre.ts';
import { creerNote, dire, direErreur, ecrireNote, notes, ouvert, pret } from './etat.ts';

const PREFIXE = 'cortex:brouillon:';
const cle = (chemin: string) => `${PREFIXE}${ouvert.peek() ?? ''}|${chemin}`;
/** `base` : texte du fichier que la frappe modifie. */
export function garderBrouillon(chemin: string, texte: string, base: string): void {
  try {
    localStorage.setItem(cle(chemin), JSON.stringify({ texte, base }));
  } catch {
    // Stockage plein ou bloqué : il reste l'enregistrement normal, une demi-seconde plus tard.
  }
}
export function effacerBrouillon(chemin: string): void {
  try {
    localStorage.removeItem(cle(chemin));
  } catch {
    // Rien à effacer.
  }
}
/** Écrit ce qui n'avait pas eu le temps de l'être. Une note changée entre-temps est fusionnée. */
async function reprendre(): Promise<void> {
  const debut = cle('');
  const l = Object.keys(localStorage).filter((k) => k.startsWith(debut)).map((k) => [k, localStorage.getItem(k)!] as const);
  for (const [k, brut] of l) {
    const chemin = k.slice(debut.length);
    const { texte, base } = JSON.parse(brut) as { texte: string; base: string };
    const n = notes.value.get(chemin);
    if (texte !== base && n?.texte !== texte) {
      if (n) await ecrireNote(chemin, dater(texte), base);
      else await creerNote(dossierDe(chemin), nomDe(chemin), texte);
      dire(`Tes derniers mots dans « ${nomDe(chemin)} » sont repris.`);
    }
    // La note a pu être rouverte et modifiée pendant ce temps : ce nouveau brouillon reste.
    if (localStorage.getItem(k) === brut) localStorage.removeItem(k);
  }
}
let coffreRepris: string | null = null;
export const demarrerBrouillons = (): void =>
  void effect(() => {
    if (!pret.value || !ouvert.value || coffreRepris === ouvert.value) return;
    coffreRepris = ouvert.value;
    void reprendre().catch(direErreur);
  });
