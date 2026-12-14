import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Editor, Outcome } from './bridge.ts';
import { fromHome } from './folders.ts';

export const EDITORS: readonly (Editor & { bundles: readonly string[] })[] = [
  { id: 'vscode', name: 'VS Code', bundles: ['com.microsoft.VSCode', 'com.microsoft.VSCodeInsiders'] },
  { id: 'cursor', name: 'Cursor', bundles: ['com.todesktop.230313mzl4w4u92'] },
  { id: 'zed', name: 'Zed', bundles: ['dev.zed.Zed'] },
  { id: 'windsurf', name: 'Windsurf', bundles: ['com.exafunction.windsurf'] },
  { id: 'xcode', name: 'Xcode', bundles: ['com.apple.dt.Xcode'] },
];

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

export function installed(find: (bundle: string) => string | null): (Editor & { app: string })[] {
  return EDITORS.flatMap((editor) => {
    const app = editor.bundles.map(find).find((found) => found !== null);
    return app ? [{ id: editor.id, name: editor.name, app }] : [];
  });
}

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

function launch(app: string, target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/open', ['-a', app, target], (error) => (error ? reject(error) : resolve()));
  });
}
