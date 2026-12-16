import { nomDe } from './chemins.ts';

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

const sansGuillemets = (v: string) => v.replace(/^(["'])(.*)\1$/, '$2').trim();
function lireProprietes(lignes: string[]): [string, string][] {
  const r: [string, string][] = [];
  for (const l of lignes) {
    const m = l.match(/^([^\s#:-][^:]*):(?:\s+(.*))?$/);
    if (m) r.push([m[1]!, sansGuillemets((m[2] ?? '').replace(/(^|\s+)#.*$/, '').trim())]);
    else if (/^\s*-\s+/.test(l) && r.length) {
      const d = r.at(-1)!;
      d[1] += (d[1] ? ', ' : '') + sansGuillemets(l.replace(/^\s*-\s+/, ''));
    }
  }
  return r;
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
    .replace(/\[(due|rappel|repeat|completion|scheduled|start|created):: *[^\]]*\]/g, '')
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
  const proprietes = lireProprietes(tete);
  const liens = [...`${tete.join('\n')}\n${corps}`.matchAll(/(?<!!)\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g)].map((m) => m[1]!.trim());
  const etiquettes = [...corps.matchAll(/(?:^|\s)#([\p{L}][\p{L}\p{N}_/-]*)/gu)].map((m) => m[1]!);
  const tags = proprietes.find(([k]) => k === 'tags')?.[1];
  if (tags) etiquettes.push(...tags.replace(/^\[|\]$/g, '').split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean));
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

/** Retrouve la note visée par [[cible]], comme Obsidian : chemin exact, puis nom de fichier (le chemin le plus court gagne). */
export function resoudre(cible: string, chemins: Iterable<string>): string | undefined {
  const norme = (c: string) => c.replace(/\.md$/i, '').normalize('NFC').toLowerCase();
  const n = norme(cible);
  let meilleur: string | undefined;
  for (const c of chemins) {
    const s = norme(c);
    if (s === n) return c;
    if (s.endsWith(`/${n}`) && (!meilleur || c.length < meilleur.length)) meilleur = c;
  }
  return meilleur;
}

/** Fin de ligne du fichier, pour écrire comme lui. */
export const finDeLigne = (t: string): '\r\n' | '\n' => (/\r\n/.test(t) ? '\r\n' : '\n');

/** Pose, remplace ou retire (valeur null) une propriété sans toucher au reste de l'en-tête. */
export function poserPropriete(texte: string, cle: string, valeur: string | null): string {
  const nl = finDeLigne(texte);
  const l = texte.split(nl);
  const fin = l[0] === '---' ? l.findIndex((x, i) => i > 0 && x.trimEnd() === '---') : -1;
  if (fin < 0) return valeur === null ? texte : ['---', `${cle}: ${valeur}`, '---', ...l].join(nl);
  const i = l.findIndex((x, k) => k > 0 && k < fin && x.startsWith(`${cle}:`));
  if (i >= 0) {
    if (valeur === null) l.splice(i, 1);
    else l[i] = `${cle}: ${valeur}`;
  } else if (valeur !== null) l.splice(fin, 0, `${cle}: ${valeur}`);
  return l.join(nl);
}
