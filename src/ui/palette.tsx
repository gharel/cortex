// Chercher une note ou lancer une action, au clavier comme au doigt ; aperçu d'une note au survol d'un lien.
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { dossierDe } from '../coeur/chemins.ts';
import { estDuJour, noteDuJour, nomNote, vuesVisibles } from '../coffre.ts';
import { boite, direErreur, lisible, notes, recentes, trouver, viser, type Morceau, type NoteLue } from '../etat.ts';
import { regler, reglages } from '../reglages.ts';
import { aller, Icone, lisibleChemin, ouvrirNote, petit, type NomIcone } from './commun.tsx';
import { reglerVue } from './vues.tsx';
import { creerEtOuvrir, proposerNouvelle } from './notes.tsx';
import { changerTheme } from './theme.tsx';

const ouverte = signal(false);
export const ouvrirPalette = (): void => void (ouverte.value = true);
export const basculerPalette = (): void => void (ouverte.value = !ouverte.value);
const MAX = 20;
const plat = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'").toLowerCase();
const Surligne = ({ l }: { l: Morceau[] }) => <>{l.map((x, i) => (x.oui ? <mark key={i}>{x.t}</mark> : x.t))}</>;
export const ouvrirJour = (): void => void noteDuJour().then(ouvrirNote, direErreur);

const actions = (): [string, NomIcone, () => void][] => [
  ['Nouvelle note', 'plus', () => proposerNouvelle()],
  ['Ouvrir la note du jour', 'book-open', ouvrirJour],
  ['Dicter une note', 'mic', () => aller('capture/voix')],
  ...vuesVisibles.value.map((v): [string, NomIcone, () => void] => [`Voir la vue ${v.nom}`, 'table', () => aller(`vue/${encodeURIComponent(v.id)}`)]),
  ...vuesVisibles.value.filter((v) => v.id === 'projets').map((v): [string, NomIcone, () => void] => ['Voir les projets en kanban', 'columns-3', () => {
    regler({ vues: { ...reglages.value.vues, [v.id]: { ...reglages.value.vues[v.id], affichage: 'kanban' } } });
    aller(`vue/${v.id}`);
  }]),
  ['Créer une vue', 'sliders-horizontal', () => reglerVue()],
  ['Ouvrir le graphe', 'waypoints', () => aller('graphe')],
  ['Changer de thème', 'contrast', changerTheme],
  ['Toutes les notes', 'list', () => aller('liste')],
  ['Vérifier le coffre', 'list-checks', () => aller('controle')],
  ['Ajouter une tâche', 'list-todo', () => aller('capture/tache')],
  ['Ouvrir la corbeille', 'trash-2', () => aller('corbeille')],
  ['Régler l’IA', 'key-round', () => aller('reglages/ia')],
];

interface Ligne {
  cle: string;
  icone: NomIcone;
  titre: Morceau[];
  sous?: Morceau[];
  faire: () => void;
}
function Fenetre() {
  const r = useRef<HTMLDialogElement>(null);
  const [q, poser] = useState('');
  const [i, choisir] = useState(0);
  const fermer = () => void (ouverte.value = false);
  useLayoutEffect(() => r.current?.showModal(), []);
  const { groupes, reste } = useMemo(() => {
    const t = q.trim();
    const mot = plat(t);
    const enNote = (n: NoteLue): Ligne => ({ cle: n.chemin, icone: 'file-text', titre: [{ t: nomNote(n), oui: false }], sous: [{ t: lisibleChemin(dossierDe(n.chemin)), oui: false }], faire: () => ouvrirNote(n.chemin) });
    const x = t ? trouver(t, MAX) : null;
    const l = x ? x.liste.map((y): Ligne => ({ ...enNote(y.n), ...(!estDuJour(y.n.chemin) && { titre: y.titre }), ...(y.extrait.length && { sous: y.extrait }) })) : (recentes.value.length ? recentes.value : [...notes.value.values()]).slice(0, 6).map(enNote);
    const a = actions().filter(([nom]) => plat(nom).includes(mot)).map(([nom, icone, faire]): Ligne => ({ cle: nom, icone, titre: [{ t: nom, oui: false }], faire }));
    const neuve: Ligne[] = t ? [{ cle: '+', icone: 'plus', titre: [{ t: `Créer « ${t} »`, oui: false }], faire: () => void creerEtOuvrir(t, boite.value) }] : [];
    return { groupes: [[t ? 'Notes' : 'Notes récentes', l], ['Actions', a], ['Nouvelle note', neuve]].filter(([, y]) => y!.length) as [string, Ligne[]][], reste: x ? x.total - x.liste.length : 0 };
  }, [q, notes.value, recentes.value]);
  const l = groupes.flatMap(([, x]) => x);
  const agir = (x: Ligne | undefined) => {
    if (!x) return;
    fermer();
    x.faire();
  };
  useEffect(() => r.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }), [i, q]);
  let n = -1;
  return (
    <dialog ref={r} class="palette" aria-label="Chercher ou agir" onClose={fermer} onClick={(e) => void (e.target === r.current && fermer())}>
      <div class="palette-tete"><Icone nom="search" />
        <input autofocus role="combobox" aria-expanded="true" aria-controls="resultats" aria-autocomplete="list" {...(l.length && { 'aria-activedescendant': `r-${i}` })} aria-label="Chercher ou agir" placeholder={petit.value ? 'Note ou action' : 'Chercher une note ou une action'} autocomplete="off" spellcheck={false} enterkeyhint="go" value={q} onInput={(e) => (poser(e.currentTarget.value), choisir(0))} onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.isComposing) agir(l[i]);
          else if (e.key === 'ArrowDown') choisir((i + 1) % l.length);
          else if (e.key === 'ArrowUp') choisir((i + l.length - 1) % l.length);
          else return;
          e.preventDefault();
        }} />
        <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={fermer}>Fermer</button></div>
      <div class="resultats" id="resultats" role="listbox" aria-label="Résultats" tabIndex={-1}>
        {groupes.map(([titre, x]) => (
          <div role="group" aria-label={titre} key={titre}>
            <p class="titre-pop" aria-hidden="true">{titre}</p>
            {x.map((y) => {
              const k = ++n;
              return (
                <div role="option" class="el" id={`r-${k}`} key={y.cle} aria-selected={k === i} onMouseMove={() => k !== i && choisir(k)} onClick={() => agir(y)}>
                  <Icone nom={y.icone} /><span class="res"><span>{<Surligne l={y.titre} />}</span>{y.sous && <span class="att"><Surligne l={y.sous} /></span>}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {reste > 0 && <p class="att pied-palette">{reste > 1 ? `${reste} autres notes : précise ta recherche.` : '1 autre note : précise ta recherche.'}</p>}
    </dialog>
  );
}
export const Palette = () => (ouverte.value ? <Fenetre /> : null);

/** Début de la note visée, après un court arrêt de la souris sur son lien. */
export function Apercu() {
  const [v, poser] = useState<{ n: NoteLue; r: DOMRect } | null>(null);
  useEffect(() => {
    let attente: ReturnType<typeof setTimeout>;
    let sur: Element | null = null;
    const cacher = () => {
      clearTimeout(attente);
      sur = null;
      poser(null);
    };
    const entrer = (e: PointerEvent) => {
      const l = e.pointerType === 'mouse' && !petit.value ? (e.target as Element).closest?.<HTMLElement>('[data-lien]') : null;
      if (l === sur) return;
      cacher();
      if (!l || l.matches('.carte-note, .ajout')) return;
      sur = l;
      attente = setTimeout(() => {
        const n = notes.value.get(l.dataset['lien']!) ?? notes.value.get(viser(l.dataset['lien']!) ?? '');
        if (n && l.isConnected && !document.querySelector('#pop, dialog[open]')) poser({ n, r: l.getBoundingClientRect() });
      }, 450);
    };
    addEventListener('pointerover', entrer);
    for (const t of ['pointerdown', 'keydown', 'hashchange', 'wheel']) addEventListener(t, cacher, { passive: true });
    return () => {
      clearTimeout(attente);
      removeEventListener('pointerover', entrer);
      for (const t of ['pointerdown', 'keydown', 'hashchange', 'wheel']) removeEventListener(t, cacher);
    };
  }, []);
  if (!v) return null;
  const t = lisible(v.n.corps.replace(/^#{1,6} .*$/gm, '')).trim();
  const bas = v.r.bottom + 190 < innerHeight;
  return (
    <div class="pop apercu" aria-hidden="true" style={{ left: `${Math.max(8, Math.min(v.r.left, innerWidth - 336))}px`, ...(bas ? { top: `${v.r.bottom + 6}px` } : { bottom: `${innerHeight - v.r.top + 6}px` }) }}>
      <strong>{nomNote(v.n)}</strong><span class="att">{lisibleChemin(dossierDe(v.n.chemin)) || 'Racine du coffre'}</span><span>{t.slice(0, 220) || 'Note vide'}{t.length > 220 && '…'}</span>
    </div>
  );
}
