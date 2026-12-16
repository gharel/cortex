import { expect, test } from '@playwright/test';
import { COFFRE, FauxGitHub, ouvrir, relier, synchroniser } from './faux.ts';

const note = (c: string) => `note/${encodeURIComponent(c)}`;
const aller = (p: import('@playwright/test').Page, h: string) => p.evaluate((x) => (location.hash = x), h);

test('capture une note, la retrouve, la modifie et la garde au rechargement', async ({ page }) => {
  await ouvrir(page, '#capture/texte');
  await page.getByLabel('Texte de la note').fill('Idée : étagère\nEn kwila.');
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await page.getByRole('button', { name: 'Ouvrir' }).click();
  await expect(page.getByRole('heading', { name: 'Idée : étagère' })).toBeVisible();
  await page.getByRole('button', { name: 'Markdown' }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Ajout final');
  await page.getByRole('button', { name: 'Lecture' }).click();
  await expect(page.locator('.rendu')).toContainText('Ajout final');
  await page.reload();
  await expect(page.locator('.rendu')).toContainText('Ajout final');
  await aller(page, 'notes');
  await page.getByLabel('Chercher dans les notes').fill('etagere');
  await expect(page.locator('.arbre').getByRole('button', { name: /Idee etagere/ })).toBeVisible();
});

test('lit le coffre, suit les liens, n’exécute pas le HTML, coche une récurrence', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  const externes: string[] = [];
  page.on('request', (r) => void (r.url().includes('exemple.invalid') && externes.push(r.url())));
  await relier(page, 'PC');
  await aller(page, note('20 RESOURCES/Bois.md'));
  await expect(page.getByLabel('Liens et actions de la note').getByRole('button', { name: 'Terrasse' })).toBeVisible();
  await expect(page.locator('.lien.absent')).toHaveText('Absente');
  expect(await page.evaluate(() => (window as { pirate?: number }).pirate)).toBeUndefined();
  expect(externes).toEqual([]);
  await page.locator('.rendu').getByRole('button', { name: 'Huiler' }).click();
  await expect(page.locator('.rendu')).toContainText('Une fois par an');
  await aller(page, note('30 PROJECTS/Terrasse.md'));
  await page.getByRole('checkbox', { name: /Arroser/ }).first().click();
  await expect(page.locator('.rendu')).toContainText('vendredi 18 décembre');
  await synchroniser(page);
  expect(g.fichiers()['30 PROJECTS/Terrasse.md']).toContain('- [ ] Arroser [due:: 2026-12-18] [repeat:: every 2 days]\n- [x] Arroser [due:: 2026-12-16] [repeat:: every 2 days] [completion:: 2026-12-16]');
  expect(g.fichiers()['.obsidian/app.json']).toBe('{}');
});

test('deux appareils : fusion, puis conflit gardé en double', async ({ browser }) => {
  const g = new FauxGitHub(COFFRE);
  const [a, b] = await Promise.all([browser.newContext(), browser.newContext()]);
  await Promise.all([g.brancher(a), g.brancher(b)]);
  const [pc, tel] = await Promise.all([a.newPage(), b.newPage()]);
  await relier(pc, 'PC');
  await relier(tel, 'iPhone');
  const ecrire = async (p: typeof pc, c: string, touche: string, t: string) => {
    await aller(p, note(c));
    await p.getByRole('button', { name: 'Markdown' }).click();
    await p.locator('.cm-content').click();
    await p.keyboard.press(touche);
    await p.keyboard.type(t);
  };
  await ecrire(pc, '20 RESOURCES/Bois.md', 'Control+End', 'Fin PC');
  await ecrire(tel, '20 RESOURCES/Bois.md', 'Control+Home', 'Début tel ');
  await synchroniser(pc);
  await synchroniser(tel);
  const t = g.fichiers()['20 RESOURCES/Bois.md']!;
  expect(t).toContain('Fin PC');
  expect(t).toContain('Début tel ');
  await ecrire(pc, '20 RESOURCES/Huiler.md', 'Control+Home', 'PC ');
  await ecrire(tel, '20 RESOURCES/Huiler.md', 'Control+Home', 'TEL ');
  await synchroniser(pc);
  await synchroniser(tel);
  await expect(tel.locator('#avis')).toContainText('les deux versions sont gardées');
  const f = g.fichiers();
  const copie = Object.keys(f).find((c) => c.includes('conflit, iPhone'))!;
  expect(f['20 RESOURCES/Huiler.md']).toContain('PC # Huiler');
  expect(f[copie]).toContain('TEL # Huiler');
  await a.close();
  await b.close();
});

test('refuse un mauvais jeton avec un message clair', async ({ page, context }) => {
  await new FauxGitHub(COFFRE).brancher(context);
  await ouvrir(page, '#reglages', { depot: 'moi/notes' });
  await page.getByLabel('Jeton GitHub').fill('mauvais');
  await page.getByLabel('Jeton GitHub').press('Enter');
  await expect(page.getByText('GitHub refuse le jeton : il est faux ou expiré.').first()).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('mauvais');
});

test('déplace une note et met à jour les liens', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  await relier(page, 'PC');
  await aller(page, note('20 RESOURCES/Bois.md'));
  await page.getByRole('button', { name: 'Renommer ou déplacer' }).click();
  await page.getByLabel('Nom du fichier').fill('Essences');
  await page.getByRole('button', { name: 'Déplacer', exact: true }).click();
  await expect(page.locator('.chemin')).toHaveText('20 RESOURCES / Essences.md');
  await synchroniser(page);
  const f = g.fichiers();
  expect(f['20 RESOURCES/Bois.md']).toBeUndefined();
  expect(f['30 PROJECTS/Terrasse.md']).toContain('[[Essences|choisi ici]]');
  expect(f['30 PROJECTS/Terrasse.md']).toContain('client: "[[Essences]]"');
});

test('capture voix, dessin, photo et lien avec leurs fichiers', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  await relier(page, 'iPhone');
  await aller(page, 'capture/voix');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await expect(page.locator('#avis')).toContainText('10 INBOX');
  await aller(page, 'capture/dessin');
  const b = (await page.locator('#toile').boundingBox())!;
  await page.mouse.move(b.x + 40, b.y + 40);
  await page.mouse.down();
  await page.mouse.move(b.x + 140, b.y + 90, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await expect(page.locator('#toile path')).toHaveCount(0);
  await aller(page, 'capture/photo');
  await page.locator('input[type=file]').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await expect(page.locator('.depot img')).toHaveCount(0);
  await aller(page, 'capture/lien');
  await page.getByLabel('Adresse de la page').fill('https://exemple.nc/guide');
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await expect(page.getByLabel('Adresse de la page')).toHaveValue('');
  await synchroniser(page);
  const f = g.fichiers();
  expect(Object.keys(f).filter((c) => /10 INBOX\/.*\.(m4a|webm|svg|jpg)$/.test(c))).toHaveLength(3);
  const voix = Object.entries(f).find(([c]) => /Note vocale.*\.md$/.test(c))![1];
  expect(voix).toMatch(/transcription: attente[\s\S]*!\[\[Note vocale .*\.(m4a|webm)\]\]/);
  expect(f['10 INBOX/exemple.nc.md']).toContain('<https://exemple.nc/guide>');
});

test('marche hors ligne et envoie au retour du réseau', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  await relier(page, 'iPhone');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  await aller(page, 'capture/texte');
  await page.getByLabel('Texte de la note').fill('Écrite hors ligne');
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await expect(page.locator('#avis')).toContainText('Note enregistrée');
  await context.setOffline(false);
  await expect.poll(() => Object.keys(g.fichiers()), { timeout: 15000 }).toContain('10 INBOX/Ecrite hors ligne.md');
});

test('ajoute une tâche avec rappel et notifie à l’heure', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  await page.addInitScript(() => {
    const l: string[] = [];
    Object.assign(window, { vues: l });
    ServiceWorkerRegistration.prototype.showNotification = async (t: string) => void l.push(t);
    Object.assign(window, { Notification: class { static permission = 'granted'; static requestPermission(): Promise<string> { return Promise.resolve('granted'); } constructor(t: string) { l.push(t); } } });
  });
  await ouvrir(page, '#jour', { rappels: true });
  await page.getByLabel('Nouvelle tâche').fill('Appeler le garage');
  await page.getByLabel('Rappel à').fill('09:10');
  await page.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByText('aujourd’hui, 09 h 10')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { vues: string[] }).vues), { timeout: 30000 }).toEqual(['Appeler le garage']);
});
