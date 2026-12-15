import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { fileViewerRenderers } from '@file-viewer/vite-plugin';

function gitHash(): string {
  if (process.env.COMMIT_REF) return process.env.COMMIT_REF.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}
const buildTime = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(`v${process.env.npm_package_version ?? '0.1.0'} · ${gitHash()} · ${buildTime} KST`),
  },
  plugins: [
    react(),
    fileViewerRenderers({
      formats: ['doc', 'docx', 'hwp', 'hwpx', 'pptx'],
      copyAssets: true,
    }),
  ],
});
