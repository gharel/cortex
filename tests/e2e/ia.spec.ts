import { expect, test, type BrowserContext } from '@playwright/test';
import { COFFRE, FauxGitHub, relier, synchroniser } from './faux.ts';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
/** Fausse API Claude : rend les textes donnés, en flux, et garde les requêtes reçues. */
async function fauxClaude(ctx: BrowserContext, reponses: string[], fin = 'end_turn') {
  const recues: { corps: Record<string, unknown>; entetes: Record<string, string> }[] = [];
  await ctx.route('https://api.anthropic.com/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    recues.push({ corps: r.request().postDataJSON(), entetes: r.request().headers() });
    const e = (type: string, v: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...v })}\n\n`;
    return r.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body:
        e('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }) +
        e('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
        e('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reponses.shift() ?? '' } }) +
        e('content_block_stop', { index: 0 }) +
        e('message_delta', { delta: { stop_reason: fin, stop_sequence: null }, usage: { output_tokens: 5 } }) +
        e('message_stop', {}),
    });
  });
  return recues;
}
async function poserCle(page: import('@playwright/test').Page, nom: string) {
  await page.evaluate(() => (location.hash = 'reglages/ia'));
  await page.locator('summary', { hasText: nom }).click();
  await page.locator(`#s-${nom.toLowerCase()}`).fill('cle-de-test');
  await page.locator(`#s-${nom.toLowerCase()}`).press('Enter');
  await expect(page.locator(`#s-${nom.toLowerCase()}`)).toHaveAttribute('placeholder', 'Enregistré');
}

test('Claude répond avec ses sources, seulement parmi les notes fournies', async ({ page, context }) => {
  await new FauxGitHub(COFFRE).brancher(context);
  const recues = await fauxClaude(context, ['Le kwila [[Bois]]. Voir aussi [[Idée banc]].']);
  await relier(page, 'PC');
  await poserCle(page, 'Claude');
  await page.evaluate(() => (location.hash = 'assistant'));
  await page.getByLabel('Question').fill('Quel bois résiste aux termites ?');
  await page.getByRole('button', { name: 'Demander' }).click();
  await expect(page.getByText('Sources :')).toContainText('Bois');
  await expect(page.getByText('Sources :')).not.toContainText('Idée banc');
  expect(recues[0]!.corps).toMatchObject({ model: 'claude-opus-5-5', stream: true, thinking: { type: 'adaptive' }, fallbacks: 'default' });
  expect(recues[0]!.entetes['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
  expect(JSON.stringify(recues[0]!.corps)).toContain('Réponses courtes.');
});

test('une proposition n’écrit rien avant l’accord, puis s’applique et se synchronise', async ({ page, context }) => {
  const g = new FauxGitHub(COFFRE);
  await g.brancher(context);
  const avant = COFFRE['20 RESOURCES/Huiler.md'];
  await fauxClaude(context, [JSON.stringify({ explication: 'Ajout d’un résumé.', operations: [{ type: 'modifier', chemin: '20 RESOURCES/Huiler.md', contenu: `${avant}\n## Résumé\n\nChaque année.\n`, vers: '' }] })]);
  await relier(page, 'PC');
  await poserCle(page, 'Claude');
  await page.evaluate((h) => (location.hash = h), `note/${encodeURIComponent('20 RESOURCES/Huiler.md')}`);
  await page.getByRole('button', { name: 'Résumer la note' }).click();
  await expect(page.locator('#avis')).toContainText('Proposition prête');
  await synchroniser(page);
  expect(g.fichiers()['20 RESOURCES/Huiler.md']).toBe(avant);
  await page.evaluate(() => (location.hash = 'assistant'));
  await expect(page.locator('.diff ins').first()).toBeVisible();
  await page.getByRole('button', { name: 'Accepter' }).click();
  await expect(page.locator('#avis')).toContainText('Proposition appliquée');
  await synchroniser(page);
  expect(g.fichiers()['20 RESOURCES/Huiler.md']).toContain('Chaque année.');
  expect(Object.keys(g.fichiers()).some((c) => c.startsWith('.cortex/propositions'))).toBe(false);
});

test('refus de Claude et opération hors cadre : rien n’est proposé', async ({ page, context }) => {
  await new FauxGitHub(COFFRE).brancher(context);
  await fauxClaude(context, [JSON.stringify({ explication: 'x', operations: [{ type: 'modifier', chemin: 'AGENTS.md', contenu: 'pirate', vers: '' }] })]);
  await relier(page, 'PC');
  await poserCle(page, 'Claude');
  await page.evaluate((h) => (location.hash = h), `note/${encodeURIComponent('20 RESOURCES/Huiler.md')}`);
  await page.getByRole('button', { name: 'Résumer la note' }).click();
  await expect(page.locator('#avis')).toContainText('Opération refusée');
});

test('un moteur compatible OpenAI répond en flux, sans son raisonnement', async ({ page, context }) => {
  await new FauxGitHub(COFFRE).brancher(context);
  await context.route('https://api.openai.com/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (r.request().url().endsWith('/models')) return r.fulfill({ headers: cors, json: { data: [{ id: 'modele-a' }] } });
    const d = (content: string, finish_reason: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;
    return r.fulfill({ headers: { ...cors, 'content-type': 'text/event-stream' }, body: `${d('<think>secret')}${d('</think>Réponse ')}${d('[[Huiler]]', 'stop')}data: [DONE]\n\n` });
  });
  await relier(page, 'PC');
  await poserCle(page, 'OpenAI');
  await page.locator('details[open]').getByRole('button', { name: 'Tester la connexion' }).click();
  await expect(page.getByText('Connecté : 1 modèle disponible.')).toBeVisible();
  await page.evaluate(() => (location.hash = 'assistant'));
  await page.getByLabel('IA utilisée', { exact: true }).selectOption('openai');
  await page.getByLabel('Question').fill('Quand huiler ?');
  await page.getByRole('button', { name: 'Demander' }).click();
  await expect(page.locator('.reponse')).toHaveText(/^\s*Réponse Huiler\s*$/);
});

test('sans clé, l’assistant prévient avant ; ensuite la conversation suit et survit au rechargement', async ({ page, context }) => {
  await new FauxGitHub(COFFRE).brancher(context);
  const recues = await fauxClaude(context, ['Le kwila [[Bois]].', 'Aucun [[Bois]].']);
  await relier(page, 'PC');
  await page.evaluate(() => (location.hash = 'assistant'));
  await expect(page.getByLabel('Question')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ajouter une clé' }).click();
  await page.locator('#s-claude').fill('cle-de-test');
  await page.locator('#s-claude').press('Enter');
  await expect(page.locator('#s-claude')).toHaveAttribute('placeholder', 'Enregistré');
  await page.evaluate(() => (location.hash = 'assistant'));
  await expect(page.getByLabel('IA utilisée')).toContainText('Claude Opus 5.5');
  for (const q of ['Quel bois résiste aux termites ?', 'Et l’entretien ?']) {
    await page.getByLabel('Question').fill(q);
    await page.getByRole('button', { name: 'Demander' }).click();
    await expect(page.getByRole('button', { name: 'Demander' })).toBeEnabled();
  }
  await expect(page.getByText('Sources :')).toHaveCount(2);
  expect(JSON.stringify(recues[1]!.corps)).toContain('Question : Quel bois résiste aux termites ?');
  await page.reload();
  await expect(page.getByText('Quel bois résiste aux termites ?')).toBeVisible();
});
