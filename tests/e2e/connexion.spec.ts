// « Se connecter avec GitHub » : code, dépôt, arrivée des notes, renouvellement et déconnexion, avec un faux relais.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { brancherConnexion, COFFRE_BASE, FauxGitHub, jetonNeuf, ouvrir, synchroniser } from './faux.ts';

test.use({ serviceWorkers: 'block' });
const aller = (p: Page, h: string) => p.evaluate((x) => (location.hash = x), h);
const titre = (p: Page, t: string | RegExp) => expect(p.getByRole('heading', { level: 1, name: t })).toBeVisible({ timeout: 15_000 });
const jourVu = (p: Page) => titre(p, /^Aujourd’hui/);
async function preparer(ctx: BrowserContext, fichiers: Record<string, string> = COFFRE_BASE): Promise<FauxGitHub> {
  const g = new FauxGitHub(fichiers);
  g.ouverts = [{ full_name: 'moi/notes', private: true }];
  await g.brancher(ctx);
  await brancherConnexion(ctx, g);
  return g;
}
async function demanderCode(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Se connecter avec GitHub' }).click();
  await expect(page.getByText('WDJB-MJHT')).toBeVisible();
  const [onglet] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Copier et ouvrir GitHub' }).click()]);
  expect(onglet.url()).toBe('https://github.com/login/device');
  await onglet.close();
}
/** Va jusqu'à la synchro faite. */
async function connecter(page: Page, g: FauxGitHub, jeton = 'ghu_un', duree = 28_800): Promise<void> {
  await demanderCode(page);
  g.reponses = [jetonNeuf(g, jeton, duree)];
  await titre(page, 'Tout est prêt');
  await page.getByRole('button', { name: 'Récupérer mes notes' }).click();
  await jourVu(page);
}

test('du premier lancement aux notes : code, dépôt à autoriser, puis tout arrive', async ({ page, context }) => {
  const g = await preparer(context);
  g.ouverts = [];
  await ouvrir(page, '', {}, true);
  await page.getByRole('button', { name: /Reprendre mes notes/ }).click();
  await titre(page, 'Retrouve tes notes partout');
  await demanderCode(page);
  await expect(page.getByRole('status').filter({ hasText: 'En attente de ton accord' })).toBeVisible();
  g.reponses = [jetonNeuf(g, 'ghu_un')];
  await titre(page, 'Quel dépôt Cortex peut-il ouvrir ?');
  const [onglet] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: /J’ai déjà un dépôt/ }).click()]);
  expect(onglet.url()).toBe('https://github.com/apps/cortex-essai/installations/new');
  await onglet.close();
  g.ouverts = [{ full_name: 'moi/public', private: false }];
  await expect(page.getByRole('alert')).toContainText('est public', { timeout: 15_000 });
  g.ouverts.push({ full_name: 'moi/notes', private: true });
  await titre(page, 'Tout est prêt');
  await expect(page.getByText('Compte GitHub : moi.')).toBeVisible();
  await page.getByRole('button', { name: 'Récupérer mes notes' }).click();
  await jourVu(page);
  await expect(page.locator('#avis')).toContainText(/Synchro activée : \d+ notes/);
  await aller(page, 'reglages/notes');
  await expect(page.locator('.compte')).toContainText('moi/notes');
  // Aucun jeton lisible dans le stockage simple.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('ghu_');
});

test('l’attente reprend après une fermeture ; un code périmé ou refusé se redemande', async ({ page, context }) => {
  const g = await preparer(context);
  await ouvrir(page, '#synchro', {}, true);
  await demanderCode(page);
  await page.reload();
  await expect(page.getByText('En attente de ton accord')).toBeVisible();
  g.reponses = [{ error: 'access_denied' }];
  await titre(page, 'Tu as refusé l’accès');
  g.reponses = [{ error: 'expired_token' }];
  await page.getByRole('button', { name: 'Obtenir un nouveau code' }).click();
  await titre(page, 'Le code n’est plus valable');
  g.reponses = [{ error: 'authorization_pending' }];
  await page.getByRole('button', { name: 'Obtenir un nouveau code' }).click();
  await titre(page, 'Donne ton accord sur GitHub');
  await page.getByRole('button', { name: 'Annuler' }).click();
  await titre(page, 'Retrouve tes notes partout');
  await page.reload();
  await titre(page, 'Retrouve tes notes partout');
});

test('relais muet : le dire, réessayer, ou passer par une clé', async ({ page, context }) => {
  await preparer(context);
  await context.route('https://essai.workers.dev/**', (r) => r.abort());
  await ouvrir(page, '#synchro', {}, true);
  await page.getByRole('button', { name: 'Se connecter avec GitHub' }).click();
  await titre(page, 'Connexion impossible pour le moment');
  await page.getByRole('button', { name: 'Utiliser une clé d’accès' }).click();
  await expect(page.locator('[aria-current=step]')).toContainText('Crée un dépôt privé');
});

test('les notes d’exemple se retirent et ne partent pas dans le dépôt', async ({ page, context }) => {
  const g = await preparer(context);
  await ouvrir(page, '', {}, true);
  await page.getByRole('button', { name: /exemple/i }).first().click();
  await expect(page.locator('#avis')).toBeVisible();
  await aller(page, 'synchro');
  await demanderCode(page);
  g.reponses = [jetonNeuf(g, 'ghu_un')];
  await titre(page, 'Tout est prêt');
  await expect(page.getByRole('radio', { name: /Les retirer/ })).toBeChecked();
  const avant = Object.keys(g.fichiers()).sort();
  await page.getByRole('button', { name: 'Récupérer mes notes' }).click();
  await jourVu(page);
  expect(Object.keys(g.fichiers()).filter((c) => !c.startsWith('.cortex/')).sort()).toEqual(avant);
  await aller(page, 'liste');
  await expect(page.getByText('Atelier photo').filter({ visible: true }).first()).toBeVisible();
});

test('le jeton se renouvelle seul, puis Cortex demande de se reconnecter quand GitHub refuse', async ({ page, context }) => {
  const g = await preparer(context);
  await ouvrir(page, '#synchro', {}, true);
  await connecter(page, g, 'ghu_un', 60);
  // Moins de dix minutes : remplacé dès la synchro suivante, une seule fois.
  g.reponses = [jetonNeuf(g, 'ghu_deux')];
  g.relais = [];
  g.valides.delete('ghu_un');
  await synchroniser(page);
  expect(g.relais.map((r) => r.corps['refresh_token'])).toEqual(['suite-ghu_un']);
  // Refusé avant son terme : remplacé une fois.
  g.valides.delete('ghu_deux');
  g.reponses = [jetonNeuf(g, 'ghu_trois')];
  await synchroniser(page);
  await expect(page.getByText(/Synchronisé à/).filter({ visible: true }).first()).toBeVisible();
  g.valides.delete('ghu_trois');
  g.reponses = [{ error: 'incorrect_client_credentials' }];
  await aller(page, 'reglages/notes');
  await page.getByRole('button', { name: 'Synchroniser', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('GitHub demande de te reconnecter');
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await demanderCode(page);
  g.reponses = [jetonNeuf(g, 'ghu_quatre')];
  await expect(page.locator('.compte')).toContainText('moi/notes', { timeout: 15_000 });
});

test('changer de dépôt ajoute les notes au nouveau, sans en perdre ni en supprimer', async ({ page, context }) => {
  const g = await preparer(context);
  const autre = new FauxGitHub({ 'Ailleurs.md': '# Ailleurs\n' });
  g.autres.set('moi/autre', autre);
  await ouvrir(page, '#synchro', {}, true);
  await connecter(page, g);
  const avant = g.fichiers();
  g.ouverts.push({ full_name: 'moi/autre', private: true });
  await aller(page, 'reglages/notes');
  await page.getByRole('button', { name: 'Changer de dépôt' }).click();
  await titre(page, 'Tout est prêt');
  await page.getByLabel('Dépôt de tes notes').selectOption('moi/autre');
  await expect(page.getByText(/notes de cet appareil seront ajoutées/)).toBeVisible();
  await page.getByRole('button', { name: 'Récupérer mes notes' }).click();
  await jourVu(page);
  await expect.poll(() => Object.keys(autre.fichiers())).toEqual(expect.arrayContaining(['Ailleurs.md', ...Object.keys(avant).filter((c) => c.endsWith('.md'))]));
  expect(g.fichiers()).toEqual(avant);
  await aller(page, 'corbeille');
  await expect(page.getByText(/corbeille est vide/i)).toBeVisible();
});

test('se déconnecter garde les notes et oublie l’accès', async ({ page, context }) => {
  const g = await preparer(context);
  await ouvrir(page, '#synchro', {}, true);
  await connecter(page, g);
  await aller(page, 'reglages/notes');
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await page.getByRole('group', { name: 'Se déconnecter de GitHub' }).getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByRole('button', { name: 'Se connecter avec GitHub' })).toBeVisible();
  g.jetons = [];
  await page.reload();
  await expect(page.getByRole('button', { name: 'Se connecter avec GitHub' })).toBeVisible();
  await aller(page, 'liste');
  await expect(page.getByText('Atelier photo').filter({ visible: true }).first()).toBeVisible();
  expect(g.jetons).toEqual([]);
});

test('sur Windows : dossier proposé, notes déjà là ajoutées, Git manquant signalé', async ({ page, context }) => {
  const g = await preparer(context);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const secrets: Record<string, string> = {};
    const appels: unknown[] = [];
    const etat = { git: false, relie: null as unknown };
    Object.assign(w, { isTauri: true, appels, etat });
    const b64 = (t: string) => btoa(unescape(encodeURIComponent(t)));
    const flux = new Map<number, Response>();
    const lu = new Set<number>();
    let n = 0;
    const cmd: Record<string, (a: never, o?: { headers?: Record<string, string> }) => unknown> = {
      dossier: () => 'C:\\Essai\\Carnet',
      lister: () => [{ chemin: 'Perso.md', marque: '1' }],
      lire: () => b64('# Perso\n'),
      corbeille: () => [],
      est_portable: () => false,
      chercher_maj: () => null,
      secret: ({ nom }: { nom: string }) => secrets[nom] ?? '',
      poser_secret: ({ nom, valeur }: { nom: string; valeur: string }) => void (secrets[nom] = valeur),
      depot_relie: () => etat.relie,
      git_present: () => etat.git,
      proposer_dossier: ({ nom, parent }: { nom: string; parent: string | null }) => `${parent ?? 'C:\\Essai\\Documents'}\\${nom}`,
      relier_dossier: (a: unknown) => (appels.push(a), (etat.relie = { depot: 'moi/notes', connexion: true }), { envoyes: 0, recus: 3, conflits: [] }),
      synchroniser: (a: unknown) => (appels.push(a), { envoyes: 0, recus: 0, conflits: [] }),
      'plugin:dialog|open': () => 'D:\\Ailleurs',
      'plugin:opener|open_url': (a: unknown) => void appels.push(a),
      'plugin:http|fetch': (corps, o) => {
        const c = JSON.parse(decodeURIComponent(o!.headers!['client-config']!)) as { method: string; url: string; headers: [string, string][] };
        // GitHub répond ici par le faux relais : mêmes réponses.
        const u = c.url.replace('https://github.com/login/device/code', 'https://essai.workers.dev/code').replace('https://github.com/login/oauth/access_token', 'https://essai.workers.dev/jeton');
        const garde = c.headers.filter(([k]) => /^(accept|authorization|content-type)$/i.test(k));
        const octets = corps as unknown as Uint8Array<ArrayBuffer>;
        return fetch(u, { method: c.method, headers: garde, ...(octets.length && { body: octets }) }).then((r) => (flux.set(++n, r), n));
      },
      'plugin:http|fetch_send': ({ rid }: { rid: number }) => ({ status: flux.get(rid)!.status, statusText: '', url: flux.get(rid)!.url, headers: [], rid }),
      'plugin:http|fetch_read_body': async ({ rid }: { rid: number }) => {
        if (lu.has(rid)) return [1];
        lu.add(rid);
        return [...new Uint8Array(await flux.get(rid)!.arrayBuffer()), 0];
      },
    };
    w['__TAURI_INTERNALS__'] = { invoke: async (c: string, a: never, o: never) => cmd[c]?.(a, o) ?? null, transformCallback: () => 0, metadata: { currentWindow: { label: 'principale' }, currentWebview: { label: 'principale' } } };
  });
  const lire = <T>(k: string) => page.evaluate((x) => (window as unknown as Record<string, unknown>)[x] as never, k) as Promise<T>;
  await ouvrir(page, '#synchro/source', {}, true);
  await titre(page, 'Reprendre mes notes');
  await page.getByRole('button', { name: /Sur GitHub/ }).click();
  await expect(page.getByText('Utiliser une clé d’accès à la place')).toHaveCount(0);
  await page.getByRole('button', { name: 'Se connecter avec GitHub' }).click();
  await page.getByRole('button', { name: 'Copier et ouvrir GitHub' }).click();
  expect((await lire<{ url: string }[]>('appels'))[0]!.url).toBe('https://github.com/login/device');
  g.reponses = [jetonNeuf(g, 'ghu_pc')];
  await titre(page, 'Tout est prêt');
  await expect(page.getByRole('alert')).toContainText('Il manque Git');
  await page.evaluate(() => ((window as unknown as { etat: { git: boolean } }).etat.git = true));
  await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Les ajouter à ce dépôt/ })).toBeChecked();
  if (process.env['CAPTURES']) await page.screenshot({ path: `${process.env['CAPTURES']}/windows-depot.png`, fullPage: true });
  await page.getByRole('radio', { name: /Les laisser de côté/ }).check();
  await expect(page.getByText('Documents\\notes, sera créé')).toBeVisible();
  await page.getByRole('button', { name: 'Changer', exact: true }).click();
  await expect(page.getByText('Ailleurs\\notes, sera créé')).toBeVisible();
  await page.getByRole('button', { name: 'Récupérer mes notes' }).click();
  await jourVu(page);
  const [relier, passe] = (await lire<Record<string, unknown>[]>('appels')).slice(1);
  expect(relier).toMatchObject({ dossier: 'D:\\Ailleurs\\notes', depot: 'moi/notes', branche: 'main', jeton: 'ghu_pc', auteur: { nom: 'moi', adresse: '42+moi@users.noreply.github.com' } });
  expect(passe).toMatchObject({ jeton: 'ghu_pc' });
  await aller(page, 'reglages/notes');
  await expect(page.locator('.compte')).toContainText('moi/notes');
});

for (const largeur of [320, 390, 1280])
  for (const theme of ['light', 'dark'] as const)
    test(`écrans de connexion ${largeur} px ${theme}`, async ({ browser, browserName }) => {
      test.skip(browserName === 'webkit', 'la mise en page est contrôlée dans Chromium');
      test.setTimeout(90_000);
      const ctx = await browser.newContext({ viewport: { width: largeur, height: 760 }, colorScheme: theme, hasTouch: largeur < 900, isMobile: largeur < 900, serviceWorkers: 'block' });
      const g = await preparer(ctx);
      g.ouverts = [];
      const page = await ctx.newPage();
      const erreurs: string[] = [];
      page.on('pageerror', (e) => erreurs.push(e.message));
      const voir = async (nom: string) => {
        await page.waitForTimeout(250);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${nom} déborde`).toBeLessThanOrEqual(largeur);
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(r.violations.map((v) => `${nom} ${v.id} ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
        if (largeur < 900) expect(await page.locator('.ecran').locator('button, select, summary').evaluateAll((l) => l.filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent)), `${nom} : cible trop petite`).toEqual([]);
        if (process.env['CAPTURES']) await page.screenshot({ path: `${process.env['CAPTURES']}/${largeur}-${theme}-${nom}.png`, fullPage: true });
      };
      await ouvrir(page, '#synchro', {}, true);
      await page.getByText('Utiliser une clé d’accès à la place').click();
      await voir('1-connexion');
      await page.getByRole('button', { name: 'Se connecter avec GitHub' }).click();
      await titre(page, 'Donne ton accord sur GitHub');
      await voir('2-code');
      await Promise.all([page.waitForEvent('popup').then((o) => o.close()), page.getByRole('button', { name: 'Copier et ouvrir GitHub' }).click()]);
      await voir('3-attente');
      g.reponses = [jetonNeuf(g, 'ghu_un', 60)];
      await titre(page, 'Quel dépôt Cortex peut-il ouvrir ?');
      await voir('4-acces');
      g.ouverts = [{ full_name: 'moi/notes', private: true }, { full_name: 'moi/un-dépôt-au-nom-vraiment-très-long-pour-un-petit-écran', private: true }];
      await titre(page, 'Tout est prêt');
      await voir('5-depot');
      g.reponses = [jetonNeuf(g, 'ghu_deux')];
      await page.getByRole('button', { name: 'Récupérer mes notes' }).click();
      await jourVu(page);
      await aller(page, 'reglages/notes');
      await expect(page.locator('.compte')).toBeVisible();
      await voir('6-reglages');
      await page.getByRole('button', { name: 'Se déconnecter' }).click();
      await voir('7-deconnecter');
      await page.getByRole('button', { name: 'Annuler' }).click();
      g.valides.clear();
      g.reponses = [{ error: 'bad_refresh_token' }];
      await page.getByRole('button', { name: 'Synchroniser', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('reconnecter');
      await voir('8-expire');
      expect(erreurs).toEqual([]);
      await ctx.close();
    });
