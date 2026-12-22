import { defineConfig } from '@playwright/test';
import crossBrowserConfig from './playwright.cross-browser.config.js';
import { tutorialFixtureServer } from './tutorial-fixture-server.js';

// Exercise the built packages without reserving the four demo application ports.
export default defineConfig({
  ...crossBrowserConfig,
  testMatch: [
    'commit-lifecycle.spec.ts',
    'content-integrity.spec.ts',
    'large-counts.spec.ts',
    'mobile-device.spec.ts',
    'wrapper-document-switch.spec.ts',
    'wrapper-lifecycle-v2.spec.ts',
    'wrapper-memory.spec.ts',
  ],
  webServer: tutorialFixtureServer,
});
