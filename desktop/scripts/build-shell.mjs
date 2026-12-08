// Builds the shell into dist/shell: the main process as a module, and the preload as one CommonJS file, which is what
// a sandboxed window can load.

import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const shared = {
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  target: 'node24',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'warning',
};

export async function buildShell() {
  await Promise.all([
    build({ ...shared, entryPoints: ['shell/main.ts'], format: 'esm', outfile: 'dist/shell/main.mjs' }),
    build({ ...shared, entryPoints: ['shell/preload.ts'], format: 'cjs', outfile: 'dist/shell/preload.cjs' }),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildShell();
