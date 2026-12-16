// Essai réel de la transcription (télécharge le modèle) : npm run apercu, puis SON=<fichier wav> node tests/e2e/whisper.manuel.ts
// Lancé à la main, jamais en intégration continue.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const n = await chromium.launch({ args: ['--mute-audio'] });
const p = await (await n.newContext()).newPage();
p.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 300)));
await p.addInitScript(() => localStorage.setItem('cortex:reglages', JSON.stringify({ transcription: 'appareil' })));
await p.goto('http://localhost:4195/cortex/#jour');
await p.waitForTimeout(1500);
const son = readFileSync(process.env['SON']!).toString('base64');
await p.evaluate(async (b) => {
  const o = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
  const note = new TextEncoder().encode('---\ntranscription: attente\n---\n# v\n\n![[v.wav]]\n');
  const brut = new Uint8Array([...new TextEncoder().encode(`blob ${note.length}\0`), ...note]);
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-1', brut))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const bd = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('cortex'); r.onsuccess = () => ok(r.result); });
  const t = bd.transaction('fichiers', 'readwrite').objectStore('fichiers');
  t.put({ chemin: 'Inbox/v.wav', octets: o, sha: 'a' });
  t.put({ chemin: 'Inbox/v.md', octets: note, sha });
}, son);
const debut = Date.now();
await p.reload();
await p.evaluate(() => (location.hash = 'note/Inbox%2Fv.md'));
for (let i = 0; i < 300; i++) {
  await p.waitForTimeout(2000);
  const t = await p.locator('.rendu').innerText();
  const e = await p.locator('#avis').innerText().catch(() => '');
  if (e) console.log('avis', e);
  if (t.length > 12 || e.includes('échoué')) { console.log(`${Math.round((Date.now() - debut) / 1000)} s :`, t); break; }
}
await n.close();
