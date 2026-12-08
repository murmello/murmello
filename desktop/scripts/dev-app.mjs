// The program `npm run dev` runs the shell in. On a Mac that is a copy of Electron's own app, kept in dist/dev as
// Murmello.app with Murmello's name, identifier and icon in its bundle: the Dock, the app switcher and the menu bar
// read those from the bundle, so Electron's own would say Electron and wear its atom. The program inside keeps
// Electron's name, which is how the shell knows it runs from the sources (`app.isPackaged`), and is not signed again:
// the keychain knows it by its own signature, so what the shell sealed there stays readable. The copy is made again
// when Electron's version, the icon or the name changes. Elsewhere the program is Electron's as installed.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

const NAME = 'Murmello';
/** The copy's own identifier. Under Electron's, the system would take it for every other Electron on this computer:
 *  a notice would carry Electron's name, and what a person allowed one would count for all. */
const IDENTIFIER = 'io.github.murmello.desktop.dev';

export function devProgram() {
  // In Node, the `electron` package's export is the path of its program.
  const electron = require('electron');
  if (process.platform !== 'darwin') return electron;

  const home = path.join(root, 'dist', 'dev');
  const app = path.join(home, `${NAME}.app`);
  const program = path.join(app, 'Contents', 'MacOS', path.basename(electron));
  const icon = path.join(root, 'assets', 'icon', 'icon.icns');
  // What the copy is made from: while none of it has changed, the copy stands.
  const from = [
    require('electron/package.json').version,
    createHash('sha256').update(readFileSync(icon)).digest('hex'),
    NAME,
    IDENTIFIER,
  ].join(' ');
  const made = path.join(home, 'made-from');
  if (existsSync(program) && existsSync(made) && readFileSync(made, 'utf8') === from) return program;

  rmSync(made, { force: true });
  rmSync(app, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
  // The system's own copy, which clones each file where the disk can (`-c`), so the copy takes no room of its own:
  // Node's writes every file out again, a quarter of a gigabyte. Links are kept as links, as a framework needs.
  execFileSync('/bin/cp', ['-Rc', path.resolve(electron, '..', '..', '..'), app]);
  const plist = path.join(app, 'Contents', 'Info.plist');
  for (const [key, value] of [
    ['CFBundleName', NAME],
    ['CFBundleDisplayName', NAME],
    ['CFBundleIdentifier', IDENTIFIER],
  ])
    execFileSync('/usr/bin/plutil', ['-replace', key, '-string', value, plist]);
  copyFileSync(icon, path.join(app, 'Contents', 'Resources', 'electron.icns'));
  writeFileSync(made, from);
  return program;
}
