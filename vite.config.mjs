import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const target = process.env.TARGET === 'file' ? 'file' : 'pages';

export default defineConfig({
  root: 'src',
  base: './',
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: target === 'file' ? '../dist-file' : '../dist-pages',
    emptyOutDir: true,
    target: 'es2019',
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    modulePreload: false,
    rollupOptions: {
      output: {
        format: 'es',
        inlineDynamicImports: true,
        entryFileNames: 'app.js',
      },
    },
  },
});
