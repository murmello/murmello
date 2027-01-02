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

const banner = {
  js: "import { createRequire as requireFrom } from 'node:module'; const require = requireFrom(import.meta.url);",
};

export async function buildShell() {
  await Promise.all([
    build({ ...shared, entryPoints: ['shell/main.ts'], format: 'esm', outfile: 'dist/shell/main.mjs', banner }),
    build({ ...shared, entryPoints: ['shell/preload.ts'], format: 'cjs', outfile: 'dist/shell/preload.cjs' }),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildShell();
