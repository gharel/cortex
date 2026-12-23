import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { versTexte } from '../coeur/octets.ts';
import { cote, nomDeChemin, vues } from '../coffre.ts';
import { fichiers } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { ICONES } from './icones-lucide.ts';

export type NomIcone = keyof typeof ICONES;
export const Icone = ({ nom }: { nom: NomIcone }) => <svg class="i" viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONES[nom] }} />;

export const ICONE_TYPE: Record<string, NomIcone> = { projet: 'layout-grid', client: 'user', cr: 'message-square', ressource: 'book-open', journal: 'calendar-check', process: 'list-ordered' };
/** Icône du type de note, dans un carré de sa couleur. */
export const Jeton = ({ type }: { type: string }) => <span class="jeton"><Icone nom={ICONE_TYPE[type] ?? 'file-text'} /></span>;
/** Ronds de fond du bandeau et des couvertures. */
export const Ronds = () => <svg class="ronds" viewBox="0 0 800 180" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><circle cx="720" cy="26" r="92" /><circle cx="596" cy="128" r="34" /><circle cx="540" cy="52" r="12" /><circle cx="486" cy="150" r="20" /><circle cx="764" cy="168" r="30" /></svg>;

// ---------- Navigation ----------
export type Ecran = 'bienvenue' | 'synchro' | 'versions' | 'jour' | 'notes' | 'capture' | 'assistant' | 'graphe' | 'reglages' | 'vue' | 'etiquette' | 'corbeille' | 'controle' | 'liste' | 'menu';
const ECRANS: Ecran[] = ['bienvenue', 'synchro', 'jour', 'notes', 'capture', 'assistant', 'graphe', 'reglages', 'vue', 'etiquette', 'corbeille', 'controle', 'liste', 'menu'];
export const NOMS: Record<Ecran, string> = { bienvenue: 'Bienvenue', synchro: 'Activer la synchro', versions: 'Versions', jour: 'Aujourd’hui', notes: 'Notes', capture: 'Capturer', assistant: 'Assistant', graphe: 'Graphe', reglages: 'Réglages', vue: 'Vue', etiquette: 'Étiquette', corbeille: 'Corbeille', controle: 'Vérifier le coffre', liste: 'Toutes les notes', menu: 'Menu' };
const decoder = (t: string): string => {
  try {
    return decodeURIComponent(t);
  } catch {
    return '';
  }
};
function lireRoute(): { ecran: Ecran; chemin?: string; mode?: string; version?: string } {
  const [tete = '', ...reste] = location.hash.slice(1).split('/');
  const suite = decoder(reste.join('/'));
  // Versions d'une note : #versions/<note>, puis /<version> quand l'une est choisie.
  if (tete === 'versions' && reste[0]) return { ecran: 'versions', chemin: decoder(reste[0]), ...(reste[1] && { version: decoder(reste[1]) }) };
  if (tete === 'note') return { ecran: 'notes', ...(suite && { chemin: suite }) };
  return { ecran: ECRANS.includes(tete as Ecran) ? (tete as Ecran) : 'jour', ...(suite && { mode: suite }) };
}
export const route = signal(lireRoute());
/** Nom de l'écran affiché, celui de la vue ou de l'étiquette compris. */
export const nomEcran = ({ ecran, mode } = route.value): string => (ecran === 'vue' ? (vues.value.find((v) => v.id === mode)?.nom ?? NOMS.vue) : ecran === 'etiquette' ? `#${mode}` : NOMS[ecran]);
/** Liste d'où l'on a ouvert une note : la flèche de la note y ramène, même après être passé par d'autres notes. */
export const origine = signal({ nom: NOMS.notes, h: 'notes' });
const SANS_RETOUR: Ecran[] = ['bienvenue', 'synchro', 'capture', 'menu'];
/** Présentation du téléphone : une colonne, barre d'onglets en bas. */
const etroit = matchMedia('(max-width: 899px)');
export const petit = signal(etroit.matches);
etroit.addEventListener('change', () => (petit.value = etroit.matches));
// Chaque écran retrouve sa position au retour ; une note s'ouvre toujours en haut.
const positions = new Map<string, number>();
let ici = location.hash;
history.scrollRestoration = 'manual';
const zone = () => (petit.value ? document.scrollingElement : document.querySelector('.scene'));
addEventListener('hashchange', (e) => {
  positions.set(ici, zone()?.scrollTop ?? 0);
  ici = location.hash;
  const avant = route.value;
  const h = new URL(e.oldURL).hash.slice(1);
  route.value = lireRoute();
  if (route.value.chemin && !avant.chemin) origine.value = SANS_RETOUR.includes(avant.ecran) ? { nom: NOMS.notes, h: 'notes' } : { nom: nomEcran(avant), h: h || 'jour' };
});
/** À appeler une fois l'écran affiché. */
export const replacer = (): void => zone()?.scrollTo(0, route.value.chemin ? 0 : (positions.get(ici) ?? 0));
/** Raccourci affiché. Un navigateur garde Ctrl+N pour lui : sur le web, c'est Alt+N. */
export const touche = (c: string): string => `${c === 'N' && pf.genre === 'web' ? 'Alt' : 'Ctrl'} + ${c}`;
export const aller = (h: string): void => void (location.hash = h);
export const ouvrirNote = (chemin: string): void => aller(`note/${encodeURIComponent(chemin)}`);
export const ouvrirVersions = (chemin: string, version = ''): void => aller(`versions/${encodeURIComponent(chemin)}${version && `/${encodeURIComponent(version)}`}`);

/** Ctrl + clic ouvre la note à côté de celle qui est affichée (ordinateur). */
export const suivre = (e: MouseEvent, chemin: string): void => {
  if ((e.ctrlKey || e.metaKey) && !petit.value && route.value.chemin) cote.value = chemin;
  else ouvrirNote(chemin);
};
export function LienNote({ chemin, nom }: { chemin: string; nom?: string }) {
  return (
    <button type="button" class="lien" data-lien={chemin} onClick={(e) => suivre(e, chemin)}>
      {nom ?? nomDeChemin(chemin)}
    </button>
  );
}
export const lisibleChemin = (d: string): string => d.replaceAll('/', ' / ');

/** Bouton réduit à son icône, avec son nom au survol et pour les lecteurs d'écran. */
export const Bic = ({ nom, icone, faire, plein, actif, classe = '' }: { nom: string; icone: NomIcone; faire: (e: MouseEvent) => void; plein?: boolean; actif?: boolean; classe?: string }) => (
  <button type="button" class={`ui-btn ui-btn--ghost ui-btn--icon ${classe}${plein ? ' plein' : ''}`} aria-label={nom} title={nom} onClick={faire} {...(actif !== undefined && { 'aria-pressed': actif })}><Icone nom={icone} /></button>
);

// ---------- Menus ----------
export interface Choisir {
  nom: string;
  icone: NomIcone;
  faire: () => void;
}
interface OuvertA {
  x: number;
  y: number;
  haut: number;
  groupes: { titre: string; l: Choisir[] }[];
  retour: HTMLElement | null;
}
const menu = signal<OuvertA | null>(null);
export const fermerMenu = (): void => void (menu.value = null);
/** Ouvre un menu sous un élément, ou sous un point de la page. */
export function ouvrirMenu(a: HTMLElement | { left: number; right: number; top: number; bottom: number }, groupes: { titre: string; l: Choisir[] }[]): void {
  const r = a instanceof HTMLElement ? a.getBoundingClientRect() : a;
  menu.value = { x: r.left, y: r.bottom + 6, haut: r.top, groupes: groupes.filter((g) => g.l.length), retour: a instanceof HTMLElement ? a : (document.activeElement as HTMLElement | null) };
}
export function Menu() {
  const m = menu.value;
  const r = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const d = r.current;
    if (!m || !d) return;
    const b = d.getBoundingClientRect();
    if (!petit.value) {
      d.style.left = `${Math.max(8, Math.min(m.x, innerWidth - b.width - 8))}px`;
      d.style.top = `${m.y + b.height > innerHeight - 8 ? Math.max(8, m.haut - b.height - 6) : m.y}px`;
    }
    d.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const dehors = (e: Event) => void (!d.contains(e.target as Node) && fermerMenu());
    // Au prochain tour : le clic qui ouvre le menu ne doit pas le fermer.
    const t = setTimeout(() => (addEventListener('pointerdown', dehors, true), addEventListener('hashchange', fermerMenu)));
    return () => {
      clearTimeout(t);
      removeEventListener('pointerdown', dehors, true);
      removeEventListener('hashchange', fermerMenu);
    };
  }, [m]);
  if (!m) return null;
  return (
    <div class="pop" id="pop" role="menu" aria-label={m.groupes[0]?.titre || 'Actions'} ref={r} onKeyDown={(e) => {
      const l = [...r.current!.querySelectorAll<HTMLElement>('button')];
      const i = l.indexOf(document.activeElement as HTMLElement);
      const vers = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key];
      if (vers !== undefined) l[(vers + l.length) % l.length]?.focus();
      else if (e.key === 'Escape' || e.key === 'Tab') (fermerMenu(), m.retour?.focus());
      else return;
      e.preventDefault();
      e.stopPropagation();
    }}>
      {m.groupes.map((g) => (
        <div role="group" aria-label={g.titre} key={g.titre}>
          {g.titre && <p class="titre-pop" aria-hidden="true">{g.titre}</p>}
          {g.l.map((x) => <button type="button" role="menuitem" class="el" key={x.nom} onClick={() => (fermerMenu(), x.faire())}><Icone nom={x.icone} /><span>{x.nom}</span></button>)}
        </div>
      ))}
    </div>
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
  if (type.startsWith('audio')) return <audio controls src={url} aria-label={nomDe(chemin)} />;
  // Un SVG peut contenir un script : dans une balise <img>, il ne s’exécute pas et n’appelle rien. Son adresse est retirée
  // une fois l’image affichée, pour qu’on ne puisse pas l’ouvrir comme une page, à côté des clés gardées ici.
  const svg = type === TYPES['svg'];
  return <img src={url} alt={nomDe(chemin)} {...(svg && { onLoad: () => URL.revokeObjectURL(url), onError: () => URL.revokeObjectURL(url) })} />;
}

// ---------- Boîte de dialogue ----------
export function Dialogue({ titre, fermer, children }: { titre: string; fermer: () => void; children: ComponentChildren }) {
  const r = useRef<HTMLDialogElement>(null);
  useEffect(() => r.current?.showModal(), []);
  return (
    <dialog ref={r} class="tiroir" onClose={fermer} onClick={(e) => void (e.target === r.current && fermer())} aria-label={titre}>
      <div class="pile contenu-dialogue">
        <h2>{titre}</h2>
        {children}
      </div>
    </dialog>
  );
}

/** « vendredi 1er janvier ». */
export const jourEnClair = (d = new Date()): string => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/ 1 /, ' 1er ');
export const dateLisible = (j: string): string => {
  const d = new Date(`${j}T12:00:00`);
  const n = Math.round((d.getTime() - new Date(new Date().setHours(12, 0, 0, 0)).getTime()) / 864e5);
  if (n === 0) return 'aujourd’hui';
  if (n === 1) return 'demain';
  if (n === -1) return 'hier';
  return d.toLocaleDateString('fr-FR', { ...(Math.abs(n) < 7 && { weekday: 'long' }), day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).replace(/(^|\s)1 (?=\p{L})/u, '$11er ');
};
/** « 30 nov. », avec l'année si ce n'est pas la nôtre : pour une case étroite. */
export const dateCourte = (j: string): string => {
  const d = new Date(`${j}T12:00:00`);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).replace(/^1 /, '1er ');
};
/** « hier », « le 1er décembre » : pour une phrase. */
export const leJour = (j: string): string => {
  const d = dateLisible(j);
  return /^\S+$/.test(d) ? d : `le ${d}`;
};
export const heureLisible = (d: Date): string => `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
export { versTexte };
