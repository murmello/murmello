// `npm run dev`: the interface from its dev server, which reloads it as its sources are saved, in the shell's window.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { buildDictation } from './build-dictation.mjs';
import { buildShell } from './build-shell.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
// In Node, the `electron` package's export is the path of its program.
const electron = createRequire(import.meta.url)('electron');

const server = await createServer({ root });
await server.listen();
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('The dev server gave no address.');
await Promise.all([buildShell(), buildDictation()]);

const shell = spawn(electron, ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, MURMELLO_UI_URL: url, MURMELLO_DEV_CHECKOUT: path.basename(path.resolve(root, '..')) },
});
const end = async () => {
  await server.close();
  process.exit(shell.exitCode ?? 0);
};
shell.on('exit', end);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => shell.kill());
