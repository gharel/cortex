import { nomDe } from './chemins.ts';
import { champs, poser } from './proprietes.ts';

export interface Tache {
  ligne: number;
  brut: string;
  faite: boolean;
  titre: string;
  echeance?: string;
  rappel?: string;
  repeter?: string;
}
export interface Note {
  chemin: string;
  titre: string;
  proprietes: [string, string][];
  liens: string[];
  etiquettes: string[];
  taches: Tache[];
  corps: string;
}

/** Sépare l'en-tête YAML du corps. `debut` est la ligne où commence le corps. */
export function enTete(texte: string): { lignes: string[]; debut: number } {
  const l = texte.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (l[0] !== '---') return { lignes: [], debut: 0 };
  const fin = l.findIndex((x, i) => i > 0 && x.trimEnd() === '---');
  return fin < 0 ? { lignes: [], debut: 0 } : { lignes: l.slice(1, fin), debut: fin + 1 };
}

/** Vide le code : un lien ou une tâche dans un bloc de code n'en est pas un. */
function sansCode(lignes: string[]): string[] {
  let cloture = '';
  return lignes.map((l) => {
    const m = l.match(/^\s*(`{3,}|~{3,})/);
    if (cloture) {
      if (m && m[1]!.startsWith(cloture) && l.trim() === m[1]) cloture = '';
      return '';
    }
    if (m) {
      cloture = m[1]!;
      return '';
    }
    return l.replace(/(`+)[^`]+\1/g, (x) => ' '.repeat(x.length));
  });
}

const champ = (t: string, n: string) => t.match(new RegExp(`\\[${n}:: *([^\\]]+?) *\\]`))?.[1];
export const sansChamps = (t: string): string =>
  t
    .replace(/\[[\p{L}_-]+:: *[^\]]*\]/gu, '')
    .replace(/[📅✅🛫⏳➕]\uFE0F?\s*\d{4}-\d\d-\d\d/gu, '')
    .replace(/🔁\s*[a-z0-9 ]+/iu, '')
    .replace(/\s+/g, ' ')
    .trim();

export function lireTache(l: string, ligne: number): Tache | null {
  const m = l.match(/^\s*(?:[-*+]|\d+[.)]) \[([ xX])\] (.*)$/);
  if (!m) return null;
  const t = m[2]!;
  const due = champ(t, 'due') ?? t.match(/📅\s*(\d{4}-\d\d-\d\d)/u)?.[1];
  const rappel = champ(t, 'rappel');
  const rep = champ(t, 'repeat') ?? t.match(/🔁\s*([a-z0-9 ]+)/iu)?.[1]?.trim();
  return {
    ligne,
    brut: l,
    faite: m[1] !== ' ',
    titre: sansChamps(t),
    ...(due && /^\d{4}-\d\d-\d\d$/.test(due) && { echeance: due }),
    ...(rappel && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(rappel) && { rappel }),
    ...(rep && { repeter: rep }),
  };
}

export function analyser(chemin: string, texte: string): Note {
  const { lignes: tete, debut } = enTete(texte);
  const utiles = sansCode(
    texte
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .slice(debut),
  );
  const corps = utiles.join('\n');
  const lus = champs(tete);
  const proprietes = lus.map((c): [string, string] => [c.cle, c.valeur]);
  const liens = [...`${tete.join('\n')}\n${corps}`.matchAll(/(?<!!)\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g)].map((m) => m[1]!.trim());
  const etiquettes = [...corps.matchAll(/(?:^|\s)#([\p{L}][\p{L}\p{N}_/-]*)/gu)].map((m) => m[1]!);
  const tags = proprietes.find(([k]) => k === 'tags')?.[1];
  if (tags) etiquettes.push(...tags.split(/[,\s]+/).map((x) => x.replace(/^#/, '')).filter(Boolean));
  return {
    chemin,
    proprietes,
    corps,
    titre: utiles.find((l) => /^# \S/.test(l))?.slice(2).trim() || nomDe(chemin),
    liens: [...new Set(liens)],
    etiquettes: [...new Set(etiquettes)],
    taches: utiles.flatMap((l, i) => lireTache(l, i + debut) ?? []),
  };
}

/** Fichiers et notes montrés dans le texte : `![[croquis.svg|300]]` ou `![légende](img/a.png)`. Une adresse web n'en est pas un. */
export function integres(corps: string): string[] {
  const l = [...corps.matchAll(/!\[\[([^\]|#\n]+)[^\]\n]*\]\]|!\[[^\]\n]*\]\((?:<([^>\n]+)>|((?:[^()\s]|\([^()\s]*\))+))(?:\s[^)\n]*)?\)/g)].flatMap(([, wiki, chevrons, adresse]) => {
    if (wiki) return wiki.trim();
    const a = (chevrons ?? adresse)!;
    if (/^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(a)) return [];
    let c = a.replace(/[?#].*$/, '');
    try {
      c = decodeURIComponent(c);
    } catch {
      // Adresse gardée telle quelle.
    }
    return c.replace(/^(\.{0,2}\/)+/, '');
  });
  return [...new Set(l.filter(Boolean))];
}

/** Retrouve la note visée par [[cible]], comme Obsidian : chemin exact, puis nom de fichier (le chemin le plus court gagne). */
export const resoudre = (cible: string, chemins: Iterable<string>): string | undefined => indexer(chemins)(cible);
const norme = (c: string) => c.replace(/\.md$/i, '').normalize('NFC').toLowerCase();
/** Même recherche pour beaucoup de liens : les chemins ne sont lus qu'une fois. */
export function indexer(chemins: Iterable<string>): (cible: string) => string | undefined {
  const exacts = new Map<string, string>();
  const parNom = new Map<string, [string, string][]>();
  for (const c of chemins) {
    const s = norme(c);
    if (!exacts.has(s)) exacts.set(s, c);
    const i = s.lastIndexOf('/');
    if (i < 0) continue;
    const nom = s.slice(i + 1);
    if (parNom.has(nom)) parNom.get(nom)!.push([s, c]);
    else parNom.set(nom, [[s, c]]);
  }
  return (cible) => {
    const n = norme(cible);
    if (exacts.has(n)) return exacts.get(n);
    let meilleur: string | undefined;
    for (const [s, c] of parNom.get(n.slice(n.lastIndexOf('/') + 1)) ?? []) if (s.endsWith(`/${n}`) && (!meilleur || c.length < meilleur.length)) meilleur = c;
    return meilleur;
  };
}

/** Fin de ligne du fichier, pour écrire comme lui. */
export const finDeLigne = (t: string): '\r\n' | '\n' => (/\r\n/.test(t) ? '\r\n' : '\n');

/** Pose, remplace ou retire (valeur null) une propriété sans toucher au reste de l'en-tête. */
export const poserPropriete = (texte: string, cle: string, valeur: string | null): string => poser(texte, cle, valeur);

/**
 * Coupe une note en deux : l'en-tête et le titre qui répète le nom du fichier, montrés à part, puis le corps à écrire.
 * `tete + corps` redonne le texte exact.
 */
export function separer(texte: string, memeNom: (titre: string) => boolean): { tete: string; corps: string } {
  const lignes = texte.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let i = enTete(texte).debut;
  const passer = () => {
    while (i < lignes.length && !lignes[i]!.trim()) i++;
  };
  passer();
  const t = /^\uFEFF?# (.+)$/.exec(lignes[i]?.trimEnd() ?? '');
  if (t && memeNom(t[1]!.trim())) {
    i++;
    passer();
  }
  const tete = lignes.slice(0, i).join('');
  return { tete, corps: texte.slice(tete.length) };
}
/** Change le titre « # … » de la tête, ou l'ajoute si le nom du fichier perd quelque chose du titre voulu. */
export function titrer(texte: string, memeNom: (titre: string) => boolean, titre: string, utile: boolean): string {
  const { tete, corps } = separer(texte, memeNom);
  const nl = finDeLigne(texte);
  const h1 = /^(\uFEFF?)# [^\r\n]*/m;
  const { debut } = enTete(tete);
  const l = tete.split('\n');
  const i = l.findIndex((x, k) => k >= debut && h1.test(x));
  if (i >= 0) l[i] = l[i]!.replace(h1, (_, b: string) => `${b}# ${titre}`);
  else if (!utile) return texte;
  else return `${tete}${tete && !tete.endsWith('\n') ? nl : ''}# ${titre}${nl}${nl}${corps}`;
  return l.join('\n') + corps;
}
