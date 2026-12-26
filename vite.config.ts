import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import paquet from './package.json' with { type: 'json' };

// Deux constructions : la PWA sous https://gharel.github.io/cortex/, et l'interface de l'application Windows.
const windows = Boolean(process.env['TAURI_ENV_PLATFORM']);
const version = `${paquet.version}${process.env['GITHUB_SHA'] ? ` (${process.env['GITHUB_SHA'].slice(0, 7)})` : ''}`;

const CSP = [
  "default-src 'self'",
  "script-src 'self' blob: 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "connect-src 'self' blob: https://api.github.com https://api.anthropic.com https://api.openai.com http://localhost:* http://127.0.0.1:* https://*.workers.dev https://huggingface.co https://*.huggingface.co https://*.hf.co",
].join('; ');

export default defineConfig(({ command, isPreview }) => ({
  base: !windows && (command === 'build' || isPreview) ? '/cortex/' : '/',
  define: { __VERSION__: JSON.stringify(version) },
  build: { target: 'es2022', outDir: windows ? 'dist-windows' : 'dist', chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
  clearScreen: false,
  server: { watch: { ignored: ['**/src-tauri/**', '**/target/**'] } },
  plugins: [
    preact(),
    ...(windows
      ? []
      : [
          {
            name: 'csp',
            apply: 'build' as const,
            // GitHub Pages n'envoie pas d'en-tête : la règle est écrite dans la page. Elle limite ce qu'un script
            // étranger pourrait faire des clés gardées sur l'appareil.
            transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend' as const, attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP } }],
          },
          VitePWA({
            registerType: 'prompt',
            injectRegister: false,
            pwaAssets: { config: true, overrideManifestIcons: true, injectThemeColor: false },
            manifest: {
              name: 'Cortex',
              short_name: 'Cortex',
              description: 'Notes Markdown et second cerveau, avec l’IA de son choix.',
              lang: 'fr',
              start_url: './',
              scope: './',
              display: 'standalone',
              background_color: '#fdfbf9',
              theme_color: '#fdfbf9',
              shortcuts: [
                { name: 'Écrire une note', url: './#capture/texte' },
                { name: 'Dicter une note', url: './#capture/voix' },
              ],
              share_target: { action: './', method: 'GET', params: { title: 'titre', text: 'texte', url: 'lien' } },
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}', 'connexion.json'],
              // La transcription (moteur et fil à part) n'est téléchargée que si on s'en sert.
              globIgnores: ['404.html', '**/*vietnamese*', '**/*cyrillic*', '**/*greek*', '**/whisper*', '**/ort-*'],
              importScripts: ['rappels-sw.js'],
              cleanupOutdatedCaches: true,
            },
          }),
        ]),
  ],
}));
