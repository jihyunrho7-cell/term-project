import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileViewerRenderers } from '@file-viewer/vite-plugin';

export default defineConfig({
  plugins: [
    react(),
    fileViewerRenderers({
      formats: ['doc', 'docx', 'hwp', 'hwpx', 'pptx'],
      copyAssets: true,
    }),
  ],
});
