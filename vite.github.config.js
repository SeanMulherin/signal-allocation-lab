import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'static-pages',
  base: '/signal-allocation-lab/',
  plugins: [react()],
  define: {
    '__MARKET_API_URL__': JSON.stringify('https://web-app-housing.onrender.com/api/finance/market'),
  },
  build: {
    outDir: '../dist-github',
    emptyOutDir: true,
  },
});
