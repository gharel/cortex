// Essai de la version portable : node tests/windows/portable.mjs [programme]
// Elle garde tout à côté d'elle, et retrouve ses notes quand son dossier change de place, comme sur une clé USB.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const PORT = 9347;
const NOM = 'Cortex_essai_x64-portable.exe';
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tmp = mkdtempSync(join(tmpdir(), 'cortex-portable-'));
const appdata = [process.env.APPDATA, process.env.LOCALAPPDATA].map((d) => join(d, 'io.github.gharel.cortex.portable'));
const avant = appdata.map((d) => existsSync(d));
let app;
async function lancer(dossier) {
  app = spawn(join(dossier, NOM), { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT} --mute-audio` } });
  let n, p;
  for (let i = 0; !n && i < 120; i++) n = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => attendre(500));
  assert.ok(n, 'la fenêtre s’ouvre');
  for (let i = 0; !p && i < 60; i++) if (!(p = n.contexts()[0]?.pages()[0])) await attendre(500);
  return p;
}
const fermer = async () => {
  app.kill();
  await new Promise((ok) => (app.exitCode === null && app.signalCode === null ? app.once('exit', ok) : ok()));
  await attendre(2500); // la fenêtre rend ses fichiers un peu après
};
try {
  const ici = join(tmp, 'cle-e');
  mkdirSync(ici);
  copyFileSync(process.argv[2] ?? 'src-tauri/target/release/cortex.exe', join(ici, NOM));
  let p = await lancer(ici);
  await p.getByText('Crée le dossier « Mes notes » à côté de Cortex.').waitFor({ timeout: 60_000 });
  await p.getByRole('button', { name: 'Créer mon dossier' }).click();
  await p.getByRole('button', { name: /Partir d’une structure prête/ }).click();
  await p.locator('#avis').getByText('Structure créée').waitFor();
  assert.ok(existsSync(join(ici, 'Mes notes', 'Modèles', 'Projet.md')));
  assert.equal(readFileSync(join(ici, 'Cortex-donnees', 'coffre.txt'), 'utf8'), 'Mes notes');
  assert.ok(readdirSync(join(ici, 'Cortex-donnees', 'fenetre')).length);
  assert.deepEqual(appdata.map((d) => existsSync(d)), avant);
  console.log('ok  notes, réglages et fenêtre à côté du programme, rien dans AppData');
  const invoquer = (c) => p.evaluate((x) => window.__TAURI_INTERNALS__.invoke(x).then((v) => ({ v }), (e) => ({ e: String(e) })), c);
  assert.equal((await invoquer('est_portable')).v, true);
  assert.match((await invoquer('telecharger_maj')).e, /portable/);
  console.log('ok  la version portable ne s’installe pas toute seule');
  await fermer();

  const la = join(tmp, 'cle-g');
  for (let i = 0; ; i++) try { renameSync(ici, la); break; } catch (e) { if (i > 20) throw e; await attendre(500); }
  p = await lancer(la);
  await p.getByRole('heading', { name: 'Aujourd’hui', exact: true }).waitFor({ timeout: 60_000 });
  assert.equal((await invoquer('dossier')).v, join(la, 'Mes notes'));
  console.log('ok  dossier déplacé : les notes sont retrouvées');
} finally {
  await fermer();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
process.exit(0);
