import { defineConfig } from 'astro/config';
import { physicsFile } from './scripts/physics-file.mjs';
import { SITE } from './src/site.ts';

export default defineConfig({
  // set in src/site.ts
  site: SITE.address || undefined,
  // pictures inside a story get several sizes too, as the ones in Slot.astro do
  image: { layout: 'constrained' },
  markdown: { shikiConfig: { theme: 'github-light' } },
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'auto' },
  vite: { plugins: [physicsFile()], build: { chunkSizeWarningLimit: 4000 } },
});
