import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4190/cortex/',
    locale: 'fr-FR',
    timezoneId: 'Pacific/Noumea',
    // Aucun son pendant les tests.
    launchOptions: { args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  webServer: { command: 'npm run apercu', url: 'http://localhost:4190/cortex/', reuseExistingServer: false },
});
