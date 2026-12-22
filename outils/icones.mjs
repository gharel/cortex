// Génère src/ui/icones-lucide.ts : node outils/icones.mjs <dossier lucide-react>
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
const noms = ['calendar-check', 'file-text', 'plus', 'sparkles', 'waypoints', 'settings', 'cloud-check', 'cloud-off', 'cloud-alert', 'refresh-cw', 'folder', 'arrow-left', 'mic', 'pencil', 'image', 'link', 'type', 'sun', 'moon', 'contrast', 'square', 'trash-2', 'ellipsis', 'x', 'heading', 'bold', 'list', 'list-todo', 'undo-2', 'chevron-right', 'minus', 'maximize', 'key-round', 'bell', 'keyboard', 'info', 'search', 'star', 'table', 'columns-2', 'columns-3', 'layout-grid', 'calendar', 'panel-right', 'grip-vertical', 'chevron-down', 'book-open', 'folder-input', 'user', 'tag', 'clock', 'check', 'quote', 'code', 'list-ordered', 'heading-2', 'italic', 'wand-sparkles', 'scissors', 'languages', 'arrow-up', 'arrow-down', 'arrow-right', 'rotate-ccw', 'external-link', 'menu', 'archive', 'message-square', 'copy', 'history', 'bookmark', 'sliders-horizontal', 'folder-plus', 'list-checks', 'calendar-clock'];
const s = {};
for (const n of noms) {
  let m = await import(pathToFileURL(join(process.argv[2], 'dist/esm/icons', `${n}.mjs`)));
  // Ancien nom : le module renvoie seulement vers le nouveau.
  if (!m.__iconData) {
    const vers = readFileSync(join(process.argv[2], 'dist/esm/icons', `${n}.mjs`), 'utf8').match(/from '\.\/(.+?)'/)[1];
    m = await import(pathToFileURL(join(process.argv[2], 'dist/esm/icons', vers)));
  }
  s[n] = m.__iconData.node.map(([t, a]) => `<${t} ${Object.entries(a).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
}
writeFileSync('src/ui/icones-lucide.ts', `// Lucide (licence ISC), généré par outils/icones.mjs\nexport const ICONES = ${JSON.stringify(s, null, 2)} as const;\n`);
