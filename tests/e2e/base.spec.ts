// Éditeur, propriétés, vues et navigation, sur le coffre factice complet.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { COFFRE_BASE, FauxGitHub, relier, synchroniser } from './faux.ts';

// WebKit laisse passer vers le vrai réseau ce que demande une page tenue par un service worker.
test.use({ serviceWorkers: 'block' });
const aller = (p: Page, h: string) => p.evaluate((x) => (location.hash = x), h);
const PHOTO = '30 PROJECTS/Atelier photo.md';
const ouvrirPhoto = async (p: Page) => {
  await aller(p, `note/${encodeURIComponent(PHOTO)}`);
  await expect(p.locator('.cm-content')).toBeVisible();
};
const enregistre = (p: Page) => expect(p.locator('.enreg').first()).toHaveText('Enregistré');
/** Entrée, une seconde après l'ouverture de la liste : l'horloge du test est figée, et l'éditeur ignore une touche trop rapprochée. */
async function valider(p: Page): Promise<void> {
  await p.clock.setFixedTime(new Date((await p.evaluate(() => Date.now())) + 1000));
  await p.keyboard.press('Enter');
}
async function preparer(page: Page, context: BrowserContext): Promise<FauxGitHub> {
  const g = new FauxGitHub(COFFRE_BASE);
  await g.brancher(context);
  await relier(page, 'PC');
  return g;
}

test('l’éditeur met en forme en écrivant, insère un bloc par « / » et n’écrit que du Markdown', async ({ page, context }) => {
  const g = await preparer(page, context);
  await ouvrirPhoto(page);
  await expect(page.locator('.l-h2').first()).toHaveText('Objectif');
  await page.locator('.cm-line', { hasText: 'Fin du texte.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/tach');
  await expect(page.getByRole('option', { name: /Tâche/ })).toBeVisible();
  await valider(page);
  await page.keyboard.type('Louer un studio');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Prévenir [[Agence');
  await expect(page.locator('.pop-saisie').getByRole('option', { name: /Agence Lumio/ })).toBeVisible();
  await valider(page);
  await expect(page.locator('.l-tache')).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Fait : Louer un studio' }).click();
  await enregistre(page);
  await synchroniser(page);
  const t = g.fichiers()[PHOTO]!;
  expect(t).toContain('Fin du texte.\n\n- [x] Louer un studio [completion:: 2026-12-16]\n- [ ] Prévenir [[Agence Lumio]]');
  expect(t).toContain('updated: 2026-12-16');
  expect(t.startsWith(COFFRE_BASE[PHOTO].slice(0, 100))).toBe(true);
});

test('un tableau se modifie case par case ; un bloc se déplace, au clavier et par sa poignée', async ({ page, context }) => {
  const g = await preparer(page, context);
  await ouvrirPhoto(page);
  await page.getByRole('textbox', { name: 'Ligne 2, colonne 2' }).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('12');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Trépied');
  await enregistre(page);
  await expect(page.getByRole('textbox', { name: 'Ligne 3, colonne 1' })).toHaveText('Trépied');
  await synchroniser(page);
  expect(g.fichiers()[PHOTO]).toMatch(/\| Appareil \| 12 \|\n\| Trépied \|\s*\|/);
  const fin = page.locator('.cm-line', { hasText: 'Fin du texte.' });
  await fin.click();
  await page.keyboard.press('Alt+ArrowUp');
  await enregistre(page);
  await synchroniser(page);
  expect(g.fichiers()[PHOTO]).toMatch(/## Matériel\n\nFin du texte\.\n\n\| Outil/);
  // La poignée se cache pendant un défilement : la ligne est amenée à l'écran avant de la survoler.
  await fin.evaluate((l) => l.scrollIntoView({ block: 'center' }));
  await expect(async () => {
    await page.mouse.move(0, 0);
    await fin.hover();
    await expect(page.locator('.poignee')).toBeVisible({ timeout: 500 });
  }).toPass();
  const p = (await page.locator('.poignee').boundingBox())!;
  const cible = (await page.locator('.l-h2').first().boundingBox())!;
  await page.mouse.move(p.x + 10, p.y + 10);
  await page.mouse.down();
  await page.mouse.move(p.x + 10, cible.y + 2, { steps: 8 });
  await expect(page.locator('.trait-depot')).toBeVisible();
  await page.mouse.up();
  await enregistre(page);
  await synchroniser(page);
  expect(g.fichiers()[PHOTO]).toMatch(/# Atelier photo\n\nFin du texte\.\n\n## Objectif/);
});

test('les vues lisent et modifient les fiches, et gardent leurs réglages', async ({ page, context }) => {
  const g = await preparer(page, context);
  await page.setViewportSize({ width: 1600, height: 900 }); // toutes les colonnes tiennent, le glisser ne défile pas
  await aller(page, 'vue/projets');
  await expect(page.getByRole('row')).toHaveCount(4);
  await page.getByLabel('Statut, Atelier photo').selectOption({ label: 'En cours' });
  await expect(page.locator('#avis')).toContainText('« Atelier photo » est à jour.');
  await page.getByRole('button', { name: 'Kanban', exact: true }).click();
  const colonne = (n: string) => page.getByRole('region', { name: n, exact: true });
  await expect(colonne('En cours').locator('.carte')).toHaveCount(2);
  await colonne('En cours').locator('.carte', { hasText: 'Atelier photo' }).dragTo(colonne('Terminé'));
  await expect(page.locator('#avis')).toContainText('« Atelier photo » passe en « Terminé ».');
  await expect(colonne('Terminé').locator('.carte')).toHaveCount(1);
  await page.getByLabel('Filtrer par client').selectOption({ label: 'Reseau Oriel' });
  await expect(page.locator('.carte')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.carte')).toHaveCount(1);
  await page.getByRole('button', { name: 'Calendrier', exact: true }).click();
  await page.getByRole('button', { name: 'Mois suivant' }).click();
  await expect(page.locator('.cal').getByRole('button', { name: 'Site vitrine' })).toBeVisible();
  await synchroniser(page);
  await expect.poll(() => g.fichiers()[PHOTO]).toContain('statut_projet: done\nclient: "[[Agence Lumio]]"\necheance: 2026-12-28\nlivrables: [Support, Quiz]');
});

test('une note créée d’un modèle garde ses propriétés ; la note du jour suit le sien', async ({ page, context }) => {
  const g = await preparer(page, context);
  await aller(page, 'vue/projets');
  await page.getByRole('button', { name: 'Nouveau projet' }).click();
  const d = page.getByRole('dialog');
  await expect(d.getByLabel('Dossier')).toHaveValue('30 PROJECTS');
  await d.getByLabel('Titre').fill('Escalier');
  await d.getByRole('button', { name: 'Créer' }).click();
  await expect(page.locator('.cm-content')).toBeFocused();
  await page.getByLabel('Client, Escalier').selectOption({ label: 'Agence Lumio' });
  await page.getByLabel('Livrables, Escalier').fill('Plan, Devis');
  await page.keyboard.press('Enter');
  await enregistre(page);
  await page.keyboard.press('Control+j');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mercredi 16 décembre');
  await synchroniser(page);
  const f = g.fichiers();
  expect(f['30 PROJECTS/Escalier.md']).toMatch(/^---\ntype: projet\nstatut_projet: backlog\nclient: "\[\[Agence Lumio\]\]"\necheance:\nlivrables:\n {2}- Plan\n {2}- Devis\ncreated: 2026-12-16\n/);
  expect(f['90 JOURNAL/91 Daily/2026-12-16.md']).toMatch(/^---\ntype: journal\nperiode: daily\ncreated: 2026-12-16\n---\n# 2026-12-16\n/);
});

test('onglets, deux notes côte à côte, favoris, palette et aperçu', async ({ page, context }) => {
  await preparer(page, context);
  await ouvrirPhoto(page);
  await page.locator('.w', { hasText: 'Huiler' }).hover();
  await expect(page.locator('.apercu')).toContainText('Une fois par an.');
  await page.locator('.w', { hasText: 'Huiler' }).click();
  const onglets = page.getByRole('navigation', { name: 'Onglets' });
  await expect(onglets.locator('.onglet')).toHaveCount(2);
  await page.getByRole('button', { name: 'Ajouter aux favoris' }).click();
  await expect(page.getByRole('navigation', { name: 'Favoris' })).toContainText('Huiler');
  await page.getByRole('button', { name: 'Ouvrir une note à côté' }).click();
  await page.getByRole('menuitem', { name: 'Atelier photo' }).click();
  await expect(page.locator('.note')).toHaveCount(2);
  await page.getByRole('button', { name: 'Fermer ce volet' }).click();
  await onglets.getByRole('button', { name: 'Fermer l’onglet Huiler' }).click();
  await expect(page.getByLabel('Titre de la note')).toHaveText('Atelier photo');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('kanban');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Kanban Projets' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Note toute neuve');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Titre de la note')).toHaveText('Note toute neuve');
});

test('trie, archive et restaure depuis la corbeille', async ({ page, context }) => {
  const g = await preparer(page, context);
  await aller(page, 'jour');
  await page.getByRole('button', { name: 'Déplacer Idée banc' }).click();
  await page.getByRole('menuitem', { name: '30 PROJECTS' }).click();
  await expect(page.getByText('Rien à trier.')).toBeVisible();
  await page.locator('#avis').getByRole('button', { name: 'Annuler' }).click();
  await page.getByRole('button', { name: 'Mettre Idée banc à la corbeille' }).click();
  await expect(page.getByText('Rien à trier.')).toBeVisible();
  await aller(page, 'corbeille');
  await page.getByRole('button', { name: 'Restaurer Idée banc', exact: true }).click();
  await expect(page.locator('#avis')).toContainText('Note restaurée.');
  await expect(page.getByText('La corbeille est vide.')).toBeVisible();
  await ouvrirPhoto(page);
  await page.getByRole('button', { name: 'Actions de la note' }).click();
  await page.getByRole('menuitem', { name: 'Archiver dans 80 ARCHIVES' }).click();
  await expect(page).toHaveURL(/80%20ARCHIVES/);
  await synchroniser(page);
  const f = g.fichiers();
  expect(f['10 INBOX/Idée banc.md']).toBe(COFFRE_BASE['10 INBOX/Idée banc.md']);
  expect(f['80 ARCHIVES/Atelier photo.md']).toBeDefined();
  expect(f[PHOTO]).toBeUndefined();
});

test('les fins de ligne Windows, ou mélangées, restent celles du fichier', async ({ page, context }) => {
  const g = new FauxGitHub({ 'Essai/Crlf.md': '---\r\na: 1\r\n---\r\n# Crlf\r\n\r\n- [ ] Peindre\r\n\r\n| A | B |\r\n| --- | --- |\r\n| 1 | 2 |\r\n', 'Essai/Mixte.md': '# Mixte\n\nUn\r\nDeux\n' });
  await g.brancher(context);
  await relier(page, 'PC');
  await aller(page, `note/${encodeURIComponent('Essai/Crlf.md')}`);
  await page.getByRole('checkbox', { name: 'Fait : Peindre' }).click();
  await expect(page.locator('#avis')).toContainText('Tâche faite.');
  await page.locator('.l-tache').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Vernir');
  await page.getByRole('textbox', { name: 'Ligne 2, colonne 1' }).click();
  await page.keyboard.type('0');
  await enregistre(page);
  await aller(page, `note/${encodeURIComponent('Essai/Mixte.md')}`);
  await page.locator('.cm-line', { hasText: 'Deux' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' !');
  await enregistre(page);
  await synchroniser(page);
  const f = g.fichiers();
  expect(f['Essai/Crlf.md']).toBe('---\r\na: 1\r\n---\r\n# Crlf\r\n\r\n- [x] Peindre [completion:: 2026-12-16]\r\n- [ ] Vernir\r\n\r\n| A | B |\r\n| --- | --- |\r\n| 10 | 2 |\r\n');
  expect(f['Essai/Mixte.md']).toBe('# Mixte\n\nUn\r\nDeux !\n');
});
