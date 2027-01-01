import { defineConfig, devices } from '@playwright/test';

// every test browser is silent: --mute-audio here, a volume of zero in Firefox, and a silent output in tests/browser/kitchen.ts for all of them
const gpu = ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist'],
  ci = !!process.env.CI;
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: ci ? 2 : 4,
  retries: ci ? 1 : 0,
  timeout: 45_000,
  reporter: [['list']],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.03 } },
  snapshotPathTemplate: 'tests/pictures/{arg}{ext}',
  use: { baseURL: 'http://127.0.0.1:4322', trace: 'retain-on-failure' },
  webServer: {
    // an address in numbers: "localhost" has two, the server answers on one, and a fresh Firefox sometimes tries only the other
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4322',
    url: 'http://127.0.0.1:4322',
    reuseExistingServer: !ci,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        ...(ci ? {} : { channel: 'msedge' }),
        viewport: { width: 1440, height: 900 },
        launchOptions: { args: gpu },
      },
      testIgnore: /phone|timing/,
    },
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], ...(ci ? {} : { channel: 'msedge' }), launchOptions: { args: gpu } },
      testMatch: /phone/,
    },
    // Locally this drives the installed Firefox in a hidden window with its own empty profile.
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        ...(ci ? {} : { channel: 'moz-firefox' }),
        viewport: { width: 1440, height: 900 },
        launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } },
      },
      testMatch: /journey/,
    },
    // This WebKit draws without a graphics card, so at double resolution a page can take longer to open than a test waits.
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
      testMatch: /journey/,
    },
    { name: 'timing', testMatch: /timing/, dependencies: ['desktop', 'phone', 'firefox', 'webkit'] },
  ],
});
