import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { blocA, decouper, deplacer, ecrireTableau, lireTableau, transformer } from '../../src/coeur/blocs.ts';
import { analyser } from '../../src/coeur/md.ts';
import { dossiersCites, formater, remplir } from '../../src/coeur/modeles.ts';
import { champsDe, genreDe, poser, valeursAnnoncees } from '../../src/coeur/proprietes.ts';
import { insererTache } from '../../src/coeur/taches.ts';
import { CHOIX_VUE, lireBase, trier, VUES, vuesDe } from '../../src/coeur/vues.ts';

const PROJET = '---\ntype: projet\nstatut_projet: backlog # backlog / todo / in-progress\nclient: "[[Agence Lumio]]"\necheance:\nlivrables:\n  - Support\n  - "Quiz : final"\ntags: [web, "a, b"]\n---\n# Titre\n';

describe('propriétés', () => {
  it('lit listes, liens et commentaires', () => {
    const c = Object.fromEntries(champsDe(PROJET).map((x) => [x.cle, x]));
    expect(c['statut_projet']).toMatchObject({ valeur: 'backlog', commentaire: 'backlog / todo / in-progress' });
    expect(c['client']).toMatchObject({ valeur: 'Agence Lumio', lien: true });
    expect(c['livrables']!.items).toEqual(['Support', 'Quiz : final']);
    expect(c['tags']!.items).toEqual(['web', 'a, b']);
    expect(valeursAnnoncees(c['statut_projet']!.commentaire)).toEqual(['backlog', 'todo', 'in-progress']);
    expect(valeursAnnoncees('externe : article / audio')).toEqual(['article', 'audio']);
    expect(['statut_projet', 'client', 'echeance', 'livrables'].map((k) => genreDe(c[k]!))).toEqual(['choix', 'note', 'date', 'liste']);
  });
  it('ne change que la propriété visée', () => {
    expect(poser(PROJET, 'statut_projet', 'todo')).toBe(PROJET.replace('statut_projet: backlog', 'statut_projet: todo'));
    expect(poser(PROJET, 'client', '[[Réseau Oriel]]')).toBe(PROJET.replace('Agence Lumio', 'Réseau Oriel'));
    expect(poser(PROJET, 'livrables', ['Affiche'])).toBe(PROJET.replace('  - Support\n  - "Quiz : final"', '  - Affiche'));
    expect(poser(PROJET, 'livrables', [])).toContain('\nlivrables: []\ntags');
    expect(poser('---\nl: [Support, Quiz] # note\n---\n', 'l', ['Plan', 'A, B'])).toBe('---\nl: [Plan, "A, B"] # note\n---\n');
    expect(poser('---\ncreated:\n  "{ date:YYYY-MM-DD }":\nx: 1\n---\n', 'created', '2026-12-22')).toBe('---\ncreated: 2026-12-22\nx: 1\n---\n');
    expect(poser('\uFEFF---\r\na: 1\r\n---\r\nx', 'a', '2')).toBe('\uFEFF---\r\na: 2\r\n---\r\nx');
  });
  it('relit toujours ce qu’il écrit', () => {
    const texte = fc.string({ maxLength: 20 }).map((s) => s.replace(/[\r\n\u0000-\u001f\u0085\u2028\u2029]/g, ' ').trim()).filter((s) => !s.startsWith('[['));
    fc.assert(
      fc.property(texte, fc.array(texte.filter(Boolean), { maxLength: 4 }), (v, l) => {
        const t = poser(poser(PROJET, 'echeance', v), 'livrables', l);
        const c = champsDe(t);
        expect(c.find((x) => x.cle === 'echeance')!.valeur).toBe(v);
        expect(c.find((x) => x.cle === 'livrables')!.items ?? []).toEqual(l);
        expect(c).toHaveLength(6);
      }),
    );
  });
});

describe('modèles', () => {
  const d = new Date(2026, 11, 22, 9, 5);
  it('remplit titre et dates, forme abîmée comprise', () => {
    expect(remplir('---\ncreated: {{date:YYYY-MM-DD}}\nupdated:\n  "{ date:YYYY-MM-DD }":\n---\n# {{title}}\n', 'Oriel $&', d)).toBe('---\ncreated: 2026-12-22\nupdated: 2026-12-22\n---\n# Oriel $&\n');
    expect(remplir('a:\r\n  "{ date:YYYY-MM-DD }":\r\nb', '', d)).toBe('a: 2026-12-22\r\nb');
    expect(formater(d, 'dddd D MMMM YYYY, [semaine] WW, HH:mm')).toBe('mardi 22 décembre 2026, semaine 52, 09:05');
    expect(formater(new Date(2027, 0, 1), 'GGGG-[W]WW')).toBe('2026-W53');
  });
  it('trouve les dossiers cités par les consignes', () => {
    expect(dossiersCites('| `90 JOURNAL` | 91 Daily, 92 Weekly | section |\n- Projet : `30 PROJECTS/<Objet>.md`\n- `80 ARCHIVES` et `20 RESOURCES/21 Externe`, `log.md`')).toEqual(['90 JOURNAL', '90 JOURNAL/91 Daily', '90 JOURNAL/92 Weekly', '80 ARCHIVES', '20 RESOURCES/21 Externe']);
  });
});

describe('vues', () => {
  it('lit un fichier .base', () => {
    const b = 'filters:\n  and:\n    - type == "client"\nviews:\n  - type: table\n    order:\n      - file.name\n      - statut_client\n      - secteur\n    sort: []\n';
    expect(lireBase(b)).toEqual({ type: 'client', colonnes: ['statut_client', 'secteur'] });
    expect(vuesDe([{ nom: 'Clients', texte: b }]).find((v) => v.type === 'client')!.colonnes).toEqual(['statut_client', 'secteur']);
  });
  it('filtre, trie, et met les dates vides en dernier', () => {
    const n = [['A', 'todo', ''], ['B', 'todo', '2027-01-02'], ['C', 'done', '2027-01-01'], ['D', 'todo', '2026-12-30']].map(([nom, s, e]) => analyser(`${nom}.md`, `---\ntype: projet\nstatut_projet: ${s}\necheance: ${e}\n---\n`));
    const noms = (c: object) => trier(n, VUES[0]!, { ...CHOIX_VUE, ...c }, (x) => x.titre).map((x) => x.titre).join('');
    expect(noms({})).toBe('DBAC');
    expect(noms({ sens: -1 })).toBe('BDAC');
    expect(noms({ statut: 'todo', tri: 'nom' })).toBe('ABD');
  });
});

describe('blocs', () => {
  const T = ['## Un', '', 'Texte', 'suite', '- a', '  - b', '- [ ] c', '', '| x | y |', '| - | - |', '| 1 | 2 |', '', '> [!note] Info', '> suite', '```', '- pas une liste', '', '```', '![[a.png]]', '---', '1. un'];
  it('découpe chaque nature de bloc', () => {
    const b = decouper(T);
    expect(b.map((x) => x.genre)).toEqual(['h2', 'p', 'li', 'todo', 'table', 'callout', 'code', 'img', 'hr', 'ol']);
    expect(b[2]).toMatchObject({ debut: 4, fin: 5 });
    expect(blocA(b, 16)).toBe(6);
    expect(blocA(b, 1)).toBe(-1);
  });
  it('déplace un bloc sans coller les paragraphes', () => {
    expect(deplacer(['a', '', 'b'], 1, 0).lignes).toEqual(['b', '', 'a']);
    expect(deplacer(['- a', '- b', '- c', '', 'p'], 2, 0).lignes).toEqual(['- c', '- a', '- b', '', 'p']);
    expect(deplacer(['- a', '- b', '', 'p'], 2, 1).lignes).toEqual(['- a', '', 'p', '', '- b']);
  });
  it('ne perd jamais une ligne en déplaçant', () => {
    const l = fc.array(fc.constantFrom('', 'texte', '- a', '  - b', '- [x] t', '# T', '| a | b |', '| - | - |', '> c', '---', '```', '1. x', '![[i.png]]'), { maxLength: 14 });
    fc.assert(fc.property(l, fc.nat(9), fc.nat(9), (x, de, vers) => {
      const plein = (y: string[]) => y.filter(Boolean).sort();
      expect(plein(deplacer(x, de, vers).lignes)).toEqual(plein(x));
    }), { numRuns: 1000 });
  });
  it('transforme et revient', () => {
    const un = (l: string[], g: Parameters<typeof transformer>[2]) => transformer(l, decouper(l)[0]!, g);
    expect(un(['Texte', 'suite'], 'h2')).toEqual(['## Texte suite']);
    expect(un(['## Titre'], 'todo')).toEqual(['- [ ] Titre']);
    expect(un(['- [x] Fait'], 'p')).toEqual(['Fait']);
    expect(un(['> a', '> b'], 'p')).toEqual(['a', 'b']);
    expect(un(['a', 'b'], 'callout')).toEqual(['> [!info] a', '> b']);
    expect(un(['1. a', '   - b'], 'li')).toEqual(['- a', '   - b']);
  });
  it('lit et écrit un tableau', () => {
    const t = lireTableau(['| a | b |', '|:--|---|', '| x \\| y | |', '| seul |'])!;
    expect(t.cases).toEqual([['a', 'b'], ['x | y', ''], ['seul', '']]);
    expect(ecrireTableau(t)).toEqual(['| a | b |', '| :-- | --- |', '| x \\| y |  |', '| seul |  |']);
    expect(lireTableau(['| a |', '| b |'])).toBeNull();
  });
});

describe('ajout d’une tâche', () => {
  it('va sous « Tâches », à la place de la case vide', () => {
    expect(insererTache('# P\n\n## Tâches\n\n- [ ] \n\n## Notes\n', '- [ ] X')).toBe('# P\n\n## Tâches\n\n- [ ] X\n\n## Notes\n');
    expect(insererTache('# P\r\n\r\n## Tâches\r\n- [ ] A\r\n\r\n## Notes\r\n', '- [ ] X')).toBe('# P\r\n\r\n## Tâches\r\n- [ ] A\r\n- [ ] X\r\n\r\n## Notes\r\n');
    expect(insererTache('## Tâches\n\n## Notes', '- [ ] X')).toBe('## Tâches\n\n- [ ] X\n\n## Notes\n');
    expect(insererTache('# Jour\n', '- [ ] X')).toBe('# Jour\n\n## Tâches\n\n- [ ] X\n');
  });
});
