import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Shown on the title screen, so a tester can say which build they played. */
function buildLabel(): string {
  const date = new Date().toISOString().slice(0, 10);
  try {
    return `${date} ${execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()}`;
  } catch {
    return date;
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  define: { __BUILD__: JSON.stringify(buildLabel()) },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
