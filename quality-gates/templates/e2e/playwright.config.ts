// Playwright config template for journey proofs.
//
// Copy next to the project's e2e folder (with journey.ts inside it) and adapt
// testDir if the specs live elsewhere. BASE_URL is required when running;
// WEB_SERVER_CMD lets Playwright start the product itself and wait for
// BASE_URL to answer before the first test.

import { defineConfig } from '@playwright/test';

const baseURL = process.env.BASE_URL;
const webServerCommand = process.env.WEB_SERVER_CMD;
// The gate exports GATE_EVIDENCE from gates.json's `evidence`; standalone runs use .gate.
const evidenceDir = process.env.GATE_EVIDENCE ?? '.gate';

if (webServerCommand && !baseURL) {
  throw new Error(
    'WEB_SERVER_CMD is set but BASE_URL is not: Playwright needs BASE_URL to know when the product is ready',
  );
}

export default defineConfig({
  testDir: './e2e',
  // A gate run is deterministic: no retries, no .only left behind in CI.
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // In CI (the gate's verify run) a missing or changed baseline fails instead of
  // writing: a verify station must not accept a snapshot nobody reviewed.
  updateSnapshots: process.env.CI ? 'none' : 'missing',
  outputDir: `${evidenceDir}/test-results`,
  reporter: [
    ['list'],
    ['json', { outputFile: `${evidenceDir}/playwright.json` }],
    ['html', { open: 'never', outputFolder: `${evidenceDir}/playwright-html` }],
  ],
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.01 },
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: webServerCommand
    ? {
        command: webServerCommand,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      }
    : undefined,
  projects: [
    {
      name: 'desktop',
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      use: {
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
