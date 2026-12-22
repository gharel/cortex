import { describe, expect, it } from 'vitest';
import { cheminSur, ignore, nomFichier } from '../../src/coeur/chemins.ts';
import { analyser, integres, poserPropriete, resoudre } from '../../src/coeur/md.ts';
import { empreinte, versOctets, versTexte } from '../../src/coeur/octets.ts';
import { cocher, ecrireTache, lireRegle, modifierTache, rappels, saisieDe, suivante, TacheChangee, texteRegle, type Saisie } from '../../src/coeur/taches.ts';

describe('notes', () => {
  it('lit en-tête, liens, étiquettes et tâches, sans le code', () => {
    const n = analyser(
      'a/B.md',
      '---\ntype: projet # choix\nclient: "[[Kanak & Co]]"\ntags:\n  - bois\n---\n# Titre\r\nVoir [[x/Note|là]] et ![[p.jpg]] #été `[[non]]`\n```\n- [ ] non [[non]]\n```\n- [ ] Faire [due:: 2026-12-18] [repeat:: every week]\n',
    );
    expect(n.titre).toBe('Titre');
    expect(n.proprietes[0]).toEqual(['type', 'projet']);
    expect(n.liens).toEqual(['Kanak & Co', 'x/Note']);
    expect(n.etiquettes).toEqual(['été', 'bois']);
    expect(n.taches).toHaveLength(1);
    expect(n.taches[0]).toMatchObject({ titre: 'Faire', echeance: '2026-12-18', repeter: 'every week', ligne: 11 });
  });
  it('relève les fichiers intégrés, pas les adresses web ni le code', () => {
    const n = analyser('a.md', '![[p.jpg]] ![[p.jpg|300]] ![[Note#Partie]] [[Lien]]\n![x](img/mon%20plan.png "Plan") ![](<../b c.svg>) ![](plan(1).png)\n![](https://a.b/c.png) ![](data:image/png;base64,AA) ![](//a.b/c.png)\n`![[non.png]]`\n```\n![[non.png]]\n```\n');
    expect(integres(n.corps)).toEqual(['p.jpg', 'Note', 'img/mon plan.png', 'b c.svg', 'plan(1).png']);
  });
  it('résout les liens comme Obsidian', () => {
    const c = ['x/y/Note.md', 'z/Note.md', 'Autre.md'];
    expect(resoudre('note', c)).toBe('z/Note.md');
    expect(resoudre('x/y/Note', c)).toBe('x/y/Note.md');
    expect(resoudre('ote', c)).toBeUndefined();
  });
  it('refuse les chemins dangereux', () => {
    for (const c of ['../a.md', '/a.md', 'a//b.md', '.git/config', 'a/.x/b', 'C:/a', 'con.md', 'a\\b', 'a./b', '']) expect(cheminSur(c), c).toBe(false);
    expect(cheminSur('30 PROJECTS/Été.md')).toBe(true);
    expect(nomFichier('Idée : le « banc » ?')).toBe('Idee le « banc »');
    expect(ignore('.obsidian/app.json') && ignore('.trash/a.md') && !ignore('.cortex/a.json')).toBe(true);
  });
  it('donne l’empreinte de git et garde le texte exact', async () => {
    expect(await empreinte(versOctets('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    expect(versTexte(versOctets('\uFEFFa\r\nb'))).toBe('\uFEFFa\r\nb');
    expect(versTexte(new Uint8Array([255, 254, 0]))).toBeNull();
  });
  it('pose une propriété sans toucher au reste', () => {
    expect(poserPropriete('---\r\na: 1\r\n---\r\nx', 'b', '2')).toBe('---\r\na: 1\r\nb: 2\r\n---\r\nx');
    expect(poserPropriete('x', 'b', '2')).toBe('---\nb: 2\n---\nx');
    expect(poserPropriete('---\na: 1\n---\nx', 'a', null)).toBe('---\n---\nx');
  });
});

describe('tâches', () => {
  const t = (s: string) => analyser('n.md', s).taches[0]!;
  it('recule la fin de mois et saute le week-end', () => {
    expect(suivante(lireRegle('every month')!, '2027-01-31')).toBe('2027-02-28');
    expect(suivante(lireRegle('every weekday')!, '2026-12-18')).toBe('2026-12-21');
    expect(suivante(lireRegle('every monday')!, '2026-12-21')).toBe('2026-12-28');
    expect(lireRegle('every full moon')).toBeNull();
    expect(texteRegle('every 2 weeks')).toBe('toutes les 2 semaines');
  });
  it('coche une tâche récurrente et décale son rappel', () => {
    const s = 'a\r\n- [ ] Arroser [due:: 2026-12-10] [rappel:: 2026-12-09T18:30] [repeat:: every 2 days]\r\nb';
    expect(cocher(s, t(s), true, '2026-12-16')).toBe(
      'a\r\n- [ ] Arroser [due:: 2026-12-16] [rappel:: 2026-12-15T18:30] [repeat:: every 2 days]\r\n- [x] Arroser [due:: 2026-12-10] [rappel:: 2026-12-09T18:30] [repeat:: every 2 days] [completion:: 2026-12-16]\r\nb',
    );
  });
  it('décoche et revient au texte de départ', () => {
    const s = '- [ ] Un';
    const x = cocher(s, t(s), true, '2026-12-16');
    expect(cocher(x, t(x), false, '2026-12-16')).toBe(s);
  });
  it('retrouve une tâche déplacée, refuse une tâche changée', () => {
    expect(cocher('neuf\n- [ ] Un', t('- [ ] Un'), true, '2026-12-16')).toContain('neuf\n- [x] Un');
    expect(() => cocher('- [ ] Deux', t('- [ ] Un'), true, '2026-12-16')).toThrow(TacheChangee);
  });
  it('calcule les rappels', () => {
    const s = `${ecrireTache({ titre: 'A', echeance: '2026-12-16', heure: '09:30' })}\n${ecrireTache({ titre: 'B', echeance: '2026-12-17' })}\n- [x] C [due:: 2026-12-17]`;
    const r = rappels([analyser('n.md', s)], '08:00', new Date('2026-12-16T09:00:00').getTime());
    expect(r.map((x) => [x.titre, new Date(x.quand).getHours()])).toEqual([
      ['A', 9],
      ['B', 8],
    ]);
  });
});

describe('modifier une tâche', () => {
  const faire = (l: string, s: Partial<Saisie> | null) => {
    const texte = `# A\r\n\r\n${l}\r\nfin`;
    const t = analyser('A.md', texte).taches[0]!;
    return modifierTache(texte, t, s && { ...saisieDe(t), ...s }, '2026-12-16').split('\r\n').slice(2);
  };
  it('reporte sans toucher au reste', () => {
    expect(faire('- [ ] Huiler #bois [due:: 2026-12-16] [repeat:: every year] [perso:: x]', { echeance: '2026-12-17' })[0]).toBe('- [ ] Huiler #bois [due:: 2026-12-17] [repeat:: every year] [perso:: x]');
    expect(faire('- [ ] Huiler 📅 2026-12-16', { echeance: '2026-12-21' })[0]).toBe('- [ ] Huiler 📅 2026-12-21');
  });
  it('garde l’écart entre rappel et échéance', () => {
    expect(faire('- [ ] Vol [due:: 2026-12-20] [rappel:: 2026-12-19T18:00]', { echeance: '2026-12-22' })[0]).toBe('- [ ] Vol [due:: 2026-12-22] [rappel:: 2026-12-21T18:00]');
  });
  it('retire la date, le rappel et la répétition', () => {
    expect(faire('- [ ] Vol [due:: 2026-12-20] [rappel:: 2026-12-20T18:00] [repeat:: every week]', { echeance: '', heure: '', repeter: '' })[0]).toBe('- [ ] Vol');
  });
  it('change le titre, date une tâche sans date, supprime la ligne', () => {
    expect(faire('  - [ ] Vol [priority:: high]', { titre: 'Train $& de nuit', echeance: '2026-12-18' })[0]).toBe('  - [ ] Train $& de nuit [priority:: high] [due:: 2026-12-18]');
    expect(faire('- [ ] Vol', null)).toEqual(['fin']);
  });
  it('une saisie inchangée rend le texte à l’identique', () => {
    for (const l of ['- [ ] A [[B]] c [due:: 2026-12-16]', '* [ ] Boire 🔁 every day 📅 2026-12-16', '- [ ] X [rappel:: 2026-12-16T09:00]']) expect(faire(l, {})[0]).toBe(l);
  });
});
