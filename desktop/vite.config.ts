import { execFileSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function build(): { commit: string; at: string } {
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    return {
      commit: `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain', '.') ? '+' : ''}`,
      at: new Date().toISOString(),
    };
  } catch {
    return { commit: 'unknown', at: new Date().toISOString() };
  }
}

export default defineConfig({
  plugins: [react()],
  define: { __BUILD__: JSON.stringify(build()) },
  build: { outDir: 'dist/ui', emptyOutDir: true, target: 'chrome140', sourcemap: true },
  server: { port: 5311, strictPort: false, host: '127.0.0.1' },
});
