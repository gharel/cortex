// Découpe un corps de note en blocs, pour les déplacer et les transformer sans réécrire le reste.
export type GenreBloc = 'p' | 'h1' | 'h2' | 'h3' | 'todo' | 'li' | 'ol' | 'quote' | 'callout' | 'table' | 'code' | 'img' | 'hr';
export interface Bloc {
  /** Première et dernière lignes, comprises. */
  debut: number;
  fin: number;
  genre: GenreBloc;
}
const LISTE = /^(\s*)(?:[-*+]|\d+[.)])(\s+|$)/;
const TITRE = /^(#{1,6})(\s|$)/;
const TRAIT = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const vide = (l: string | undefined) => !l?.trim();
const liste = (g: GenreBloc) => g === 'li' || g === 'ol' || g === 'todo';

export function decouper(l: string[]): Bloc[] {
  const r: Bloc[] = [];
  for (let i = 0; i < l.length; ) {
    const x = l[i]!;
    if (vide(x)) {
      i++;
      continue;
    }
    let fin = i;
    let genre: GenreBloc = 'p';
    const c = /^\s*(`{3,}|~{3,})/.exec(x);
    const t = TITRE.exec(x);
    const li = LISTE.exec(x);
    const jusqua = (f: (y: string) => boolean) => {
      while (fin + 1 < l.length && !vide(l[fin + 1]) && f(l[fin + 1]!)) fin++;
    };
    if (c) {
      genre = 'code';
      while (fin + 1 < l.length && !(l[++fin]!.trim().startsWith(c[1]!) && /^[`~]+$/.test(l[fin]!.trim())));
    } else if (t) genre = t[1]!.length === 1 ? 'h1' : t[1]!.length === 2 ? 'h2' : 'h3';
    else if (TRAIT.test(x)) genre = 'hr';
    else if (/^\s*\|/.test(x)) {
      genre = 'table';
      jusqua((y) => /^\s*\|/.test(y));
    } else if (/^\s*>/.test(x)) {
      genre = /^\s*>\s*\[!\w+\]/.test(x) ? 'callout' : 'quote';
      jusqua((y) => /^\s*>/.test(y));
    } else if (li) {
      genre = /^\s*[-*+] \[[ xX]\]/.test(x) ? 'todo' : /^\s*\d/.test(x) ? 'ol' : 'li';
      // Les lignes en retrait (sous-listes, suite du texte) suivent leur élément.
      const retrait = li[1]!.length;
      jusqua((y) => /^\s*/.exec(y)![0].length > retrait);
    } else {
      if (/^!\[\[[^\]]+\]\]\s*$/.test(x)) genre = 'img';
      else jusqua((y) => !LISTE.test(y) && !TITRE.test(y) && !/^\s*(>|\||`{3}|~{3})/.test(y) && !TRAIT.test(y) && !/^!\[\[[^\]]+\]\]\s*$/.test(y));
    }
    r.push({ debut: i, fin, genre });
    i = fin + 1;
  }
  return r;
}
export const blocA = (b: Bloc[], ligne: number): number => b.findIndex((x) => ligne >= x.debut && ligne <= x.fin);

/** Déplace le bloc `de` pour qu'il occupe la place `vers` dans l'ordre obtenu. Les espacements d'origine sont gardés. */
export function deplacer(l: string[], de: number, vers: number): { lignes: string[]; ligne: number } {
  const b = decouper(l);
  const bloc = b[de];
  if (!bloc || de === vers || vers < 0 || vers >= b.length) return { lignes: l, ligne: bloc?.debut ?? 0 };
  const ordre = b.filter((_, i) => i !== de);
  ordre.splice(vers, 0, bloc);
  const r = l.slice(0, b[0]!.debut);
  let ligne = 0;
  ordre.forEach((x, i) => {
    const av = ordre[i - 1];
    if (av) {
      const j = b.indexOf(av);
      // Voisins d'origine : même espacement. Nouveaux voisins : une liste reste serrée, le reste prend une ligne vide.
      const vides = b[j + 1] === x ? x.debut - av.fin - 1 : liste(av.genre) && liste(x.genre) ? 0 : 1;
      r.push(...Array<string>(vides).fill(''));
    }
    if (x === bloc) ligne = r.length;
    r.push(...l.slice(x.debut, x.fin + 1));
  });
  return { lignes: [...r, ...l.slice(b.at(-1)!.fin + 1)], ligne };
}

const PREFIXE: Partial<Record<GenreBloc, string>> = { h1: '# ', h2: '## ', h3: '### ', todo: '- [ ] ', li: '- ', ol: '1. ', quote: '> ', callout: '> [!info] ' };
/** Texte d'une ligne sans la marque de son bloc. */
export const nu = (l: string): string => l.replace(/^(\s*)(?:#{1,6}\s+|>\s*(?:\[!\w+\][+-]?\s*)?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/, '$1');
/** Change la nature d'un bloc. Tableaux, code et images ne se transforment pas. */
export function transformer(l: string[], b: Bloc, genre: GenreBloc): string[] {
  const p = PREFIXE[genre] ?? '';
  if (['table', 'code', 'img', 'hr'].includes(b.genre)) return l.slice(b.debut, b.fin + 1);
  const t = l.slice(b.debut, b.fin + 1);
  if (genre === 'quote') return t.map((x, i) => `> ${i && b.genre === 'p' ? x : nu(x)}`);
  if (genre === 'p' || genre === 'callout') return t.map((x, i) => (i ? (genre === 'callout' ? `> ${nu(x)}` : b.genre === 'quote' || b.genre === 'callout' ? nu(x) : x) : p + nu(x).trimStart()));
  if (genre.startsWith('h') && b.genre === 'p') return [p + t.map((x) => x.trim()).join(' ')];
  const retrait = liste(b.genre) && liste(genre) ? /^\s*/.exec(t[0]!)![0] : '';
  return [retrait + p + nu(t[0]!).trimStart(), ...t.slice(1).map((x) => (b.genre === 'quote' || b.genre === 'callout' ? `  ${nu(x)}` : x))];
}

// ---------- Tableaux ----------
export interface Tableau {
  cases: string[][];
  /** Alignement de chaque colonne, tel qu'écrit : ---, :---, :---:, ---: */
  alignements: string[];
}
const cellules = (l: string): string[] =>
  l.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n'));
export function lireTableau(l: string[]): Tableau | null {
  if (l.length < 2 || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l[1]!)) return null;
  const tete = cellules(l[0]!);
  const n = tete.length;
  const a = cellules(l[1]!);
  const cases = [tete, ...l.slice(2).map(cellules)].map((r) => Array.from({ length: n }, (_, i) => r[i] ?? ''));
  return { cases, alignements: Array.from({ length: n }, (_, i) => a[i] || '---') };
}
export function ecrireTableau(t: Tableau): string[] {
  const ligne = (r: string[]) => `| ${r.map((c) => c.trim().replace(/\|/g, '\\|').replace(/\n+/g, '<br>')).join(' | ')} |`;
  return [ligne(t.cases[0]!), `| ${t.alignements.join(' | ')} |`, ...t.cases.slice(1).map(ligne)];
}
