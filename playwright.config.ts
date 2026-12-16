import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4195/cortex/',
    locale: 'fr-FR',
    timezoneId: 'Pacific/Noumea',
  },
  projects: [
    // Aucun son pendant les tests ; WebKit ne se coupe pas, la lecture y est neutralisée dans faux.ts.
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } } },
    // Moteur de Safari, sans faux micro ni service worker pilotable.
    { name: 'webkit', use: { browserName: 'webkit' }, testIgnore: '**/ecrans.spec.ts', grepInvert: /capture voix|hors ligne|notifie/ },
  ],
  webServer: { command: 'npm run apercu', url: 'http://localhost:4195/cortex/', reuseExistingServer: false },
});
