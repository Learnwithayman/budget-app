// The screens' build (npm run build → client/dist, which the server serves live). While coding,
// "npm run dev:client" shows the screens on http://localhost:5173 and passes /api to the server on port 5056.
// changeOrigin stays false: the server checks that a change comes from the app's own address.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:5056', changeOrigin: false }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
