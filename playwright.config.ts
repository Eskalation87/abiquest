import { defineConfig, devices } from '@playwright/test';

/** Browser-Tests der wichtigsten Abläufe (iPhone-Größe, KI-Antworten werden nachgebildet). */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'list' : 'line',
  use: {
    baseURL: 'http://localhost:4300',
    ...devices['iPhone 13'],
    browserName: 'chromium',
    // Lokal kann ein installiertes Chrome genutzt werden (CHROME_PATH), in CI das von Playwright
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    trace: 'retain-on-failure',
  },
  webServer: { command: 'npx vite preview --port 4300 --strictPort', port: 4300, reuseExistingServer: !process.env.CI },
});
