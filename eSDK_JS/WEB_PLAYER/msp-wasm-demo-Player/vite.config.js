import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';

export default defineConfig({
  build: {
    lib: {
      entry: './lib/main.js',
      name: 'Msp',
      fileName: 'msp-plugin',
      formats: ['es']
    },
    target: 'chrome70'
  },
  plugins: [wasm(), topLevelAwait()]
});
