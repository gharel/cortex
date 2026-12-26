// Premier lancement, versions, synchro guidée, vues personnelles et écrans du téléphone.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { COFFRE_BASE, FauxGitHub, ouvrir, relier, synchroniser } from './faux.ts';

test.use({ serviceWorkers: 'block' });
const aller = (p: Page, h: string) => p.evaluate((x) => (location.hash = x), h);
const PHOTO = '30 PROJECTS/Atelier photo.md';
const TEL = { viewport: { width: 390, height: 800 }, hasTouch: true, serviceWorkers: 'block' as const };
const enregistre = (p: Page) => expect(p.locator('.enreg').first()).toHaveText('Enregistré');
async function preparer(page: Page, context: BrowserContext, f: Record<string, string> = COFFRE_BASE): Promise<FauxGitHub> {
  const g = new FauxGitHub(f);
  await g.brancher(context);
  await relier(page, 'PC');
  return g;
}
async function ajouterA(p: Page, c: string, ligne: string, t: string): Promise<void> {
  await aller(p, `note/${encodeURIComponent(c)}`);
  await p.locator('.cm-line', { hasText: ligne }).click();
  await p.keyboard.press('End');
  await p.keyboard.type(t);
}

test('premier lancement : l’exemple s’ajoute, puis se retire en gardant ce qui a été modifié', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: /Découvrir avec un exemple/ }).click();
  await expect(page.locator('#avis')).toContainText('dix notes');
  await expect(page.getByText('Finir le support du jour 2')).toBeVisible();
  await aller(page, 'vue/projets');
  await expect(page.getByRole('row')).toHaveCount(4);
  await ajouterA(page, 'Projets/Site vitrine.md', 'Refaire la page', ' À moi.');
  await enregistre(page);
  await aller(page, 'jour');
  await page.getByRole('button', { name: 'Retirer l’exemple' }).click();
  await page.getByRole('button', { name: 'Garder ma note modifiée' }).click();
  await expect(page.locator('#avis')).toContainText('Exemple retiré.');
  await expect(page.getByRole('button', { name: 'Retirer l’exemple' })).toHaveCount(0);
  await page.reload();
  await aller(page, `note/${encodeURIComponent('Projets/Site vitrine.md')}`);
  await expect(page.locator('.cm-content')).toContainText('À moi.');
  await aller(page, 'corbeille');
  await expect(page.getByRole('button', { name: /^Restaurer / })).toHaveCount(13);
});

test('premier lancement : structure prête, avec ses dossiers même vides', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: /Partir d’une structure prête/ }).click();
  await expect(page.locator('#avis')).toContainText('Structure créée : sept dossiers');
  await aller(page, 'reglages/notes');
  await expect(page.getByText('0 note et 4 modèles')).toBeVisible();
  await aller(page, 'notes');
  for (const d of ['À trier', 'Projets', 'Clients', 'Ressources', 'Archives', 'Journal', 'Modèles']) await expect(page.getByRole('navigation', { name: 'Dossiers' }).first().getByRole('button', { name: new RegExp(`^${d}`) })).toBeVisible();
});

test('les derniers mots tapés avant de fermer ne sont pas perdus', async ({ page, context }) => {
  const g = await preparer(page, context);
  await ajouterA(page, PHOTO, 'Fin du texte.', ' Mots de la dernière seconde.');
  await page.reload();
  await expect(page.locator('.cm-content')).toContainText('Mots de la dernière seconde.');
  await synchroniser(page);
  expect(g.fichiers()[PHOTO]).toContain('Fin du texte. Mots de la dernière seconde.');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cortex:brouillon')))).toEqual([]);
});

test('versions : comparer, reprendre un passage, restaurer, revenir, nommer', async ({ page, context }) => {
  const g = await preparer(page, context);
  await aller(page, `note/${encodeURIComponent(PHOTO)}`);
  await page.locator('.cm-line', { hasText: 'Fin du texte.' }).click({ clickCount: 3 });
  await page.keyboard.type('Une autre fin.');
  await page.getByLabel('Statut, Atelier photo').selectOption({ label: 'En cours' });
  await enregistre(page);
  await synchroniser(page);
  const voulu = g.fichiers()[PHOTO]!;
  expect(voulu).toContain('Une autre fin.');
  await page.getByRole('button', { name: 'Versions' }).first().click();
  const v = page.getByRole('article');
  await page.getByRole('complementary', { name: 'Versions' }).getByRole('button', { name: /création/ }).click();
  await expect(v.locator('del', { hasText: 'Fin du texte.' }).first()).toBeVisible();
  await expect(v.locator('ins', { hasText: 'Une autre fin.' }).first()).toBeVisible();
  await expect(v).toContainText('Statut : À faire En cours');
  await v.getByRole('button', { name: 'Reprendre ce passage' }).click();
  await expect(page.locator('#avis')).toContainText('Passage repris');
  await synchroniser(page);
  expect(g.fichiers()[PHOTO]).toBe(voulu.replace('Une autre fin.', 'Fin du texte.'));
  await page.getByRole('button', { name: 'Garder cette version' }).click();
  await page.getByLabel('Nom de la version').fill('Envoyée');
  await page.getByRole('dialog').getByRole('button', { name: 'Garder' }).click();
  await expect(page.getByRole('complementary', { name: 'Versions' })).toContainText('Envoyée');
  await page.getByRole('complementary', { name: 'Versions' }).getByRole('button', { name: /création/ }).click();
  await v.getByRole('button', { name: 'Restaurer' }).click();
  await expect(page.locator('#avis')).toContainText('restaurée');
  await expect(page.getByLabel('Statut, Atelier photo')).toHaveValue('todo');
  await page.locator('#avis').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByLabel('Statut, Atelier photo')).toHaveValue('in-progress');
  await synchroniser(page);
  const f = g.fichiers();
  expect(f[PHOTO]).toContain('statut_projet: in-progress');
  expect(Object.entries(f).filter(([c, t]) => c.startsWith('.cortex/versions/') && t.includes('Envoyée'))).toHaveLength(1);
});

test('synchro guidée : dépôt vide préparé, mauvaise clé refusée, dépôt choisi s’il y en a plusieurs', async ({ page, context }) => {
  const g = new FauxGitHub({});
  g.vide = true;
  g.depots = [{ full_name: 'moi/autre', private: true }, { full_name: 'moi/notes', private: true }, { full_name: 'moi/public', private: false }];
  await g.brancher(context);
  await ouvrir(page);
  await page.getByRole('button', { name: /Partir d’une structure prête/ }).click();
  await expect(page.locator('#avis')).toContainText('Structure créée');
  await aller(page, 'synchro');
  for (const n of [1, 2]) {
    await expect(page.locator('[aria-current=step]')).toContainText(n === 1 ? 'Crée un dépôt privé' : 'Crée une clé d’accès');
    await page.getByRole('button', { name: 'C’est fait' }).click();
  }
  await page.reload();
  const cle = page.getByLabel('Clé d’accès GitHub');
  await cle.fill('mauvaise');
  await cle.press('Enter');
  await expect(page.getByRole('alert')).toContainText('GitHub refuse la clé');
  await cle.fill('bon-jeton');
  await cle.press('Enter');
  await expect(page.getByLabel('Dépôt de tes notes')).toBeVisible();
  await page.getByLabel('Dépôt de tes notes').selectOption('moi/notes');
  await page.getByRole('button', { name: 'Vérifier et synchroniser' }).click();
  await expect(page.getByRole('heading', { name: /^Aujourd’hui/, level: 1 })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => Object.keys(g.fichiers())).toContain('Modèles/Projet.md');
  expect(g.fichiers()['README.md']).toContain('# Mes notes');
});

test('une vue se crée pour tout type de note, se règle et se retire avec retour', async ({ page, context }) => {
  const g = await preparer(page, context);
  const menu = page.getByRole('navigation', { name: 'Vues' }).first();
  await expect(menu.getByRole('button', { name: 'Journal' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Nouvelle vue' }).first().click();
  await page.getByLabel('Type de note').selectOption('journal');
  await page.getByRole('dialog').getByLabel('Nom').fill('Carnet');
  await page.getByRole('button', { name: 'Créer la vue' }).click();
  await expect(page.getByRole('heading', { name: 'Carnet' })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(2);
  await synchroniser(page);
  expect(g.fichiers()['.cortex/vues.json']).toContain('Carnet');
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  await page.getByRole('button', { name: 'Retirer la vue' }).click();
  await expect(menu.getByRole('button', { name: 'Carnet' })).toHaveCount(0);
  await page.locator('#avis').getByRole('button', { name: 'Annuler' }).click();
  await expect(menu.getByRole('button', { name: 'Carnet' })).toBeVisible();
});

test('la note d’un client montre ses projets, et un nouveau projet porte son nom', async ({ page, context }) => {
  const g = await preparer(page, context);
  await aller(page, `note/${encodeURIComponent('50 CLIENTS/Agence Lumio/Agence Lumio.md')}`);
  const projets = page.getByRole('region', { name: 'Projets liés' });
  await expect(projets).toContainText('Atelier photo');
  await expect(projets).toContainText('À faire');
  await projets.getByRole('button', { name: 'Nouveau projet' }).click();
  const d = page.getByRole('dialog', { name: 'Nouveau projet' });
  await expect(d.getByText(/^Modèle/)).toHaveCount(0);
  await d.getByLabel('Titre').fill('Affiche');
  await d.getByRole('button', { name: 'Créer' }).click();
  await expect(page.getByLabel('Client, Affiche')).toHaveValue('Agence Lumio');
  await synchroniser(page);
  expect(g.fichiers()['30 PROJECTS/Affiche.md']).toContain('client: "[[Agence Lumio]]"');
});

test('calendrier : tâches montrées, date donnée depuis « Sans date »', async ({ page, context }) => {
  const g = await preparer(page, context, { ...COFFRE_BASE, '30 PROJECTS/Sans.md': '---\ntype: projet\nstatut_projet: todo\necheance:\n---\n# Sans\n' });
  await aller(page, 'vue/projets');
  await page.getByRole('button', { name: 'Calendrier', exact: true }).click();
  // Montrées d'office, masquées à la demande.
  await expect(page.locator('.cal .tc', { hasText: 'Commander les lames' })).toBeVisible();
  await page.getByLabel('Montrer les tâches').uncheck();
  await expect(page.locator('.cal .tc')).toHaveCount(0);
  await page.getByRole('region', { name: 'Sans date' }).getByLabel('Échéance, Sans').fill('2026-12-22');
  await expect(page.locator('.cal').getByRole('button', { name: 'Sans', exact: true })).toBeVisible();
  await synchroniser(page);
  expect(g.fichiers()['30 PROJECTS/Sans.md']).toContain('echeance: 2026-12-22');
});

test('graphe : la légende et le dossier filtrent', async ({ page, context }) => {
  await preparer(page, context);
  await aller(page, 'graphe');
  const points = page.locator('svg a, svg [role=button], svg g[tabindex]');
  const clients = page.getByRole('group', { name: 'Types affichés' }).getByRole('button', { name: 'Clients' });
  await expect.poll(() => points.count()).toBeGreaterThan(3);
  const avant = await points.count();
  await clients.click();
  await expect(points).not.toHaveCount(avant);
  await clients.click();
  await page.getByLabel('Filtrer par dossier').selectOption('20 RESOURCES');
  await expect(points).toHaveCount(2);
});

test('assistant sans IA : pas de liste d’automatisations, un seul chemin pour en régler une', async ({ page, context }) => {
  await preparer(page, context);
  await aller(page, 'assistant');
  await expect(page.getByRole('heading', { name: 'Automatisations' })).toHaveCount(0);
  await expect(page.locator('main .ui-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Ajouter une clé' }).click();
  await expect(page).toHaveURL(/reglages\/ia/);
});

test('téléphone : kanban par statut, propriétés résumées, onglets absents', async ({ browser }) => {
  const ctx = await browser.newContext(TEL);
  const g = new FauxGitHub(COFFRE_BASE);
  await g.brancher(ctx);
  const page = await ctx.newPage();
  await relier(page, 'iPhone');
  await aller(page, 'vue/projets');
  await page.getByRole('button', { name: 'Kanban', exact: true }).click();
  await page.getByRole('group', { name: 'Statut affiché' }).getByRole('button', { name: /À faire/ }).click();
  await page.getByRole('button', { name: 'Changer le statut de Atelier photo' }).click();
  await page.getByRole('menuitem', { name: 'Terminé' }).click();
  await expect(page.getByRole('group', { name: 'Statut affiché' }).getByRole('button', { name: /Terminé/ })).toContainText('1');
  await aller(page, `note/${encodeURIComponent(PHOTO)}`);
  await expect(page.getByLabel('Statut, Atelier photo')).toHaveCount(0);
  await page.getByRole('button', { name: /^Propriétés : Terminé/ }).click();
  await expect(page.getByLabel('Statut, Atelier photo')).toBeVisible();
  await synchroniser(page);
  expect(g.fichiers()[PHOTO]).toContain('statut_projet: done');
  await ctx.close();
});

test('Aujourd’hui : le bandeau compte les tâches, la semaine montre celles du jour choisi', async ({ page, context }) => {
  await preparer(page, context, {
    '10 INBOX/Idée.md': '# Idée\n',
    '30 PROJECTS/Plan.md': '---\ntype: projet\nstatut_projet: todo\n---\n# Plan\n\n- [ ] Relire [due:: 2026-12-16]\n- [ ] Oubliée [due:: 2026-12-14]\n- [ ] Envoyer [due:: 2026-12-18]\n- [x] Hier [due:: 2026-12-15] [completion:: 2026-12-15]\n- [x] Déjà [completion:: 2026-12-16]\n',
  });
  await aller(page, 'jour');
  const bandeau = page.locator('.accroche');
  await expect(bandeau).toContainText('2 tâches t’attendent');
  await expect(bandeau).toContainText('1 faite sur 3');
  await page.getByRole('checkbox', { name: 'Terminer : Relire' }).click();
  await expect(bandeau).toContainText('Une tâche t’attend');
  await expect(bandeau).toContainText('2 faites sur 3');
  const semaine = page.getByRole('group', { name: 'Jours à venir' });
  await semaine.getByRole('button', { name: 'vendredi 18 décembre, 1 tâche' }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: 'Terminer : Envoyer' })).toBeVisible();
  await semaine.getByRole('button', { name: 'samedi 19 décembre, aucune tâche' }).click();
  await expect(page.getByText('Rien de prévu ce jour-là.')).toBeVisible();
  await page.getByRole('button', { name: 'Toutes les tâches' }).click();
  await expect(page.getByRole('checkbox', { name: 'Terminer : Oubliée' })).toBeVisible();
  // Ce qui est coché reste à portée, et se rouvre.
  await page.getByRole('button', { name: /^Déjà faites/ }).click();
  await page.getByRole('checkbox', { name: 'Rouvrir : Relire' }).click();
  await expect(bandeau).toContainText('1 faite sur 3');
  await page.getByRole('button', { name: 'Sept jours après' }).click();
  await expect(semaine.getByRole('button', { name: 'mercredi 23 décembre, aucune tâche' })).toBeVisible();
});

test('la couleur suit le statut et le type de la note', async ({ page, context }) => {
  await preparer(page, context);
  await aller(page, `note/${encodeURIComponent(PHOTO)}`);
  await expect(page.locator('.couverture')).toHaveAttribute('data-t', 'projet');
  const statut = page.getByLabel('Statut, Atelier photo');
  await expect(statut).toHaveAttribute('data-t', 'afaire');
  await statut.selectOption('done');
  await expect(statut).toHaveAttribute('data-t', 'fini');
  await aller(page, 'note/AGENTS.md');
  await expect(page.locator('.titre')).toBeVisible();
  await expect(page.locator('.couverture')).toHaveCount(0);
});
