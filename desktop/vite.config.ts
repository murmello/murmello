import { execFileSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Which build this is, for Settings to say: the commit it was made from, marked `+` when the sources had changed
 *  since, and when it was made. Two builds of the app can then be told apart, and an old page from a new one. */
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

/** The interface is a plain web page: the shell loads this build from `dist/ui`. */
export default defineConfig({
  plugins: [react()],
  define: { __BUILD__: JSON.stringify(build()) },
  build: { outDir: 'dist/ui', emptyOutDir: true, target: 'chrome140', sourcemap: true },
  // Not Vite's own 5173, which other tools take.
  server: { port: 5311, strictPort: false, host: '127.0.0.1' },
});
