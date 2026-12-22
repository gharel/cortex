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
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Ajout final');
  await page.getByRole('button', { name: 'Lire', exact: true }).click();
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
    await p.getByRole('button', { name: 'Modifier', exact: true }).click();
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

test('refuse une mauvaise clé avec un message clair', async ({ page, context }) => {
  await new FauxGitHub(COFFRE).brancher(context);
  await ouvrir(page, '#reglages/notes', { depot: 'moi/notes' });
  await page.getByLabel('Clé d’accès GitHub').fill('mauvais');
  await page.getByLabel('Clé d’accès GitHub').press('Enter');
  await expect(page.getByText('GitHub refuse la clé : elle est fausse ou expirée.').first()).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('mauvais');
});

test('déplace une note et met à jour les liens', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  await relier(page, 'PC');
  await aller(page, note('20 RESOURCES/Bois.md'));
  await page.getByRole('button', { name: 'Renommer ou déplacer' }).click();
  await page.getByLabel('Nom', { exact: true }).fill('Essences');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.locator('.chemin')).toHaveText('20 RESOURCES / Essences');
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
  await expect(page.locator('#avis')).toContainText('À trier');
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
  await expect(page.getByRole('heading', { name: 'Notes et synchro' })).toBeVisible();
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

test('une tâche sans date reste visible, se reporte, se modifie et se supprime avec retour', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  await relier(page, 'PC');
  await aller(page, 'jour');
  await page.getByLabel('Nouvelle tâche').fill('Acheter des vis');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.locator('#avis')).toContainText('Tâche ajoutée, sans date.');
  const sansDate = page.locator('.groupe', { has: page.getByRole('heading', { name: /Sans date/ }) });
  await expect(sansDate).toContainText('Acheter des vis');
  await sansDate.getByRole('button', { name: 'Modifier : Acheter des vis' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Demain' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(sansDate).toHaveCount(0);
  await page.getByRole('button', { name: 'Modifier : Arroser' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Lundi prochain' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('button', { name: 'Modifier : Commander les lames' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer la tâche' }).click();
  await expect(page.getByRole('button', { name: 'Modifier : Commander les lames' })).toHaveCount(0);
  await page.locator('#avis').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('button', { name: 'Modifier : Commander les lames' })).toBeVisible();
  await synchroniser(page);
  const f = g.fichiers();
  expect(Object.values(f).join('\n')).toContain('- [ ] Acheter des vis [due:: 2026-12-17]');
  expect(f['30 PROJECTS/Terrasse.md']).toContain('- [ ] Arroser [due:: 2026-12-21] [repeat:: every 2 days]');
});

test('barre de mise en forme, suppression annulable, nouvelle note dans le dossier courant', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  await relier(page, 'PC');
  await aller(page, note('20 RESOURCES/Huiler.md'));
  await expect(page.getByRole('button', { name: 'Modifier', exact: true })).toBeVisible();
  await page.keyboard.press('Control+e');
  await expect(page.locator('.cm-content')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Poncer');
  await page.getByRole('button', { name: 'Tâche', exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' puis ');
  await page.getByRole('button', { name: 'Gras' }).click();
  await page.keyboard.type('huiler');
  await page.getByRole('button', { name: 'Lire', exact: true }).click();
  await expect(page.locator('.rendu strong')).toHaveText('huiler');
  await expect(page.locator('.rendu').getByRole('checkbox')).toHaveCount(1);
  await page.getByLabel('Liens et actions de la note').getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await page.locator('#avis').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator('.arbre').getByRole('button', { name: 'Huiler' })).toBeVisible();
  await aller(page, note('20 RESOURCES/Bois.md'));
  await expect(page.locator('.chemin')).toHaveText('20 RESOURCES / Bois');
  await page.keyboard.press('Alt+n');
  await expect(page.getByRole('combobox', { name: 'Dossier' })).toHaveValue('20 RESOURCES');
  await page.getByLabel('Nom', { exact: true }).fill('Chêne');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page.locator('.cm-content')).toBeFocused();
  await synchroniser(page);
  const f = g.fichiers();
  expect(f['20 RESOURCES/Huiler.md']).toContain('- [ ] Poncer puis **huiler**');
  expect(Object.keys(f).some((c) => /^20 RESOURCES\/Ch.ne\.md$/.test(c))).toBe(true);
});

test('la recherche montre le passage, et la liste garde sa place au retour', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true });
  const g = new FauxGitHub({ ...COFFRE, ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`40 DIVERS/Fiche ${i + 1}.md`, `# Fiche ${i + 1}\n\nTexte.\n`])) });
  await g.brancher(ctx);
  const page = await ctx.newPage();
  await relier(page, 'iPhone');
  await aller(page, 'notes');
  await page.getByRole('button', { name: 'Fiche 38', exact: true }).scrollIntoViewIfNeeded();
  const avant = await page.evaluate(() => scrollY);
  expect(avant).toBeGreaterThan(500);
  await page.getByRole('button', { name: 'Fiche 38', exact: true }).click();
  await expect(page.locator('.rendu')).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.getByRole('button', { name: 'Actions de la note' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Supprimer' })).toBeInViewport();
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
  await page.goBack();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(avant);
  await page.getByLabel('Chercher dans les notes').fill('termites');
  await expect(page.locator('.extrait mark')).toHaveText('termites');
  await ctx.close();
});
