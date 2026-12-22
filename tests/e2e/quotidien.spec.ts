// Usage de tous les jours : dates en toutes lettres, report, listes du téléphone, toutes les notes, contrôle du coffre.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { COFFRE_BASE, FauxGitHub, relier, synchroniser } from './faux.ts';

test.use({ serviceWorkers: 'block' });
const TEL = { viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' as const };
const aller = (p: Page, h: string) => p.evaluate((x) => (location.hash = x), h);
const PHOTO = '30 PROJECTS/Atelier photo.md';
async function preparer(page: Page, context: BrowserContext, f: Record<string, string> = COFFRE_BASE): Promise<FauxGitHub> {
  const g = new FauxGitHub(f);
  await g.brancher(context);
  await relier(page, 'PC');
  return g;
}
const tout = (g: FauxGitHub) => Object.values(g.fichiers()).join('\n');

test('la date et l’heure écrites dans la tâche sont comprises, ou laissées sur demande', async ({ page, context }) => {
  const g = await preparer(page, context);
  await aller(page, 'jour');
  const champ = page.getByLabel('Nouvelle tâche');
  await champ.fill('Appeler Lumio demain à 9h');
  await expect(page.getByText('Compris : pour demain, rappel à 9 h.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Demain', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await champ.press('Enter');
  await expect(page.locator('#avis')).toContainText('pour demain');
  await champ.fill('Lire Objectif lundi');
  await page.getByRole('button', { name: 'Garder le texte tel quel' }).click();
  await champ.press('Enter');
  await expect(page.getByRole('button', { name: 'Modifier : Lire Objectif lundi' })).toBeVisible();
  await champ.fill('Point d’équipe chaque lundi');
  await page.getByRole('button', { name: 'Demain', exact: true }).click();
  await champ.press('Enter');
  await expect(page.getByRole('button', { name: 'Modifier : Point d’équipe' })).toBeVisible();
  await synchroniser(page);
  expect(tout(g)).toMatch(/- \[ \] Appeler Lumio .*\[due:: 2026-12-17\]/);
  expect(tout(g)).toMatch(/- \[ \] Appeler Lumio .*2026-12-17T09:00/);
  expect(tout(g)).toContain('- [ ] Lire Objectif lundi [due:: 2026-12-16]');
});

test('une tâche va au jour choisi dans la semaine', async ({ page, context }) => {
  const g = await preparer(page, context);
  await aller(page, 'jour');
  await page.getByRole('group', { name: 'Jours à venir' }).getByRole('button', { name: /^samedi 19 décembre/ }).click();
  await page.getByLabel('Nouvelle tâche').fill('Ranger la salle');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Terminer : Ranger la salle' })).toBeVisible();
  await synchroniser(page);
  expect(tout(g)).toContain('- [ ] Ranger la salle [due:: 2026-12-19]');
});

test('les retards se reportent en un geste, ensemble ou un par un, et le retour les rétablit', async ({ page, context }) => {
  const RETARDS = '---\ntype: projet\nstatut_projet: todo\n---\n# Retards\n\n- [ ] Un [due:: 2026-12-10]\n- [ ] Deux [due:: 2026-12-11] [repeat:: every week]\n- [ ] Trois [due:: 2026-12-12]\n';
  const g = await preparer(page, context, { ...COFFRE_BASE, '30 PROJECTS/Retards.md': RETARDS });
  await aller(page, 'jour');
  const retard = page.getByRole('region', { name: 'En retard' });
  await retard.getByRole('button', { name: 'Tout reporter à aujourd’hui' }).click();
  await expect(page.locator('#avis')).toContainText('3 tâches reportées, pour aujourd’hui.');
  await expect(retard).toHaveCount(0);
  await page.locator('#avis').getByRole('button', { name: 'Annuler' }).click();
  await expect(retard.getByRole('checkbox')).toHaveCount(3);
  await retard.getByRole('button', { name: 'Reporter à aujourd’hui : Un' }).click();
  await expect(retard.getByRole('checkbox')).toHaveCount(2);
  await page.getByRole('button', { name: 'Reporter : Un', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Demain' }).click();
  await synchroniser(page);
  expect(g.fichiers()['30 PROJECTS/Retards.md']).toBe(RETARDS.replace('2026-12-10', '2026-12-17'));
});

test('toutes les notes : filtres par type, dossier et étiquette, gardés au retour', async ({ page, context }) => {
  await preparer(page, context);
  await page.getByRole('navigation', { name: 'Vues' }).getByRole('button', { name: 'Toutes les notes' }).click();
  const lignes = page.locator('.liste-notes .ligne');
  await expect(lignes).toHaveCount(11);
  await page.getByLabel('Filtrer par type').selectOption('client');
  await expect(lignes).toHaveCount(2);
  await page.getByLabel('Filtrer par type').selectOption('');
  await page.getByLabel('Filtrer par dossier').selectOption('30 PROJECTS');
  await expect(lignes).toHaveCount(3);
  await page.getByLabel('Filtrer par étiquette').selectOption('maison');
  await expect(lignes).toHaveCount(1);
  await lignes.getByRole('button', { name: 'Terrasse' }).click();
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.goBack();
  await expect(lignes).toHaveCount(1);
  // Une note ouverte au fond d'un dossier ne chasse plus les vues.
  await expect(page.getByRole('navigation', { name: 'Vues' }).getByRole('button', { name: 'Projets' })).toBeInViewport();
});

test('le contrôle du coffre se corrige sur place, sans IA', async ({ page, context }) => {
  const g = await preparer(page, context, { ...COFFRE_BASE, '30 PROJECTS/Vieux site.md': '---\ntype: projet\nstatut_projet: todo\necheance: 2026-12-01\n---\n# Vieux site\n', '30 PROJECTS/Flou.md': '---\ntype: projet\nstatut_projet:\n---\n# Flou\n\n![[croquis.svg]] ![[photo.png]] ![[Bois]] ![](https://exemple.invalid/b.png)\n', '20 RESOURCES/photo.png': 'x', '50 CLIENTS/Agence Lumio/Agence Lumio.md': '---\ntype: client\nstatut_client: client\nprochaine_action: 2026-12-10\n---\n# Agence Lumio\n' });
  await page.getByRole('button', { name: 'Vérifier le coffre' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vérifier le coffre');
  await page.getByRole('region', { name: 'Statuts vides' }).getByLabel('Statut, Flou').selectOption('todo');
  await expect(page.getByRole('region', { name: 'Statuts vides' })).toHaveCount(0);
  await page.getByRole('region', { name: 'Échéances dépassées' }).getByLabel('Échéance, Vieux site').fill('2026-12-30');
  await page.getByRole('region', { name: 'Échéances dépassées' }).getByLabel('Prochaine action, Agence Lumio').fill('2026-12-18');
  await expect(page.getByRole('region', { name: 'Échéances dépassées' })).toHaveCount(0);
  const absents = page.getByRole('region', { name: 'Fichiers introuvables' });
  await expect(absents.getByRole('listitem')).toHaveCount(1);
  await expect(absents).toContainText('croquis.svg');
  await absents.getByRole('button', { name: 'Flou' }).click();
  await page.locator('.cm-line', { hasText: 'croquis' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Sans image.');
  await expect(page.locator('.enreg').first()).toHaveText('Enregistré');
  await aller(page, 'controle');
  await expect(absents).toHaveCount(0);
  await page.getByRole('region', { name: 'Liens cassés' }).getByRole('button', { name: 'Créer la note Absente' }).click();
  await expect(page.locator('.cm-content')).toBeVisible();
  await aller(page, 'controle');
  await expect(page.getByText('Tout est en ordre.')).toBeVisible();
  await synchroniser(page);
  expect(g.fichiers()['30 PROJECTS/Vieux site.md']).toContain('echeance: 2026-12-30');
  expect(g.fichiers()['30 PROJECTS/Flou.md']).toContain('statut_projet: todo');
  expect(g.fichiers()['50 CLIENTS/Agence Lumio/Agence Lumio.md']).toContain('prochaine_action: 2026-12-18');
});

test('les boutons d’un tableau ne se montrent que pendant l’édition', async ({ page, context }) => {
  await preparer(page, context);
  await aller(page, `note/${encodeURIComponent(PHOTO)}`);
  const barre = page.locator('.plus-tab');
  const haut = async () => (await barre.boundingBox())!.height;
  await expect(barre).toHaveCount(1);
  expect(await haut()).toBeLessThan(3);
  await page.getByRole('textbox', { name: 'Ligne 2, colonne 1' }).click();
  await expect.poll(haut).toBeGreaterThan(20);
  await page.getByRole('button', { name: 'Ajouter une ligne' }).click();
  await expect(page.getByRole('textbox', { name: 'Ligne 3, colonne 1' })).toBeFocused();
});

test('téléphone : première tâche visible, tableau en liste, kanban sur « En cours », menu devant le message', async ({ browser }) => {
  const ctx = await browser.newContext(TEL);
  const g = new FauxGitHub(COFFRE_BASE);
  await g.brancher(ctx);
  const page = await ctx.newPage();
  await relier(page, 'iPhone');
  await aller(page, 'jour');
  expect((await page.getByRole('checkbox').first().boundingBox())!.y).toBeLessThan(500);
  await aller(page, 'vue/projets');
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.getByLabel('Statut, Atelier photo').selectOption('done');
  await expect(page.locator('.tab-tel .ligne').last()).toContainText('Atelier photo');
  await page.getByRole('button', { name: 'Kanban', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Statut affiché' }).getByRole('button', { name: /En cours/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Changer le statut de Site vitrine' }).click();
  await page.getByRole('menuitem', { name: 'À faire' }).click();
  await expect(page.locator('#avis')).toBeVisible();
  await page.getByRole('group', { name: 'Statut affiché' }).getByRole('button', { name: /À faire/ }).click();
  await page.getByRole('button', { name: 'Changer le statut de Site vitrine' }).click();
  await expect(page.locator('#avis')).toBeVisible();
  const [avis, menu] = [(await page.locator('#avis').boundingBox())!, (await page.locator('#pop').boundingBox())!];
  expect(avis.y + avis.height).toBeLessThanOrEqual(menu.y);
  await page.keyboard.press('Escape');
  await aller(page, 'capture/tache');
  await page.getByLabel('Nouvelle tâche').fill('Relire le devis vendredi');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.locator('#avis')).toContainText('Tâche ajoutée');
  await synchroniser(page);
  expect(tout(g)).toContain('- [ ] Relire le devis [due:: 2026-12-18]');
  expect(g.fichiers()[PHOTO]).toContain('statut_projet: done');
  await ctx.close();
});
