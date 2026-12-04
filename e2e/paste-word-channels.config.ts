import { defineConfig } from '@playwright/test';

/** Replay the authored selection in the installed desktop browsers used for Windows capture. */
export default defineConfig({
  testDir: '.',
  testMatch: 'paste-demo-office.spec.ts',
  grep: /vanilla: Office paste in demos.*authored Word selection/,
  workers: 1,
  reporter: 'list',
  projects: ['chrome', 'msedge'].map(channel => ({ name: channel, use: { browserName: 'chromium', channel } })),
  webServer: {
    command: 'pnpm --filter demo-vanilla start --port 5199 --strictPort',
    cwd: '..',
    url: 'http://localhost:5199',
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
