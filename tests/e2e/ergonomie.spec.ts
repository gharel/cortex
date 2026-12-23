// Copie des notes, retour à la liste, graphe et aperçus sur téléphone, clé d'IA, tableau, dates et notes de version.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { ouvrir, relier, FauxGitHub } from './faux.ts';

test.use({ serviceWorkers: 'block' });
const aller = (p: Page, h: string) => p.evaluate((x) => (location.hash = x), h);
const TEL = { width: 390, height: 844 };
async function exemple(page: Page): Promise<void> {
  await ouvrir(page);
  await page.getByRole('button', { name: /Découvrir avec un exemple/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Aujourd’hui/ })).toBeVisible();
  await expect(page.getByText('Ces notes sont un exemple')).toBeVisible();
}
const avertit = (p: Page) => p.getByText('Tes notes ne sont que dans ce navigateur.');

test('sans synchro, une note à soi fait prévenir, et une copie se télécharge', async ({ page }) => {
  await page.setViewportSize(TEL);
  await ouvrir(page);
  await expect(page.getByText('elles ne sont que dans ce navigateur')).toBeVisible();
  await page.getByRole('button', { name: /Découvrir avec un exemple/ }).click();
  await expect(page.getByText('Ces notes sont un exemple')).toBeVisible();
  await expect(avertit(page)).toHaveCount(0);
  await aller(page, 'capture/texte');
  await page.getByLabel('Texte de la note').fill('Écrite ici\nEt nulle part ailleurs.');
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await aller(page, 'jour');
  await expect(avertit(page)).toBeVisible();
  const [copie] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger une copie' }).click()]);
  expect(copie.suggestedFilename()).toBe('notes-cortex-2026-12-16.zip');
  const o = await readFile(await copie.path());
  expect(o.includes('Et nulle part ailleurs.')).toBe(true);
  expect(o.includes('Projets/Formation IA générative.md')).toBe(true);
  await page.getByRole('button', { name: 'Activer la synchro' }).click();
  await expect(page).toHaveURL(/#synchro$/);
});
test('avec la synchro, aucun avertissement', async ({ page, context }) => {
  await new FauxGitHub({ 'A.md': '# A\n' }).brancher(context);
  await relier(page, 'PC');
  await aller(page, 'jour');
  await expect(page.getByRole('heading', { level: 1, name: /^Aujourd’hui/ })).toBeVisible();
  await expect(avertit(page)).toHaveCount(0);
});

test('téléphone : la flèche d’une note ramène à la liste d’où l’on vient', async ({ page }) => {
  await page.setViewportSize(TEL);
  await exemple(page);
  await aller(page, 'vue/projets');
  await page.getByRole('button', { name: 'Site vitrine', exact: true }).first().click();
  await expect(page.locator('.barre-note .retour')).toHaveText('Projets');
  // Passer par une autre note ne fait pas oublier la liste.
  await aller(page, `note/${encodeURIComponent('Clients/Agence Lumio/Agence Lumio.md')}`);
  await expect(page.getByLabel('Titre de la note')).toHaveText('Agence Lumio');
  await page.locator('.barre-note .retour').click();
  await expect(page).toHaveURL(/#vue\/projets$/);
  await aller(page, 'jour');
  await page.locator('[data-lien]').first().click();
  await page.getByRole('button', { name: 'Aujourd’hui' }).first().click();
  await expect(page).toHaveURL(/#jour$/);
});

test('les aperçus montrent des lignes entières', async ({ page }) => {
  await exemple(page);
  for (const [w, h] of [[320, 568], [390, 844], [768, 1024], [1280, 800]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await aller(page, 'notes');
    await expect(page.locator('.visuel .lignes').first()).toBeVisible();
    const coupes = await page.locator('.visuel .lignes').evaluateAll((l) => l.filter((e) => {
      const haut = parseFloat(getComputedStyle(e).lineHeight);
      const b = e.getBoundingClientRect();
      return Math.abs(b.height / haut - Math.round(b.height / haut)) > 0.06 || b.bottom > e.parentElement!.getBoundingClientRect().bottom;
    }).length);
    expect(coupes, `${w} px`).toBe(0);
  }
});

test('téléphone : le graphe tient au-dessus de la barre du bas, notes hors des boutons', async ({ browser }) => {
  // Au doigt, les filtres sont plus hauts.
  const page = await (await browser.newContext({ hasTouch: true, serviceWorkers: 'block', viewport: TEL })).newPage();
  await exemple(page);
  for (const [w, h] of [[390, 844], [375, 667], [320, 568]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await aller(page, 'jour');
    await aller(page, 'graphe');
    await expect(page.locator('#graphe g').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const zoom = r('.zoom');
      return {
        dessous: r('#graphe').bottom > r('.bas').top,
        petit: r('#graphe').height < 199,
        caches: [...document.querySelectorAll('#graphe .point')].filter((x) => x.getBoundingClientRect().right > zoom.left).length,
        large: document.documentElement.scrollWidth > innerWidth,
      };
    }), { message: `${w} × ${h}` }).toEqual({ dessous: false, petit: false, caches: 0, large: false });
  }
  await page.context().close();
});

test('la clé d’IA dit où la créer et ce qu’elle coûte', async ({ page, context }) => {
  await context.route('https://platform.claude.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'Clés' }));
  await ouvrir(page, '#reglages/ia');
  await page.locator('summary', { hasText: 'Claude' }).click();
  await expect(page.getByText('Payant à l’usage, à part d’un abonnement Claude.')).toBeVisible();
  const [onglet] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Créer une clé' }).first().click()]);
  expect(onglet.url()).toContain('https://platform.claude.com/');
});

test('le tableau des clients tient à 1 280 px, les filtres remplissent leur colonne', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await exemple(page);
  for (const v of ['clients', 'projets']) {
    await aller(page, `vue/${v}`);
    await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Tableau' }).click();
    expect(await page.locator('.vt').evaluate((e) => e.scrollWidth - e.clientWidth), v).toBeLessThanOrEqual(0);
  }
  for (const w of [768, 390, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    await aller(page, 'liste');
    const l = await page.locator('.filtres.quatre select').evaluateAll((x) => x.map((e) => e.getBoundingClientRect().width));
    const cadre = (await page.locator('.filtres.quatre').boundingBox())!.width;
    for (const x of l) expect(x, `${w} px`).toBeGreaterThan(cadre / 2 - 8);
  }
});

test('le premier jour du mois s’écrit 1er', async ({ page }) => {
  await exemple(page);
  await page.clock.setFixedTime(new Date('2027-01-01T09:00:00+11:00'));
  await page.reload();
  await expect(page.locator('.accroche .date')).toContainText(/vendredi 1er janvier\./i);
  await expect(page.locator('.semaine button').first()).toContainText('vendredi 1er janvier');
  await page.locator('.semaine button').first().click();
  await expect(page.locator('.ui-card .date')).toHaveText('vendredi 1er janvier');
});

test('les notes de version s’ouvrent depuis les réglages', async ({ page }) => {
  await ouvrir(page, '#reglages/version');
  const bouton = page.getByRole('button', { name: 'Notes de version' });
  // Au clavier : Safari ne donne pas le focus à un bouton touché.
  await bouton.focus();
  await page.keyboard.press('Enter');
  const d = page.getByRole('dialog', { name: 'Notes de version' });
  await expect(d.getByRole('heading', { name: /^Version 1\.5\.\d+$/ })).toBeVisible();
  await d.getByText('Version 1.4.0').click();
  await expect(d.getByText(/Connecte-toi avec GitHub/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
  await expect(bouton).toBeFocused();
});
