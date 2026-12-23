import base from './playwright.config';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  ...base,
  testMatch: ['production-artwork.spec.ts', 'cad-files-regressions.spec.ts', 'cad-pdf-import.spec.ts'],
  workers: 1,
  timeout: 60000,
});
