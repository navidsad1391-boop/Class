import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/pinned-server', timeout: 30000, workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5177', trace: 'retain-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    } : {},
  },
  webServer: {
    command: 'npx vite preview --outDir android-app/app/build/generated/novaraWebAssets --host 0.0.0.0 --port 5177 --strictPort',
    url: 'http://127.0.0.1:5177', reuseExistingServer: false,
  },
  projects: [
    { name: 'pinned-desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'pinned-android', use: { ...devices['Pixel 7'], userAgent: 'Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 NavidClassAndroid/2.1.11 NavidClassEdition/creator' } },
  ],
});
