import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { versTexte } from '../coeur/octets.ts';
import { fichiers, notes } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { ICONES } from './icones-lucide.ts';

export type NomIcone = keyof typeof ICONES;
export const Icone = ({ nom }: { nom: NomIcone }) => <svg class="i" viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONES[nom] }} />;

// ---------- Navigation ----------
export type Ecran = 'jour' | 'notes' | 'capture' | 'assistant' | 'graphe' | 'reglages';
const ECRANS: Ecran[] = ['jour', 'notes', 'capture', 'assistant', 'graphe', 'reglages'];
function lireRoute(): { ecran: Ecran; chemin?: string; mode?: string } {
  const [tete = '', ...reste] = location.hash.slice(1).split('/');
  if (tete === 'note') {
    try {
      return { ecran: 'notes', chemin: decodeURIComponent(reste.join('/')) };
    } catch {
      return { ecran: 'notes' };
    }
  }
  return { ecran: ECRANS.includes(tete as Ecran) ? (tete as Ecran) : 'jour', ...(reste[0] && { mode: reste[0] }) };
}
export const route = signal(lireRoute());
addEventListener('hashchange', () => {
  route.value = lireRoute();
  scrollTo(0, 0);
});
export const aller = (h: string): void => void (location.hash = h);
export const ouvrirNote = (chemin: string): void => aller(`note/${encodeURIComponent(chemin)}`);

export function LienNote({ chemin, nom }: { chemin: string; nom?: string }) {
  return (
    <button type="button" class="lien" onClick={() => ouvrirNote(chemin)}>
      {nom ?? notes.value.get(chemin)?.titre ?? nomDe(chemin)}
    </button>
  );
}

// ---------- Médias ----------
const TYPES: Record<string, string> = {
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  m4a: 'audio/mp4', mp4: 'audio/mp4', webm: 'audio/webm', ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav',
};
export function Media({ chemin }: { chemin: string }) {
  const [url, poser] = useState<string>();
  const marque = fichiers.value.get(chemin);
  const type = TYPES[chemin.split('.').pop()!.toLowerCase()];
  useEffect(() => {
    let u: string | undefined;
    let fini = false;
    if (type)
      void pf.lire(chemin).then((o) => {
        if (o && !fini) poser((u = URL.createObjectURL(new Blob([new Uint8Array(o)], { type }))));
      });
    return () => {
      fini = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [chemin, marque, type]);
  if (!type) return <span class="att">{chemin}</span>;
  if (!url) return <span class="att">Chargement de {nomDe(chemin)}</span>;
  return type.startsWith('audio') ? <audio controls src={url} aria-label={nomDe(chemin)} /> : <img src={url} alt={nomDe(chemin)} />;
}

// ---------- Boîte de dialogue ----------
export function Dialogue({ titre, fermer, children }: { titre: string; fermer: () => void; children: ComponentChildren }) {
  const r = useRef<HTMLDialogElement>(null);
  useEffect(() => r.current?.showModal(), []);
  return (
    <dialog ref={r} onClose={fermer} aria-label={titre}>
      <div class="pile" style="gap:16px">
        <h2>{titre}</h2>
        {children}
      </div>
    </dialog>
  );
}

export const dateLisible = (j: string): string => {
  const d = new Date(`${j}T12:00:00`);
  const n = Math.round((d.getTime() - new Date(new Date().setHours(12, 0, 0, 0)).getTime()) / 864e5);
  if (n === 0) return 'aujourd’hui';
  if (n === 1) return 'demain';
  if (n === -1) return 'hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};
export const heureLisible = (d: Date): string => `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
export { versTexte };
