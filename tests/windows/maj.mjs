// Essai d'une vraie mise à jour : installe l'ancienne version, la laisse trouver la nouvelle, puis vérifie le redémarrage.
// node tests/windows/maj.mjs <ancien installateur> <nouvel installateur, avec son .sig> <nouvelle version>
// L'ancien est construit avec tests/windows/maj-essai.json, qui cherche ses mises à jour sur ce PC. Installe et
// désinstalle Cortex pour de vrai : à réserver à l'intégration continue, ou à une copie sous un autre nom (voir AGENTS.md).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const [ancien, nouveau, version] = process.argv.slice(2);
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
const jusqua = async (quoi, f, ms = 60_000) => {
  for (const fin = Date.now() + ms; Date.now() < fin; await attendre(500)) if (await f()) return;
  throw new Error(`Délai dépassé : ${quoi}`);
};
const ps = (c) => execFileSync('pwsh', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim();

const tmp = mkdtempSync(join(tmpdir(), 'cortex-maj-'));
const dossier = join(tmp, 'app');
const exe = join(dossier, 'cortex.exe');
const coffre = join(tmp, 'coffre');
mkdirSync(coffre);
const versionPosee = () => ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`);
const lances = () => ps(`(Get-Process cortex -ErrorAction Ignore | Where-Object Path -eq '${exe}').Id -join ' '; exit 0`);

let abime = true;
let envois = 0;
const signature = readFileSync(`${nouveau}.sig`, 'utf8').trim();
const serveur = createServer((q, r) => {
  if (q.url === '/latest.json') return r.end(JSON.stringify({ version, platforms: { 'windows-x86_64': { signature, url: 'http://127.0.0.1:9348/installateur.exe' } } }));
  const o = readFileSync(nouveau);
  if (abime) o[o.length - 1] ^= 1;
  r.on('finish', () => envois++).end(o);
}).listen(9348, '127.0.0.1');

try {
  // NSIS veut /D en dernier, sans guillemets.
  execFileSync(resolve(ancien), ['/S', `/D=${dossier}`], { windowsVerbatimArguments: true });
  assert.equal(versionPosee(), '0.0.1');
  spawn(exe, { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9347 --mute-audio', WEBVIEW2_USER_DATA_FOLDER: join(tmp, 'webview') } });
  let p;
  await jusqua('fenêtre ouverte', async () => (p = (await chromium.connectOverCDP('http://127.0.0.1:9347').catch(() => null))?.contexts()[0]?.pages()[0]));
  // Le port répond parfois avant que la page soit chargée.
  await p.getByRole('heading', { name: /^(Où sont tes notes \?|Aujourd’hui)$/ }).first().waitFor({ timeout: 60_000 });
  await p.evaluate((d) => window.__TAURI_INTERNALS__.invoke('ouvrir_dossier', { dossier: d }), coffre);

  await jusqua('téléchargement automatique', () => envois > 0);
  await p.reload();
  await p.evaluate(() => (location.hash = 'reglages/version'));
  const chercher = p.getByRole('button', { name: 'Rechercher une mise à jour' });
  await chercher.click();
  await p.getByText('La recherche a échoué').waitFor({ timeout: 30_000 });
  assert.equal(await p.getByRole('button', { name: /est prêt : redémarrer/ }).count(), 0);
  console.log('ok  installateur modifié refusé');

  abime = false;
  await chercher.click();
  const bandeau = p.getByRole('button', { name: `Cortex ${version} est prêt : redémarrer` });
  await bandeau.waitFor({ timeout: 30_000 });
  if (process.env.CAPTURE) await p.screenshot({ path: process.env.CAPTURE });
  console.log('ok  nouvelle version téléchargée et vérifiée');

  const avant = lances();
  await bandeau.click().catch(() => {}); // la fenêtre se ferme pendant le clic
  await jusqua('nouvelle version installée', () => existsSync(exe) && versionPosee() === version);
  await jusqua('Cortex rouvert', () => lances() && lances() !== avant);
  console.log(`ok  mise à jour en ${version} installée, Cortex rouvert`);
} finally {
  serveur.close();
  ps(`Get-Process cortex -ErrorAction Ignore | Where-Object Path -eq '${exe}' | Stop-Process -Force; exit 0`);
  await attendre(1500);
  // _?= : le désinstallateur travaille sur place, on peut l'attendre.
  if (existsSync(join(dossier, 'uninstall.exe'))) execFileSync(join(dossier, 'uninstall.exe'), ['/S', `_?=${dossier}`], { windowsVerbatimArguments: true });
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
process.exit(0);
