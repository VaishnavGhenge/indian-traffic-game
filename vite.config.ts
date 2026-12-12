import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { lanRacing } from './server/lan';

export default defineConfig({
  plugins: [lanRacing()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    open: false,
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        '3d': resolve(__dirname, '3d.html'),
        openworld: resolve(__dirname, 'openworld.html'),
      },
    },
  },
});
