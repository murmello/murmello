import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

const NAME = 'Murmello';
const IDENTIFIER = 'io.github.murmello.desktop.dev';

export function devProgram() {
  const electron = require('electron');
  if (process.platform !== 'darwin') return electron;

  const home = path.join(root, 'dist', 'dev');
  const app = path.join(home, `${NAME}.app`);
  const program = path.join(app, 'Contents', 'MacOS', path.basename(electron));
  const icon = path.join(root, 'assets', 'icon', 'icon.icns');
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
