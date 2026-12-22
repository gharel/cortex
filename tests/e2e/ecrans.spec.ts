import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { COFFRE_BASE, FauxGitHub, relier } from './faux.ts';

const ECRANS = ['jour', 'notes', ...['30 PROJECTS/Terrasse.md', '30 PROJECTS/Atelier photo.md', 'AGENTS.md'].map((c) => `note/${encodeURIComponent(c)}`), `versions/${encodeURIComponent('30 PROJECTS/Atelier photo.md')}`, `versions/${encodeURIComponent('30 PROJECTS/Atelier photo.md')}/d-c0`, 'bienvenue', 'synchro', 'synchro/reprendre', 'vue/projets', 'vue/projets#kanban', 'vue/projets#calendrier', 'vue/projets#galerie', 'vue/clients', 'etiquette/maison', 'corbeille', 'liste', 'controle', 'menu', 'capture/texte', 'capture/tache', 'capture/voix', 'capture/dessin', 'capture/photo', 'capture/lien', 'assistant', 'graphe', 'reglages', ...['notes', 'coffre', 'ia', 'dictee', 'rappels', 'raccourcis', 'version'].map((p) => `reglages/${p}`)];
for (const largeur of [320, 390, 820, 1440])
  for (const theme of ['light', 'dark'] as const)
    test(`écrans ${largeur} px ${theme}`, async ({ browser }) => {
      test.setTimeout(90_000);
      const ctx = await browser.newContext({ viewport: { width: largeur, height: largeur < 900 ? 720 : 900 }, colorScheme: theme, hasTouch: largeur < 900, isMobile: largeur < 900 });
      await new FauxGitHub(COFFRE_BASE).brancher(ctx);
      const page = await ctx.newPage();
      const erreurs: string[] = [];
      page.on('pageerror', (e) => erreurs.push(e.message));
      page.on('console', (m) => void (m.type() === 'error' && erreurs.push(m.text())));
      await relier(page, 'Test');
      for (const e of ECRANS) {
        const [h, affichage] = e.split('#');
        await page.evaluate((x) => (location.hash = x), h!);
        if (affichage) await page.getByRole('button', { name: new RegExp(affichage, 'i') }).first().click();
        await page.waitForTimeout(150);
        if (h!.startsWith('note/')) await expect(page.locator('.cm-content')).toBeVisible();
        if (e.startsWith('reglages/')) await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${e} déborde`).toBeLessThanOrEqual(largeur);
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(r.violations.map((v) => `${e} ${v.id} ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
        if (process.env['CAPTURES']) await page.screenshot({ path: `docs/captures/${largeur}-${theme}-${e.split('/')[0]}${/^(capture|reglages|vue)\//.test(e) ? `-${e.split('/')[1]!.replace('#', '-')}` : ''}.png` });
      }
      expect(erreurs).toEqual([]);
      await ctx.close();
    });
