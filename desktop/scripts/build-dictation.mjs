// Builds the dictation helper (native/dictation) into dist/native, where the shell finds it in a run from the sources
// and a packaged app takes it from. It is a Mac program, compiled by the Swift that comes with Xcode or its Command
// Line Tools. Where there is no Mac or no Swift the app is built without it, and its microphone says dictation is
// missing.

import { execFile } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, 'native', 'dictation', 'main.swift');
const built = path.join(root, 'dist', 'native', 'murmello-dictation');
/** The oldest macOS the helper starts on. Its recognizer needs macOS 26; on an older one it says so and ends. */
const OLDEST = '13.0';

const changed = async (file) => (await stat(file).catch(() => null))?.mtimeMs ?? 0;

export async function buildDictation() {
  if (process.platform !== 'darwin') return;
  // Built already from these sources: nothing to do, so a run from the sources starts at once.
  if ((await changed(built)) > Math.max(await changed(source), await changed(fileURLToPath(import.meta.url)))) return;
  await mkdir(path.dirname(built), { recursive: true });
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  try {
    await promisify(execFile)('xcrun', [
      'swiftc',
      '-O',
      '-swift-version',
      '5',
      '-target',
      `${arch}-apple-macos${OLDEST}`,
      // The compiler's cache of the system's modules stays in the project, beside its other tools' caches.
      '-module-cache-path',
      path.join(root, 'node_modules', '.cache', 'swift-modules'),
      '-o',
      built,
      source,
    ]);
  } catch (problem) {
    console.warn(`The dictation helper was not built, so the app has no dictation:\n${problem.stderr || problem}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildDictation();
