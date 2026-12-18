import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 25000,
  use: {
    baseURL: 'http://127.0.0.1:4189',
    viewport: { width: 390, height: 844 },
    launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4189 --strictPort',
    url: 'http://127.0.0.1:4189',
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: 'https://mt-test.supabase.invalid',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'test-only',
    },
  },
})
