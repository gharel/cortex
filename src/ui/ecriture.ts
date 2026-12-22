// Mise en forme pendant la frappe. Le Markdown du fichier reste tel quel : on masque ou on habille ses marques à l'écran.
// Le HTML d'une note n'est jamais interprété, et aucune image distante n'est chargée.
import { autocompletion, completionStatus, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { cursorLineDown, cursorLineUp, defaultKeymap, history, historyKeymap, indentLess, indentMore, insertNewline, isolateHistory, redo, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, HighlightStyle, indentUnit, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { EditorSelection, EditorState, Prec, StateEffect, StateField, Transaction, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, ViewPlugin, WidgetType, type Command, type DecorationSet } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { h, render } from 'preact';
import { blocA, decouper, deplacer, ecrireTableau, lireTableau, nu, transformer, type GenreBloc, type Tableau } from '../coeur/blocs.ts';
import { texteRegle } from '../coeur/taches.ts';
import { dateLisible, Media, type NomIcone } from './commun.tsx';
import { ICONES } from './icones-lucide.ts';

/** Ce que l'éditeur demande à la note qui l'accueille. */
export interface Hote {
  existe: (cible: string) => boolean;
  media: (cible: string) => string | undefined;
  noms: () => { nom: string; dossier: string }[];
  /** Ouvre la note visée, ou la crée. */
  ouvrir: (cible: string, aCote: boolean) => void;
  lien: (url: string) => void;
  etiquette: (nom: string) => void;
  /** Case d'une tâche, à la ligne `ligne` du corps (comptée à partir de 0). */
  cocher: (ligne: number, faite: boolean) => void;
  modifierTache: (ligne: number) => void;
  image: () => void;
  fichiers: (l: File[]) => void;
  continuer: () => void;
  repondre: (accepte: boolean) => void;
}

const dessin = (nom: NomIcone): SVGSVGElement => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', 'i');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONES[nom];
  return s;
};
const el = (nom: string, classe = '', texte = ''): HTMLElement => {
  const e = document.createElement(nom);
  if (classe) e.className = classe;
  if (texte) e.textContent = texte;
  return e;
};
const boutonIcone = (nom: string, icone: NomIcone, f: () => void): HTMLElement => {
  const b = el('button', 'ui-btn ui-btn--ghost ui-btn--sm', '') as HTMLButtonElement;
  b.type = 'button';
  b.append(dessin(icone), nom);
  // Le bouton ne prend pas le focus : la case en cours de saisie le garde.
  b.onmousedown = (e) => e.preventDefault();
  b.onclick = f;
  return b;
};

// ---------- Texte en ligne ----------
const CHAMP = /\[(due|rappel|repeat|completion):: *([^\]\n]+?) *\]/g;
const WIKI = /(!?)\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\\?\|([^\]\n]*))?\]\]/g;
const TAG = /(^|\s)#([\p{L}][\p{L}\p{N}_/-]*)/gu;
const texteChamp = (nom: string, v: string): string => {
  const j = /^\d{4}-\d\d-\d\d/.test(v) ? dateLisible(v.slice(0, 10)) : v;
  if (nom === 'repeat') return texteRegle(v);
  if (nom === 'completion') return `faite ${j}`;
  return nom === 'rappel' ? `rappel ${j}, ${v.slice(11).replace(':', ' h ')}` : j;
};
const lienVers = (x: Hote, cible: string, nom: string): HTMLElement => {
  const a = el('a', `w${x.existe(cible) ? '' : ' abs'}`, nom);
  a.setAttribute('role', 'link');
  a.dataset['lien'] = cible;
  return a;
};
/** Texte d'une case de tableau, mis en forme sans jamais passer par du HTML. */
function enLigne(x: Hote, t: string): Node[] {
  const r: Node[] = [];
  const motif = /(?:\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\])|\*\*(.+?)\*\*|\*(\S[^*]*)\*|`([^`]+)`|\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g;
  let i = 0;
  for (const m of t.matchAll(motif)) {
    r.push(document.createTextNode(t.slice(i, m.index)));
    if (m[1]) r.push(lienVers(x, m[1].trim(), m[2] || m[1].trim()));
    else if (m[7]) {
      const a = el('a', 'w', m[6]);
      a.setAttribute('role', 'link');
      a.dataset['url'] = m[7];
      r.push(a);
    } else r.push(el(m[3] ? 'strong' : m[4] ? 'em' : 'code', '', m[3] ?? m[4] ?? m[5]));
    i = m.index + m[0].length;
  }
  return [...r, document.createTextNode(t.slice(i))];
}

// ---------- Pièces affichées à la place des marques ----------
class Piece extends WidgetType {
  constructor(readonly cle: string, readonly faire: (v: EditorView) => HTMLElement, readonly fermer?: (d: HTMLElement) => void) {
    super();
  }
  override eq(o: Piece): boolean {
    return o.cle === this.cle;
  }
  override toDOM(v: EditorView): HTMLElement {
    return this.faire(v);
  }
  override destroy(d: HTMLElement): void {
    this.fermer?.(d);
  }
  override ignoreEvent(e: Event): boolean {
    return !e.type.startsWith('mouse') && e.type !== 'click';
  }
}
const puce = new Piece('puce', () => {
  const s = el('span', 'num');
  s.append(el('i'));
  return s;
});
const trait = new Piece('hr', () => el('span', 'trait'));
const info = new Piece('info', () => {
  const s = el('span', 'enc');
  s.append(dessin('info'));
  return s;
});
const caseA = (x: Hote, faite: boolean, titre: string) => new Piece(`case ${faite} ${titre}`, (v) => {
  const c = document.createElement('input');
  c.type = 'checkbox';
  c.checked = faite;
  c.setAttribute('aria-label', `Fait : ${titre}`);
  c.onmousedown = (e) => e.stopPropagation();
  c.onclick = (e) => {
    e.preventDefault();
    x.cocher(v.state.doc.lineAt(v.posAtDOM(c)).number - 1, !faite);
  };
  return c;
});
const media = (chemin: string) => new Piece(`media ${chemin}`, () => {
  const s = el('span', 'media');
  render(h(Media, { chemin }), s);
  return s;
}, (d) => render(null, d));

// ---------- Tableaux ----------
const ici = (v: EditorView, d: HTMLElement): { debut: number; t: Tableau } | null => {
  const l = v.state.doc.toString().split('\n');
  const n = v.state.doc.lineAt(v.posAtDOM(d)).number - 1;
  const b = decouper(l)[blocA(decouper(l), n)];
  const t = b && lireTableau(l.slice(b.debut, b.fin + 1));
  return b && t ? { debut: b.debut, t } : null;
};
class TableauW extends WidgetType {
  constructor(readonly t: Tableau, readonly source: string, readonly x: Hote) {
    super();
  }
  override eq(o: TableauW): boolean {
    return o.source === this.source;
  }
  override get estimatedHeight(): number {
    return this.t.cases.length * 38 + 40;
  }
  override ignoreEvent(): boolean {
    return true;
  }
  override toDOM(v: EditorView): HTMLElement {
    const d = el('div', 'tab');
    const zone = el('div', 'tab-zone');
    zone.tabIndex = -1;
    const table = el('table');
    zone.append(table);
    this.t.cases.forEach((r, y) => {
      const tr = el('tr');
      r.forEach((c, z) => tr.append(this.cellule(v, d, y, z, c)));
      table.append(tr);
    });
    const actif = (): [number, number] | null => {
      const a = d.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['c'] : undefined;
      return a ? (a.split(',').map(Number) as [number, number]) : null;
    };
    const barre = el('div', 'plus-tab');
    const changer = (f: (t: Tableau, y: number, z: number) => [number, number]) => () => {
      const p = ici(v, d);
      if (!p) return;
      const [y, z] = actif() ?? [p.t.cases.length - 1, p.t.alignements.length - 1];
      const lignes = p.t.cases.length + 1;
      const vers = f(p.t, y, z);
      const doc = v.state.doc;
      v.dispatch({ changes: { from: doc.line(p.debut + 1).from, to: doc.line(p.debut + lignes).to, insert: ecrireTableau(p.t).join('\n') }, userEvent: 'input' });
      // Le tableau redessiné reçoit son repère juste après.
      queueMicrotask(() => v.dom.querySelector<HTMLElement>(`[data-t="${p.debut}"] [data-c="${vers.join()}"]`)?.focus());
    };
    barre.append(
      boutonIcone('Ligne', 'plus', changer((t, y, z) => (t.cases.splice(y + 1, 0, t.alignements.map(() => '')), [y + 1, z]))),
      boutonIcone('Colonne', 'plus', changer((t, y, z) => (t.cases.forEach((r) => r.splice(z + 1, 0, '')), t.alignements.splice(z + 1, 0, '---'), [y, z + 1]))),
      boutonIcone('Ligne', 'minus', changer((t, y, z) => (t.cases.length > 1 && y > 0 && t.cases.splice(y, 1), [Math.max(0, Math.min(y, t.cases.length - 1)), z]))),
      boutonIcone('Colonne', 'minus', changer((t, y, z) => (t.alignements.length > 1 && (t.cases.forEach((r) => r.splice(z, 1)), t.alignements.splice(z, 1)), [y, Math.min(z, t.alignements.length - 1)]))),
    );
    ['Ajouter une ligne', 'Ajouter une colonne', 'Retirer la ligne', 'Retirer la colonne'].forEach((n, i) => barre.children[i]!.setAttribute('aria-label', n));
    d.append(zone, barre);
    this.situer(v, d);
    return d;
  }
  /** Repère du tableau dans la page, pour retrouver ses cases après une modification. */
  private situer(v: EditorView, d: HTMLElement): void {
    queueMicrotask(() => {
      if (d.isConnected) d.dataset['t'] = String(v.state.doc.lineAt(v.posAtDOM(d)).number - 1);
    });
  }
  private cellule(v: EditorView, d: HTMLElement, y: number, z: number, texte: string): HTMLElement {
    const c = el(y ? 'td' : 'th');
    c.contentEditable = 'plaintext-only';
    if (c.contentEditable !== 'plaintext-only') c.contentEditable = 'true';
    c.dataset['c'] = `${y},${z}`;
    c.setAttribute('role', 'textbox');
    c.setAttribute('aria-label', `Ligne ${y + 1}, colonne ${z + 1}`);
    c.dataset['v'] = texte;
    c.append(...enLigne(this.x, texte));
    c.onfocus = () => {
      c.textContent = c.dataset['v']!;
      getSelection()?.selectAllChildren(c);
      getSelection()?.collapseToEnd();
    };
    c.onblur = () => c.replaceChildren(...enLigne(this.x, c.dataset['v']!));
    c.oninput = () => {
      const p = ici(v, d);
      if (!p) return;
      const neuf = (c.textContent ?? '').replace(/\u00a0/g, ' ');
      c.dataset['v'] = neuf.trim();
      p.t.cases[y]![z] = neuf;
      // Seule la ligne touchée du tableau est réécrite.
      const l = v.state.doc.line(p.debut + 1 + (y ? y + 1 : 0));
      v.dispatch({ changes: { from: l.from, to: l.to, insert: ecrireTableau(p.t)[y ? y + 1 : 0]! }, userEvent: 'input.type' });
    };
    c.onkeydown = (e) => {
      const vers = (a: number, b: number) => d.querySelector<HTMLElement>(`[data-c="${a},${b}"]`);
      const [lignes, cols] = [d.querySelectorAll('tr').length, d.querySelector('tr')!.children.length];
      const m = e.ctrlKey || e.metaKey;
      if (m && /^[zy]$/i.test(e.key)) {
        e.preventDefault();
        (e.key.toLowerCase() === 'y' || e.shiftKey ? redo : undo)(v);
      } else if (m && e.key.toLowerCase() === 'a') {
        // Sans cela, le navigateur choisirait toute la note, et la frappe suivante l'effacerait.
        e.preventDefault();
        getSelection()?.selectAllChildren(c);
      } else if (m && /^[jkn]$/i.test(e.key)) {
        return; // raccourcis de l'application
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const k = y * cols + z + (e.shiftKey ? -1 : 1);
        if (k >= lignes * cols) (d.querySelector('.plus-tab button') as HTMLElement).click();
        else if (k >= 0) vers(Math.floor(k / cols), k % cols)?.focus();
        if (k >= lignes * cols) queueMicrotask(() => v.dom.querySelector<HTMLElement>(`[data-t="${d.dataset['t']}"] [data-c="${y + 1},0"]`)?.focus());
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (y + 1 < lignes) vers(y + 1, z)?.focus();
        else sortir(v, d, 1);
      } else if (e.key === 'Escape' || (e.key === 'ArrowDown' && y === lignes - 1) || (e.key === 'ArrowUp' && !y)) {
        e.preventDefault();
        sortir(v, d, e.key === 'ArrowUp' ? -1 : 1);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        vers(y + (e.key === 'ArrowDown' ? 1 : -1), z)?.focus();
      }
      e.stopPropagation();
    };
    return c;
  }
  override updateDOM(d: HTMLElement, v: EditorView): boolean {
    const l = [...d.querySelectorAll<HTMLElement>('[data-c]')];
    if (l.length !== this.t.cases.length * this.t.cases[0]!.length || d.querySelector('tr')!.children.length !== this.t.cases[0]!.length) return false;
    this.situer(v, d);
    for (const c of l) {
      const [y, z] = c.dataset['c']!.split(',').map(Number) as [number, number];
      const t = this.t.cases[y]![z]!;
      if (c.dataset['v'] === t) continue;
      c.dataset['v'] = t;
      if (document.activeElement !== c) c.replaceChildren(...enLigne(this.x, t));
      else if (c.textContent!.trim() !== t) {
        c.textContent = t;
        getSelection()?.selectAllChildren(c);
        getSelection()?.collapseToEnd();
      }
    }
    return true;
  }
}
/** Quitte un tableau vers le texte qui le suit ou le précède, en créant une ligne s'il n'y en a pas. */
function sortir(v: EditorView, d: HTMLElement, sens: 1 | -1): void {
  const p = ici(v, d);
  if (!p) return;
  const { doc } = v.state;
  const n = sens > 0 ? p.debut + p.t.cases.length + 2 : p.debut;
  if (n > doc.lines) v.dispatch({ changes: { from: doc.length, insert: '\n\n' }, selection: { anchor: doc.length + 2 } });
  else if (n < 1) v.dispatch({ changes: { from: 0, insert: '\n\n' }, selection: { anchor: 0 } });
  else {
    const vide = !doc.line(n).text.trim() && doc.lines >= n + sens && n + sens > 0;
    const l = doc.line(vide ? n + sens : n);
    v.dispatch({ selection: { anchor: sens > 0 ? l.from : l.to }, scrollIntoView: true });
  }
  v.focus();
}

// ---------- Proposition de l'assistant ----------
export interface Propose {
  /** Passage visé. */
  de: number;
  a: number;
  nom: string;
  avant: string;
  texte: string;
  etat: 'cours' | 'prete' | 'echec';
  ajout: boolean;
}
export const proposer = StateEffect.define<Propose | null>();
export const proposition = StateField.define<Propose | null>({
  create: () => null,
  update(p, tr) {
    for (const e of tr.effects) if (e.is(proposer)) return e.value;
    return p && tr.docChanged ? { ...p, de: tr.changes.mapPos(p.de, 1), a: Math.max(tr.changes.mapPos(p.de, 1), tr.changes.mapPos(p.a, -1)) } : p;
  },
});
const carte = (x: Hote, p: Propose) => new Piece(`ia ${JSON.stringify([p.nom, p.avant, p.texte, p.etat])}`, () => {
  const d = el('div', 'prop-ia');
  d.setAttribute('role', 'group');
  d.setAttribute('aria-label', 'Proposition de l’assistant');
  d.append(el('p', 'att', p.nom));
  if (p.avant && p.etat === 'prete') d.append(el('p')), d.lastElementChild!.append(el('del', '', p.avant));
  const t = el('p', p.etat === 'echec' ? 'retard' : '');
  if (p.etat === 'prete') t.append(el('ins', '', p.texte));
  else t.textContent = p.texte || 'L’assistant écrit…';
  t.setAttribute('aria-live', 'polite');
  d.append(t);
  const r = el('div', 'rang');
  if (p.etat === 'prete') r.append(boutonIcone('Accepter', 'check', () => x.repondre(true)));
  r.append(boutonIcone(p.etat === 'prete' ? 'Refuser' : p.etat === 'cours' ? 'Arrêter' : 'Fermer', 'x', () => x.repondre(false)));
  r.firstElementChild!.className = 'ui-btn ui-btn--secondary ui-btn--sm';
  if (r.children[1]) r.children[1].className = 'ui-btn ui-btn--outline ui-btn--sm';
  d.append(r);
  return d;
});

// ---------- Habillage ----------
export const rafraichir = StateEffect.define<null>();
const focalise = StateEffect.define<boolean>();
const cacher = Decoration.replace({});
const ligneDe = (classe: string, retrait = 0) => Decoration.line({ class: classe, ...(retrait && { attributes: { style: `--retrait:${retrait}` } }) });
const dejaCode = (l: [number, number][], i: number) => l.some(([a, b]) => i >= a && i < b);

interface Habit {
  deco: DecorationSet;
  /** Passages que le curseur saute d'un bloc. */
  atomes: DecorationSet;
  focus: boolean;
}
function habiller(s: EditorState, x: Hote, focus: boolean): Habit {
  const deco: Range<Decoration>[] = [];
  const atomes: Range<Decoration>[] = [];
  const mettre = (de: number, a: number, d: Decoration, atome = false) => {
    if (a > de || d.spec['widget']) deco.push(d.range(de, a));
    if (atome && a > de) atomes.push(cacher.range(de, a));
  };
  const { doc, selection } = s;
  const lignes = doc.toString().split('\n');
  const sel = selection.main;
  const [l1, l2] = [doc.lineAt(sel.from).number, doc.lineAt(sel.to).number];
  const tete = doc.lineAt(sel.head).number;
  // Une sélection de plusieurs lignes ne révèle que celle du curseur : la page ne bouge pas.
  const active = (n: number) => focus && (l1 === l2 ? n === l1 : n === tete);
  const arbre = ensureSyntaxTree(s, doc.length, 60) ?? syntaxTree(s);

  const code = new Set<number>();
  const blocs = decouper(lignes);
  let retraits: number[] = [];
  let suite = -1;
  for (const b of blocs) {
    const l = (k: number) => doc.line(k + 1);
    const de = l(b.debut).from;
    if (b.genre === 'table') {
      const src = lignes.slice(b.debut, b.fin + 1);
      const t = lireTableau(src);
      if (t) {
        mettre(de, l(b.fin).to, Decoration.replace({ widget: new TableauW(t, src.join('\n'), x), block: true }), true);
        for (let k = b.debut; k <= b.fin; k++) code.add(k + 1);
        continue;
      }
    }
    if (b.genre === 'code') {
      for (let k = b.debut; k <= b.fin; k++) {
        code.add(k + 1);
        const bord = k === b.debut || (k === b.fin && /^\s*[`~]{3,}\s*$/.test(lignes[k]!));
        deco.push(ligneDe(`l-code${k === b.debut ? ' debut' : ''}${k === b.fin ? ' fin' : ''}`).range(l(k).from));
        if (bord && !(focus && tete > b.debut && tete <= b.fin + 1)) mettre(l(k).from, l(k).to, cacher);
      }
      continue;
    }
    if (b.genre === 'hr') {
      code.add(b.debut + 1);
      if (!active(b.debut + 1)) mettre(de, l(b.debut).to, Decoration.replace({ widget: trait }));
      continue;
    }
    const cite = b.genre === 'quote' || b.genre === 'callout';
    if (b.debut > suite + 1) retraits = [];
    suite = b.fin;
    for (let k = b.debut; k <= b.fin; k++) {
      const { from, text } = l(k);
      if (cite) {
        const m = /^\s*>\s?(?:\[!(\w+)\][+-]?\s*)?/.exec(text)!;
        deco.push(ligneDe(`${b.genre === 'callout' ? 'l-encadre' : 'l-citation'}${k === b.debut ? ' debut' : ''}${k === b.fin ? ' fin' : ''}`).range(from));
        mettre(from, from + m[0].length, m[1] ? Decoration.replace({ widget: info }) : cacher, true);
        continue;
      }
      const titre = /^(#{1,6})(\s+|$)/.exec(text);
      if (titre && titre[2]) {
        deco.push(ligneDe(`l-h${Math.min(3, titre[1]!.length)}`).range(from));
        mettre(from, from + titre[0].length, cacher, true);
        continue;
      }
      const li = /^(\s*)(?:([-*+])|(\d+)[.)])(\s+)(?:\[([ xX])\](\s+|$))?/.exec(text);
      if (li) {
        const large = li[1]!.replace(/\t/g, '    ').length;
        retraits = [...retraits.filter((r) => r < large), large];
        const tache = li[5] !== undefined;
        const fait = tache && li[5] !== ' ';
        const texte = text.slice(li[0].length);
        deco.push(ligneDe(`l-liste${tache ? ' l-tache' : ''}${fait ? ' fait' : ''}`, retraits.length).range(from));
        mettre(from, from + li[1]!.length, cacher, true);
        const debut = from + li[1]!.length;
        if (tache) mettre(debut, from + li[0].length, Decoration.replace({ widget: caseA(x, fait, nu(texte).replace(CHAMP, '').replace(/[[\]*]/g, '').trim() || 'tâche') }), true);
        else if (li[3]) mettre(debut, from + li[0].length, Decoration.mark({ class: 'num' }));
        else mettre(debut, from + li[0].length, Decoration.replace({ widget: puce }), true);
      } else if (b.genre !== 'p' && k > b.debut) {
        // Suite d'un élément de liste : alignée sur son texte.
        const m = /^\s*/.exec(text)![0].length;
        deco.push(ligneDe('l-liste suite', retraits.length).range(from));
        mettre(from, from + m, cacher, true);
      }
    }
  }

  // Marques en ligne lues dans l'arbre du Markdown.
  const enCode: [number, number][] = [];
  arbre.iterate({
    enter: (n) => {
      const ligne = doc.lineAt(n.from).number;
      if (n.name === 'InlineCode') {
        enCode.push([n.from, n.to]);
        mettre(n.from, n.to, Decoration.mark({ class: 'c-code' }));
      }
      if (code.has(ligne)) return;
      if (n.name === 'Strikethrough') mettre(n.from, n.to, Decoration.mark({ class: 'c-barre' }));
      if (/^(EmphasisMark|CodeMark|StrikethroughMark)$/.test(n.name) && !active(ligne)) mettre(n.from, n.to, cacher);
      if (n.name === 'Link' || n.name === 'Image') {
        const t = s.sliceDoc(n.from, n.to);
        const m = /^(!?)\[([^\]]*)\]\((<[^>]*>|[^)\s]*)(?:\s[^)]*)?\)$/.exec(t);
        if (!m || t.includes('\n')) return;
        const url = m[3]!.replace(/^<|>$/g, '');
        const local = m[1] && !/^[a-z]+:/i.test(url) ? x.media(decoder(url).replace(/^\.?\//, '')) : undefined;
        if (active(ligne)) return;
        if (local) mettre(n.from, n.to, Decoration.replace({ widget: media(local) }));
        else if (m[2] || m[1]) {
          const debut = n.from + m[1]!.length + 1;
          mettre(n.from, debut, cacher);
          if (m[2]) mettre(debut, debut + m[2].length, Decoration.mark({ class: 'w', attributes: { role: 'link', 'data-url': url } }));
          mettre(debut + m[2]!.length, n.to, m[2] ? cacher : Decoration.replace({ widget: new Piece(`img ${url}`, () => {
            const a = el('a', 'w', 'Image distante');
            a.dataset['url'] = url;
            return a;
          }) }));
        }
        return false;
      }
      if (n.name === 'URL' || n.name === 'Autolink') {
        const t = s.sliceDoc(n.from, n.to);
        const url = t.replace(/^<|>$/g, '');
        if (/^(https?:|mailto:)/i.test(url)) {
          if (t.startsWith('<') && !active(ligne)) mettre(n.from, n.from + 1, cacher), mettre(n.to - 1, n.to, cacher);
          mettre(n.from + (t.startsWith('<') ? 1 : 0), n.to - (t.startsWith('<') ? 1 : 0), Decoration.mark({ class: 'w', attributes: { role: 'link', 'data-url': url } }));
        }
        return false;
      }
    },
  });

  // Liens entre notes, champs de tâche et étiquettes.
  for (let k = 1; k <= doc.lines; k++) {
    if (code.has(k)) continue;
    const { from, to, text } = doc.line(k);
    if (!text.trim()) {
      const separe = !active(k) && k > 1 && k < doc.lines && lignes[k - 2]!.trim() && lignes[k]!.trim();
      if (separe) deco.push(ligneDe('l-vide').range(from));
      continue;
    }
    const vu = active(k);
    for (const m of text.matchAll(WIKI)) {
      const [a, b] = [from + m.index, from + m.index + m[0].length];
      if (dejaCode(enCode, a)) continue;
      const cible = m[2]!.trim();
      const f = m[1] && !x.existe(cible) ? x.media(cible) : undefined;
      if (f) {
        const seule = m[0].length === text.trim().length;
        if (vu) deco.push(Decoration.widget({ widget: media(f), side: 1 }).range(seule ? to : b));
        else mettre(a, b, Decoration.replace({ widget: media(f) }));
        continue;
      }
      const debut = a + m[1]!.length + 2;
      const nom = m[4] ? b - 2 - m[4].length : debut;
      const fin = m[4] ? b - 2 : debut + m[2]!.length;
      const lien = Decoration.mark({ class: `w${x.existe(cible) ? '' : ' abs'}`, attributes: { role: 'link', 'data-lien': cible, ...(vu && { 'data-brut': '' }) } });
      if (vu) mettre(a, b, lien);
      else {
        mettre(a, nom, cacher);
        mettre(nom, fin, lien);
        mettre(fin, b, cacher);
      }
    }
    if (!vu)
      for (const m of text.matchAll(CHAMP)) {
        const [a, b] = [from + m.index, from + m.index + m[0].length];
        if (dejaCode(enCode, a)) continue;
        const retard = m[1] === 'due' && !/^\s*[-*+] \[[xX]\]/.test(text) && /^\d{4}-\d\d-\d\d$/.test(m[2]!) && dateLisible(m[2]!) !== 'aujourd’hui' && new Date(`${m[2]}T23:59:59`) < new Date();
        const t = texteChamp(m[1]!, m[2]!);
        mettre(a, b, Decoration.replace({ widget: new Piece(`champ ${retard} ${t}`, (v) => {
          const c = el('span', `ch${retard ? ' retard' : ''}`, t);
          c.onclick = () => x.modifierTache(v.state.doc.lineAt(v.posAtDOM(c)).number - 1);
          return c;
        }) }));
      }
    for (const m of text.matchAll(TAG)) {
      const a = from + m.index + m[1]!.length;
      if (!dejaCode(enCode, a)) mettre(a, a + m[2]!.length + 1, Decoration.mark({ class: 'tg', attributes: { role: 'link', 'data-tag': m[2]! } }));
    }
  }
  const p = s.field(proposition, false);
  if (p) deco.push(Decoration.widget({ widget: carte(x, p), side: 2, block: true }).range(doc.lineAt(p.a).to));
  return { deco: Decoration.set(deco, true), atomes: Decoration.set(atomes, true), focus };
}
const decoder = (t: string): string => {
  try {
    return decodeURIComponent(t);
  } catch {
    return t;
  }
};
const habit = (x: Hote) =>
  StateField.define<Habit>({
    create: (s) => habiller(s, x, false),
    update(v, tr) {
      let { focus } = v;
      let refaire = tr.docChanged || Boolean(tr.selection);
      for (const e of tr.effects) {
        if (e.is(focalise)) focus = e.value;
        refaire ||= e.is(focalise) || e.is(rafraichir) || e.is(proposer);
      }
      return refaire ? habiller(tr.state, x, focus) : v;
    },
    provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((v) => v.state.field(f, false)?.atomes ?? Decoration.none)],
  });

// ---------- Commandes ----------
const MARQUE = /^(\s*)(?:([-*+])|(\d+)([.)]))(\s+)(\[[ xX]\](?:\s+|$))?/;
const dansBloc = (s: EditorState, genre: GenreBloc): boolean => {
  const b = decouper(s.doc.toString().split('\n'));
  return b[blocA(b, s.doc.lineAt(s.selection.main.head).number - 1)]?.genre === genre;
};
const entree: Command = (v) => {
  const { state: s } = v;
  if (s.readOnly || dansBloc(s, 'code')) return insertNewline(v);
  if (!s.selection.main.empty) v.dispatch(v.state.replaceSelection(''));
  const { doc, selection } = v.state;
  const pos = selection.main.head;
  const l = doc.lineAt(pos);
  const mettre = (insert: string, de = pos, a = pos) => (v.dispatch({ changes: { from: de, to: a, insert }, selection: { anchor: de + insert.length }, scrollIntoView: true, userEvent: 'input' }), true);
  const li = MARQUE.exec(l.text);
  const cite = /^\s*>\s?(?:\[!\w+\][+-]?\s*)?/.exec(l.text);
  const precedente = l.number > 1 ? doc.line(l.number - 1).text : '';
  if (li && pos >= l.from + li[1]!.length) {
    if (!l.text.slice(li[0].length).trim()) {
      // Élément vide : on remonte d'un niveau, puis on sort de la liste.
      if (li[1]) return indentLess(v);
      return mettre(precedente.trim() ? '\n' : '', l.from, l.to);
    }
    const n = li[3] ? `${Number(li[3]) + 1}${li[4]}` : li[2]!;
    const fait = mettre(`\n${li[1]}${n}${li[5]}${li[6] ? '[ ] ' : ''}`, pos, pos + /^\s*/.exec(doc.sliceString(pos, l.to))![0].length);
    if (li[3]) renumeroter(v);
    return fait;
  }
  if (cite) return l.text.slice(cite[0].length).trim() ? mettre('\n> ') : mettre(precedente.trim() ? '\n' : '', l.from, l.to);
  return mettre(l.text.trim() && pos > l.from ? '\n\n' : '\n');
};
/** Remet dans l'ordre les numéros de la liste où est le curseur. */
function renumeroter(v: EditorView): void {
  const { doc, selection } = v.state;
  let n = doc.lineAt(selection.main.head).number;
  const m = MARQUE.exec(doc.line(n).text);
  if (!m?.[3]) return;
  let k = Number(m[3]);
  const changes = [];
  while (++n <= doc.lines) {
    const l = doc.line(n);
    const x = MARQUE.exec(l.text);
    if (!l.text.trim() || (x && x[1]!.length < m[1]!.length) || (!x && !/^\s/.test(l.text))) break;
    if (!x || x[1] !== m[1] || !x[3]) continue;
    changes.push({ from: l.from + x[1]!.length, to: l.from + x[1]!.length + x[3].length, insert: String(++k) });
  }
  if (changes.length) v.dispatch({ changes });
}
const effacer: Command = (v) => {
  const { state: s } = v;
  const r = s.selection.main;
  if (!r.empty || s.readOnly) return false;
  const l = s.doc.lineAt(r.head);
  const m = /^(\s*)(?:#{1,6}\s+|>\s?(?:\[!\w+\][+-]?\s*)?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\](?:\s+|$))?)/.exec(l.text);
  if (m && r.head > l.from && r.head <= l.from + m[0].length) {
    if (m[1] && MARQUE.test(l.text)) return indentLess(v);
    // Le bloc redevient un paragraphe, séparé de la liste qui le précède.
    const colle = l.number > 1 && /^\s*(?:[-*+]|\d+[.)]|>)\s/.test(s.doc.line(l.number - 1).text);
    v.dispatch({ changes: { from: l.from, to: l.from + m[0].length, insert: colle ? '\n' : '' }, selection: { anchor: l.from + (colle ? 1 : 0) }, userEvent: 'delete.backward' });
    return true;
  }
  if (r.head === l.from && l.number > 2 && !s.doc.line(l.number - 1).text.trim() && s.doc.line(l.number - 2).text.trim()) {
    const cible = s.doc.line(l.number - 2);
    if (/^\s*(\||!\[\[|```|~~~|---)/.test(cible.text)) return false;
    v.dispatch({ changes: { from: cible.to, to: l.from }, selection: { anchor: cible.to }, userEvent: 'delete.backward' });
    return true;
  }
  return false;
};
/** Les lignes vides entre deux blocs ne sont qu'un espacement : le curseur les saute. */
const sauter = (bouge: Command, sens: 1 | -1): Command => (v) => {
  if (completionStatus(v.state) || !bouge(v)) return false;
  const { doc, selection } = v.state;
  const n = doc.lineAt(selection.main.head).number;
  const t = (k: number) => (k > 0 && k <= doc.lines ? doc.line(k).text.trim() : '');
  if (selection.main.empty && !t(n) && t(n - 1) && t(n + 1)) {
    const l = doc.line(n + sens);
    if (!/^\s*\|/.test(l.text)) bouge(v);
  }
  return true;
};

/** Remplace le corps en ne touchant que le passage qui diffère. */
export function remplacer(v: EditorView, t: string, o: { curseur?: number; muet?: boolean } = {}): void {
  const a = v.state.doc.toString();
  let d = 0;
  while (d < a.length && d < t.length && a[d] === t[d]) d++;
  let f = 0;
  while (f < a.length - d && f < t.length - d && a[a.length - 1 - f] === t[t.length - 1 - f]) f++;
  if (a === t && o.curseur === undefined) return;
  v.dispatch({
    changes: { from: d, to: a.length - f, insert: v.state.toText(t.slice(d, t.length - f)) },
    ...(o.curseur !== undefined && { selection: { anchor: Math.min(o.curseur, t.length) }, scrollIntoView: true }),
    ...(o.muet ? { annotations: Transaction.addToHistory.of(false) } : { userEvent: 'input', annotations: isolateHistory.of('full') }),
  });
}
const lignesDe = (v: EditorView) => v.state.doc.toString().split('\n');
/** Bloc où se trouve le curseur, ou -1. */
export const blocCourant = (v: EditorView): number => blocA(decouper(lignesDe(v)), v.state.doc.lineAt(v.state.selection.main.head).number - 1);
export function placerBloc(v: EditorView, de: number, vers: number): boolean {
  const l = lignesDe(v);
  const b = decouper(l)[de];
  if (!b || vers === de) return false;
  const r = deplacer(l, de, vers);
  if (r.lignes === l) return false;
  const tete = v.state.selection.main.head;
  const debut = v.state.doc.line(b.debut + 1).from;
  const dedans = tete >= debut && tete <= v.state.doc.line(b.fin + 1).to ? tete - debut : 0;
  const neuf = r.lignes.join('\n');
  remplacer(v, neuf, { curseur: r.lignes.slice(0, r.ligne).reduce((n, x) => n + x.length + 1, 0) + dedans });
  return true;
}
export const bouger = (sens: 1 | -1) => (v: EditorView): boolean => {
  const i = blocCourant(v);
  if (i < 0) return false;
  placerBloc(v, i, i + sens);
  return true;
};
export function changerBloc(v: EditorView, i: number, genre: GenreBloc): void {
  const l = lignesDe(v);
  const b = decouper(l)[i];
  if (!b) return;
  const t = transformer(l, b, genre);
  const { doc } = v.state;
  const insert = t.join('\n');
  const de = doc.line(b.debut + 1).from;
  v.dispatch({ changes: { from: de, to: doc.line(b.fin + 1).to, insert }, selection: { anchor: de + insert.length }, userEvent: 'input' });
  v.focus();
}
export function retirerBloc(v: EditorView, i: number): void {
  const l = lignesDe(v);
  const b = decouper(l)[i];
  if (!b) return;
  l.splice(b.debut, b.fin - b.debut + 1);
  if (!l[b.debut]?.trim() && !l[b.debut - 1]?.trim() && l.length > 1) l.splice(b.debut, 1);
  remplacer(v, l.join('\n'));
}
/** Bouton Titre, Liste, Tâche : pose cette nature de bloc, ou revient au texte simple. */
export const basculer = (genre: GenreBloc) => (v: EditorView): void => {
  const i = blocCourant(v);
  if (i < 0) return inserer(v, genre);
  changerBloc(v, i, decouper(lignesDe(v))[i]!.genre === genre ? 'p' : genre);
};
export const entourer = (m: string) => (v: EditorView): boolean => {
  v.dispatch(v.state.changeByRange((r) => {
    const { doc } = v.state;
    const n = m.length;
    if (doc.sliceString(r.from - n, r.from) === m && doc.sliceString(r.to, r.to + n) === m)
      return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) };
    return { changes: [{ from: r.from, insert: m }, { from: r.to, insert: m }], range: EditorSelection.range(r.from + n, r.to + n) };
  }), { scrollIntoView: true, userEvent: 'input' });
  return true;
};
export const lier = (v: EditorView): boolean => {
  const { from, to } = v.state.selection.main;
  const t = v.state.sliceDoc(from, to);
  const libre = !t && from > 0 && !/\s/.test(v.state.sliceDoc(from - 1, from)) ? ' ' : '';
  v.dispatch({ changes: { from, to, insert: t ? `[[${t}]]` : `${libre}[[` }, selection: { anchor: from + libre.length + 2 + t.length + (t ? 2 : 0) }, scrollIntoView: true, userEvent: 'input' });
  if (!t) startCompletion(v);
  return true;
};

// ---------- Menu « / » et liens ----------
export const BLOCS: [string, GenreBloc | 'lien', NomIcone][] = [
  ['Texte', 'p', 'type'], ['Titre', 'h2', 'heading-2'], ['Sous-titre', 'h3', 'heading'], ['Tâche', 'todo', 'list-todo'], ['Liste', 'li', 'list'], ['Liste numérotée', 'ol', 'list-ordered'],
  ['Tableau', 'table', 'table'], ['Encadré', 'callout', 'info'], ['Citation', 'quote', 'quote'], ['Image', 'img', 'image'], ['Lien vers une note', 'lien', 'link'], ['Code', 'code', 'code'], ['Séparateur', 'hr', 'minus'],
];
const NEUFS: Partial<Record<GenreBloc, [string, number]>> = {
  p: ['', 0], h2: ['## ', 3], h3: ['### ', 4], todo: ['- [ ] ', 6], li: ['- ', 2], ol: ['1. ', 3], quote: ['> ', 2], callout: ['> [!info] ', 10], code: ['```\n\n```', 4], hr: ['---\n\n', 5],
  table: ['| Colonne 1 | Colonne 2 |\n| --- | --- |\n|  |  |\n', 0],
};
/** Insère un bloc à la place de la ligne vide où est le curseur, sinon juste après le bloc courant. */
export function inserer(v: EditorView, genre: GenreBloc | 'lien', hote?: Hote): void {
  const { doc, selection } = v.state;
  const l = doc.lineAt(selection.main.head);
  if (genre === 'lien') return void lier(v);
  if (genre === 'img') return hote?.image();
  const [texte, pos] = NEUFS[genre] ?? ['', 0];
  const vide = !nu(l.text).trim();
  const b = decouper(lignesDe(v));
  const i = blocA(b, l.number - 1);
  const de = vide ? l.from : doc.line((b[i]?.fin ?? l.number - 1) + 1).to;
  const suivante = l.number < doc.lines && vide ? doc.line(l.number + 1).text : '';
  const avant = vide ? (l.number > 1 && doc.line(l.number - 1).text.trim() && genre !== 'li' && genre !== 'todo' && genre !== 'ol' ? '\n' : '') : '\n\n';
  const insert = avant + texte + (genre === 'table' && suivante.trim() ? '\n' : '');
  v.dispatch({ changes: { from: de, to: vide ? l.to : de, insert }, selection: { anchor: de + avant.length + pos }, scrollIntoView: true, userEvent: 'input' });
  if (genre !== 'table') return v.focus();
  const n = v.state.doc.lineAt(de + avant.length).number - 1;
  requestAnimationFrame(() => {
    const c = v.dom.querySelector<HTMLElement>(`[data-t="${n}"] [data-c="0,0"]`);
    c?.focus();
    if (c) getSelection()?.selectAllChildren(c);
  });
}
const sans = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
type Choix = Completion & { icone: NomIcone };
const completer = (x: Hote) => (c: CompletionContext): CompletionResult | null => {
  if (dansBloc(c.state, 'code')) return null;
  const lien = c.matchBefore(/\[\[[^\]\n]*/);
  if (lien) {
    const q = sans(lien.text.slice(2));
    const l = x.noms().filter((n) => sans(n.nom).includes(q)).sort((a, b) => Number(sans(b.nom).startsWith(q)) - Number(sans(a.nom).startsWith(q)) || a.nom.length - b.nom.length).slice(0, 30);
    const poser = (nom: string) => (v: EditorView, _: Completion, from: number, to: number) => {
      const fin = v.state.sliceDoc(to, to + 2) === ']]' ? to + 2 : to;
      v.dispatch({ changes: { from, to: fin, insert: `${nom}]]` }, selection: { anchor: from + nom.length + 2 }, userEvent: 'input.complete' });
    };
    const voulu = lien.text.slice(2).trim();
    const options: Choix[] = l.map(({ nom, dossier }) => ({ label: nom, detail: dossier, icone: 'file-text', apply: poser(nom) }));
    if (voulu && !l.some((n) => sans(n.nom) === q)) options.push({ label: `Lier « ${voulu} », à créer`, icone: 'plus', apply: poser(voulu) });
    return options.length ? { from: lien.from + 2, options, filter: false } : null;
  }
  const m = c.matchBefore(/(?:^|\s)\/[\p{L}’' ]{0,20}$/u);
  if (!m) return null;
  const de = m.from + m.text.indexOf('/');
  const q = sans(m.text.slice(m.text.indexOf('/') + 1));
  const retirer = (v: EditorView, _: Completion, from: number, to: number) => v.dispatch({ changes: { from, to }, userEvent: 'input.complete' });
  const options: Choix[] = BLOCS.filter(([t]) => sans(t).includes(q)).map(([label, genre, icone], i) => ({
    label, icone, boost: -i, section: { name: 'Insérer', rank: 0 },
    apply: (v, o, a, b) => {
      retirer(v, o, a, b);
      inserer(v, genre, x);
    },
  }));
  if (sans('Continuer avec l’IA').includes(q.replace(/'/g, '’')))
    options.push({ label: 'Continuer avec l’IA', icone: 'sparkles', section: { name: 'Assistant', rank: 1 }, apply: (v, o, a, b) => {
      retirer(v, o, a, b);
      x.continuer();
    } });
  return options.length ? { from: de, options, filter: false } : null;
};

const style = HighlightStyle.define([
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: [tags.processingInstruction, tags.meta, tags.url], color: 'var(--muted-foreground)' },
]);

const PHRASES = {
  Find: 'Chercher dans la note', Replace: 'Remplacer par', next: 'Suivant', previous: 'Précédent', all: 'Tout', 'match case': 'Casse', regexp: 'Expression', 'by word': 'Mot entier', replace: 'Remplacer', 'replace all': 'Tout remplacer', close: 'Fermer',
  'current match': 'résultat courant', 'on line': 'à la ligne', 'replaced match on line $': 'remplacé à la ligne $', 'replaced $ matches': '$ remplacements', Completions: 'Propositions',
};
/** Pose un bloc de texte à la place de la ligne vide où est le curseur, sinon après le bloc courant. */
export function poserTexte(v: EditorView, texte: string): void {
  const { doc, selection } = v.state;
  const l = doc.lineAt(selection.main.head);
  const b = decouper(lignesDe(v));
  const vide = !l.text.trim();
  const colle = vide && l.number > 1 && doc.line(l.number - 1).text.trim();
  const de = vide ? l.from : doc.line((b[blocA(b, l.number - 1)]?.fin ?? l.number - 1) + 1).to;
  const suite = (vide ? l.number : doc.lineAt(de).number) < doc.lines ? doc.line((vide ? l.number : doc.lineAt(de).number) + 1).text.trim() : '';
  const insert = `${vide ? (colle ? '\n' : '') : '\n\n'}${texte}${suite ? '\n' : '\n\n'}`;
  v.dispatch({ changes: { from: de, to: vide ? l.to : de, insert }, selection: { anchor: de + insert.length }, scrollIntoView: true, userEvent: 'input' });
}
export function ecriture(x: Hote): Extension {
  const actionner = (e: MouseEvent, v: EditorView): boolean => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('[data-lien], [data-url], [data-tag]');
    if (!c || e.button || c.closest('[data-c]:focus')) return false;
    // Sur la ligne en cours d'écriture, un clic simple place le curseur ; Ctrl + clic ouvre.
    if ('brut' in c.dataset && !e.ctrlKey && !e.metaKey) return false;
    e.preventDefault();
    const { lien, url, tag } = c.dataset;
    if (e.type !== 'click') return true;
    if (lien !== undefined) x.ouvrir(lien, e.ctrlKey || e.metaKey);
    else if (url !== undefined) x.lien(url);
    else if (tag !== undefined) x.etiquette(tag);
    void v;
    return true;
  };
  const ouvrirIci: Command = (v) => {
    const { head } = v.state.selection.main;
    const l = v.state.doc.lineAt(head);
    const m = [...l.text.matchAll(WIKI)].find((y) => head >= l.from + y.index && head <= l.from + y.index + y[0].length);
    if (!m) return false;
    x.ouvrir(m[2]!.trim(), false);
    return true;
  };
  return [
    history(), search({ top: true }), EditorState.phrases.of(PHRASES), markdown({ base: markdownLanguage, addKeymap: false }), syntaxHighlighting(style), indentUnit.of('  '), EditorView.lineWrapping,
    proposition, habit(x), EditorView.focusChangeEffect.of((_, focus) => focalise.of(focus)),
    autocompletion({
      override: [completer(x)], icons: false, tooltipClass: () => 'pop-saisie', optionClass: () => 'el', maxRenderedOptions: 40,
      addToOptions: [{ render: (c) => dessin((c as Choix).icone), position: 20 }],
    }),
    placeholder('Écris, ou tape / pour insérer'),
    Prec.high(keymap.of([
      { key: 'Enter', run: entree, shift: insertNewline },
      { key: 'Backspace', run: effacer },
      { key: 'ArrowDown', run: sauter(cursorLineDown, 1) },
      { key: 'ArrowUp', run: sauter(cursorLineUp, -1) },
      { key: 'Mod-b', run: entourer('**') },
      { key: 'Mod-i', run: entourer('*') },
      { key: 'Mod-Enter', run: ouvrirIci },
      { key: 'Alt-ArrowUp', run: bouger(-1) },
      { key: 'Alt-ArrowDown', run: bouger(1) },
      { key: 'Tab', run: (v) => MARQUE.test(v.state.doc.lineAt(v.state.selection.main.head).text) && indentMore(v), shift: indentLess },
    ])),
    keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
    EditorView.inputHandler.of((v, from, to, t) => {
      // « [] » en début de ligne ouvre une tâche, comme « - [ ] ».
      const l = v.state.doc.lineAt(from);
      if (t !== ' ' || !/^\[ ?\]$/.test(v.state.sliceDoc(l.from, from)) || from !== to) return false;
      v.dispatch({ changes: { from: l.from, to: from, insert: '- [ ] ' }, selection: { anchor: l.from + 6 }, userEvent: 'input' });
      return true;
    }),
    EditorView.domEventHandlers({
      mousedown: actionner,
      click: actionner,
      paste(e) {
        const l = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
        if (!l.length || e.clipboardData?.getData('text/plain')) return false;
        e.preventDefault();
        x.fichiers(l);
        return true;
      },
      drop(e, v) {
        const l = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
        if (!l.length) return false;
        e.preventDefault();
        const p = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (p !== null) v.dispatch({ selection: { anchor: p } });
        x.fichiers(l);
        return true;
      },
    }),
    EditorView.contentAttributes.of({ 'aria-label': 'Texte de la note', spellcheck: 'true', autocapitalize: 'sentences' }),
    // La date d'aujourd'hui change à minuit : les échéances affichées suivent.
    ViewPlugin.define((v) => {
      const m = setInterval(() => v.dispatch({ effects: rafraichir.of(null) }), 600_000);
      return { destroy: () => clearInterval(m) };
    }),
  ];
}
