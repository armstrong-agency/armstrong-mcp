import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

// Builds the popup into dist/ next to the manifest. The rules come straight from the
// shared package source, so the extension and the MCP tools run the same checks.
export default defineConfig({
  root: 'src',
  publicDir: resolve(__dirname, 'public'),
  base: './',
  resolve: {
    alias: { '@armstrong/rules': resolve(__dirname, '../../packages/rules/src/browser.ts') },
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'chrome120',
    rollupOptions: { input: resolve(__dirname, 'src/popup.html') },
  },
  test: { root: __dirname, environment: 'node' },
});
