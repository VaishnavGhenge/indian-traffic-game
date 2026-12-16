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
  },
});
