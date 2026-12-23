// Essai de l'application Windows construite, sur un coffre temporaire : node tests/windows/essai.mjs [dossier à copier]
// Pilote la vraie fenêtre par le port de débogage de WebView2, sans aucun son.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const tmp = mkdtempSync(join(tmpdir(), 'cortex-essai-'));
const git = (d, ...a) => execFileSync('git', a, { cwd: d, encoding: 'utf8' });
const coffre = join(tmp, 'coffre');
git(tmp, 'init', '-q', '--bare', '-b', 'main', 'depot');
git(tmp, 'clone', '-q', 'depot', 'coffre');
for (const [k, v] of [['user.name', 'Essai'], ['user.email', 'essai@exemple.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) git(coffre, 'config', k, v);
git(coffre, 'checkout', '-q', '-B', 'main');
if (process.argv[2]) cpSync(process.argv[2], coffre, { recursive: true, filter: (s) => !/[\\/]\.git$/.test(s) });
mkdirSync(join(coffre, 'Essai'), { recursive: true });
writeFileSync(join(coffre, 'Essai', 'Crlf.md'), '# Crlf\r\n\r\n- [ ] Tâche [due:: 2026-12-16]\r\n');
git(coffre, 'add', '-A');
git(coffre, 'commit', '-q', '-m', 'départ');
git(coffre, 'push', '-q', '-u', 'origin', 'main');

const empreintes = (d, p = '') =>
  readdirSync(join(d, p), { withFileTypes: true }).filter((e) => e.name !== '.git').flatMap((e) => (e.isDirectory() ? empreintes(d, `${p}${e.name}/`) : [[`${p}${e.name}`, createHash('sha1').update(readFileSync(join(d, p, e.name))).digest('hex')]]));
const avant = Object.fromEntries(empreintes(coffre));

const PORT = 9347;
const app = spawn(process.env.CORTEX ?? 'src-tauri/target/release/cortex.exe', { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT} --mute-audio`, WEBVIEW2_USER_DATA_FOLDER: join(tmp, 'webview') } });
const config = join(process.env.APPDATA, 'io.github.gharel.cortex', 'coffre.txt');
const ancien = existsSync(config) ? readFileSync(config) : null;
let n;
try {
  for (let i = 0; !n && i < 120; i++) n = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => new Promise((ok) => setTimeout(ok, 500)));
  // Le port répond parfois avant que la fenêtre ait sa page.
  let p;
  for (let i = 0; !p && i < 60; i++) if (!(p = n.contexts()[0]?.pages()[0])) await new Promise((ok) => setTimeout(ok, 500));
  const erreurs = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && erreurs.push(m.text()));
  const invoquer = (c, a) => p.evaluate(([x, y]) => window.__TAURI_INTERNALS__.invoke(x, y).then((v) => ({ v }), (e) => ({ e: String(e) })), [c, a]);

  if (ancien === null) await p.getByRole('heading', { name: 'Où sont tes notes ?' }).waitFor();
  await invoquer('ouvrir_dossier', { dossier: coffre });
  await p.reload();
  await p.getByRole('heading', { name: /^Aujourd’hui/, level: 1 }).waitFor();
  await p.waitForTimeout(6000);
  assert.deepEqual(Object.fromEntries(empreintes(coffre)), avant, 'ouvrir le coffre ne change pas un octet');
  console.log(`ok  ouverture et synchro sans un octet changé (${Object.keys(avant).length} fichiers)`);

  for (const c of ['../x.md', '.git/config', 'C:/x']) assert.ok((await invoquer('lire', { chemin: c })).e, c);
  assert.ok((await invoquer('plugin:fs|read_text_file', { path: config })).e);
  console.log('ok  rien n’est lisible hors du coffre');

  await p.evaluate(() => (location.hash = 'note/Essai%2FCrlf.md'));
  await p.getByRole('checkbox', { name: /Tâche/ }).click();
  await p.locator('#avis').getByText('Tâche faite').waitFor();
  // L'éditeur enregistre peu après la dernière modification.
  const crlf = () => readFileSync(join(coffre, 'Essai', 'Crlf.md'), 'utf8');
  for (let i = 0; !crlf().includes('[x]') && i < 20; i++) await p.waitForTimeout(250);
  assert.match(crlf(), /^# Crlf\r\n\r\n- \[x\] Tâche \[due:: 2026-12-16\] \[completion:: \d{4}-\d\d-\d\d\]\r\n$/);
  console.log('ok  tâche cochée, fins de ligne gardées');

  writeFileSync(join(coffre, 'Essai', 'Dehors.md'), '# Écrite par un autre outil\n');
  await p.evaluate(() => (location.hash = 'note/Essai%2FDehors.md'));
  await p.locator('.cm-content').getByText('Écrite par un autre outil').waitFor({ timeout: 8000 });
  console.log('ok  fichier ajouté par un autre outil visible');

  await p.evaluate(() => (location.hash = 'reglages/notes'));
  const bouton = p.getByRole('button', { name: 'Synchroniser', exact: true });
  await bouton.click();
  // Les contrôles git du poste (recherche de secrets, par exemple) allongent l'envoi.
  const debut = Date.now();
  const distant = () => git(join(tmp, 'depot'), 'ls-tree', '-r', '--name-only', 'main');
  while (!/Essai\/Dehors\.md/.test(distant()) && Date.now() - debut < 20_000) await p.waitForTimeout(500);
  assert.match(distant(), /Essai\/Dehors\.md/);
  if (process.env.DUREE) console.log(`    envoyé en ${Date.now() - debut} ms`);
  console.log('ok  synchro par git');

  // Ce dossier est relié par l'accès git du PC : la connexion à GitHub n'y touche pas.
  assert.deepEqual((await invoquer('depot_relie')).v, { depot: '', connexion: false });
  assert.equal((await invoquer('git_present')).v, true);
  assert.equal((await invoquer('proposer_dossier', { nom: 'coffre', parent: tmp })).v, join(tmp, 'coffre 2'));
  const relier = (dossier, depot) => invoquer('relier_dossier', { dossier, depot, branche: 'main', auteur: { nom: '', adresse: '' }, appareil: 'PC', quand: '', jeton: '' });
  assert.match((await relier(coffre, 'moi/notes')).e, /déjà un dépôt git/);
  assert.match((await relier(join(tmp, 'neuf'), '--upload-pack=x/y')).e, /illisible/);
  assert.ok(!existsSync(join(tmp, 'neuf')));
  console.log('ok  dossier proposé, dépôt douteux ou dossier déjà relié refusés');

  await invoquer('poser_secret', { nom: 'unsloth', valeur: 'essai' });
  assert.equal((await invoquer('secret', { nom: 'unsloth' })).v, 'essai');
  await invoquer('poser_secret', { nom: 'unsloth', valeur: '' });
  assert.equal((await invoquer('secret', { nom: 'unsloth' })).v, '');
  assert.ok((await invoquer('secret', { nom: 'autre' })).e);
  console.log('ok  coffre à clés de Windows');

  await p.evaluate(() => (location.hash = 'reglages/ia'));
  await p.locator('summary', { hasText: 'LM Studio' }).click();
  await p.locator('details[open]').getByLabel('Adresse', { exact: true }).fill('http://127.0.0.1:9/v1');
  await p.locator('details[open]').getByLabel('Adresse', { exact: true }).press('Tab');
  await p.locator('details[open]').getByRole('button', { name: 'Tester la connexion' }).click();
  await p.getByText('LM Studio est injoignable').waitFor({ timeout: 15000 });
  console.log('ok  serveur local absent : message clair');
  if (process.env.CAPTURE) await p.screenshot({ path: process.env.CAPTURE });
  assert.deepEqual(erreurs, []);
  console.log('ok  aucune erreur dans la console');
} finally {
  app.kill();
  if (ancien) writeFileSync(config, ancien);
  else rmSync(config, { force: true });
  await new Promise((ok) => setTimeout(ok, 1500));
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
process.exit(0);
