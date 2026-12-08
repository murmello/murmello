/**
 * Opening an agent's work in an editor on this computer: the editors offered where it has them, found by their bundle
 * identifiers through Spotlight, and a folder or a file opened in the one picked.
 */

import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Editor, Outcome } from './bridge.ts';
import { fromHome } from './folders.ts';

/** The editors offered when installed, in this order, each by the bundle identifiers it ships under. */
export const EDITORS: readonly (Editor & { bundles: readonly string[] })[] = [
  { id: 'vscode', name: 'VS Code', bundles: ['com.microsoft.VSCode', 'com.microsoft.VSCodeInsiders'] },
  { id: 'cursor', name: 'Cursor', bundles: ['com.todesktop.230313mzl4w4u92'] },
  { id: 'zed', name: 'Zed', bundles: ['dev.zed.Zed'] },
  { id: 'windsurf', name: 'Windsurf', bundles: ['com.exafunction.windsurf'] },
  { id: 'xcode', name: 'Xcode', bundles: ['com.apple.dt.Xcode'] },
];

/** Where an app with this bundle identifier is installed, as Spotlight finds it; null when it isn't. */
export function findApp(bundle: string): string | null {
  try {
    const found = execFileSync('/usr/bin/mdfind', [`kMDItemCFBundleIdentifier == '${bundle.replace(/'/g, '')}'`], {
      encoding: 'utf8',
      timeout: 3000,
    });
    return found.split('\n').find((line) => line.endsWith('.app')) ?? null;
  } catch {
    return null;
  }
}

/** The editors this computer has, each with where its app is: `find` answers for a bundle identifier. */
export function installed(find: (bundle: string) => string | null): (Editor & { app: string })[] {
  return EDITORS.flatMap((editor) => {
    const app = editor.bundles.map(find).find((found) => found !== null);
    return app ? [{ id: editor.id, name: editor.name, app }] : [];
  });
}

/** Opens `asked` (a path on this computer, `~` the person's own folder) in the editor `id`: `editor_missing` when it
 *  hasn't it, `path_missing` when nothing is there, `open_failed` when macOS couldn't open it. */
export async function openIn(
  id: unknown,
  asked: unknown,
  home: string,
  find: (bundle: string) => string | null,
  open: (app: string, target: string) => Promise<void> = launch,
): Promise<Outcome<{ name: string; path: string }>> {
  const editor = installed(find).find((each) => each.id === id);
  if (!editor) return { failed: 'editor_missing' };
  if (typeof asked !== 'string' || !asked) return { failed: 'path_missing' };
  const target = path.resolve(fromHome(asked, home));
  if (!path.isAbsolute(fromHome(asked, home)) || !existsSync(target)) return { failed: 'path_missing' };
  try {
    await open(editor.app, target);
  } catch {
    return { failed: 'open_failed' };
  }
  return { done: { name: editor.name, path: asked } };
}

/** macOS's `open`, with the app named: never a shell, and the path given as the one argument it is. */
function launch(app: string, target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/open', ['-a', app, target], (error) => (error ? reject(error) : resolve()));
  });
}
