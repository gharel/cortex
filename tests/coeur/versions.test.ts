import { describe, expect, it } from 'vitest';
import { notesExemple } from '../../src/exemple.ts';
import { analyser, resoudre } from '../../src/coeur/md.ts';
import { assembler, compter, ecarts, grouper, lu, mots, reprendre, type Locale, type Nommee } from '../../src/coeur/versions.ts';
import { composerVues, VUES } from '../../src/coeur/vues.ts';

const MIN = 60_000;
const passe = (n: number, min: number, message = 'Cortex : depuis PC') => ({ commit: `c${n}`, quand: min * MIN, message, chemin: 'a.md' });
const locale = (id: number, min: number, x: Partial<Locale> = {}): Locale => ({ id, coffre: '', chemin: 'a.md', origine: 'a.md', debut: min * MIN, quand: min * MIN, sha: `s${id}`, texte: `t${id}`, appareil: 'PC', scellee: false, ...x });

describe('versions', () => {
  it('réunit les synchros rapprochées d’un même appareil, jamais celles d’un autre outil', () => {
    const v = grouper([passe(1, 0), passe(2, 10), passe(3, 20), passe(4, 60), passe(5, 62, 'correction'), passe(6, 63, 'correction')]);
    expect(v.map((x) => x.id)).toEqual(['d-c6', 'd-c5', 'd-c4', 'd-c3']);
  });
  it('une longue séance fait plusieurs versions', () => {
    expect(grouper(Array.from({ length: 30 }, (_, i) => passe(i, i * 10)))).toHaveLength(3);
  });
  it('le dépôt suffit ; de l’appareil restent les états non envoyés et ceux pris exprès', () => {
    const d = grouper([passe(1, 100)]);
    const n: Nommee = { id: 'x', de: 'd-c1', chemin: 'a.md', origine: 'a.md', nom: 'Envoyée', quand: 100 * MIN, sha: '', appareil: 'PC', texte: 'T' };
    expect(assembler(d, [locale(1, 50), locale(2, 60, { scellee: true }), locale(3, 130)], [n]).map((v) => `${v.id} ${v.nom}`)).toEqual(['l-3 ', 'd-c1 Envoyée', 'l-2 ']);
    expect(assembler(null, [locale(1, 50)], [])).toHaveLength(1);
  });
  it('compte les lignes sans les vides ni la date de modification', () => {
    expect(compter('updated: 1\na\n\nb\n', 'updated: 2\na\nc\nd\n')).toEqual({ plus: 2, moins: 1 });
  });
  it('reprend un passage modifié ou disparu sans toucher au reste', () => {
    const avant = '## A\n\nUn.\n\n- x\n- y\n- z\n\nFin.'.split('\n');
    const apres = '## A\n\nDeux.\n\n- x\n- z\n\nFin.'.split('\n');
    const e = ecarts(avant, apres);
    const [modifie, disparu] = [e.findIndex((x) => x.s === '~'), e.findIndex((x) => x.s === '-')];
    expect(reprendre(apres, e, modifie).join('\n')).toBe('## A\n\nUn.\n\n- x\n- z\n\nFin.');
    expect(reprendre(apres, e, disparu).join('\n')).toBe('## A\n\nDeux.\n\n- x\n- y\n- z\n\nFin.');
  });
  it('montre des mots groupés, et des liens sans crochets', () => {
    expect(lu('- [ ] Voir [[a/B|le B]] **vite** [due:: 2026-12-18]')).toBe('Voir le B vite');
    expect(mots('un vieux texte court', 'un tout nouveau texte court').apres).toEqual([{ t: 'un ', s: '=' }, { t: 'tout nouveau', s: '+' }, { t: ' ', s: '=' }, { t: 'texte court', s: '=' }]);
  });
});

describe('vues gardées', () => {
  it('ajoute, remplace et retire', () => {
    const p = VUES[0]!;
    const v = composerVues(VUES, [{ ...p, nom: 'Chantiers' }, { id: 'z', nom: 'Recettes', type: 'recette', colonnes: [], statut: '', jour: '' }, { ...VUES[1]!, retiree: true }]);
    expect(v.map((x) => x.nom)).toEqual(['Chantiers', 'Recettes']);
  });
});

describe('exemple', () => {
  it('dix notes, dont tous les liens mènent quelque part', () => {
    const l = notesExemple('2026-12-31').map((n) => analyser(`${n.dossier}/${n.nom}.md`, n.texte));
    expect(l).toHaveLength(10);
    const chemins = l.map((n) => n.chemin);
    for (const n of l) for (const x of n.liens) expect(resoudre(x, chemins), x).toBeDefined();
    expect(l.flatMap((n) => n.taches).filter((t) => t.echeance).every((t) => /^\d{4}-\d\d-\d\d$/.test(t.echeance!))).toBe(true);
  });
});
