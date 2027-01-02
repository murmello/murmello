import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FuseV1Options, FuseVersion, flipFuses } from '@electron/fuses';
import { notarize } from '@electron/notarize';
import { sign } from '@electron/osx-sign';
import { packager } from '@electron/packager';

const NAME = 'Murmello';
const IDENTIFIER = 'io.github.murmello.desktop';
const TARGET = 'darwin-arm64';
const USES = {
  NSCameraUsageDescription: 'Pages you open in Murmello can use the camera when you allow them to.',
  NSMicrophoneUsageDescription:
    'Murmello listens while you dictate, and pages you open in it can use the microphone when you allow them to.',
  NSAudioCaptureUsageDescription: 'Pages you open in Murmello can record sound when you allow them to.',
  NSBluetoothAlwaysUsageDescription: 'Pages you open in Murmello can ask to use Bluetooth.',
  NSBluetoothPeripheralUsageDescription: 'Pages you open in Murmello can ask to use Bluetooth.',
};

if (process.platform !== 'darwin' || process.arch !== 'arm64')
  throw new Error('The app is packaged on a Mac with Apple silicon.');

const root = fileURLToPath(new URL('..', import.meta.url));
const checkout = path.join(root, '..');
const dist = path.join(root, 'dist');
const identity = process.env.MURMELLO_SIGN_IDENTITY || null;
const notaryProfile = process.env.MURMELLO_NOTARY_PROFILE || null;
if (notaryProfile && !identity) throw new Error('Only a signed app is notarized: set MURMELLO_SIGN_IDENTITY too.');

const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const run = (program, args, cwd = root) => execFileSync(program, args, { cwd, stdio: 'inherit' });
const work = mkdtempSync(path.join(tmpdir(), 'murmello-package-'));

function engineRelease() {
  const named = process.env.MURMELLO_ENGINE_RELEASE;
  if (named) return path.resolve(named);
  const engine = process.env.MURMELLO_ENGINE_CHECKOUT ?? path.join(checkout, '..', 'murmello-engine');
  const release = path.join(work, 'engine-release');
  run(process.execPath, [path.join(engine, 'engine', 'release', 'package.mjs'), release], engine);
  return release;
}

function signEngine(folder, list) {
  const built = list.targets[TARGET];
  const archive = path.join(folder, built.file);
  const unpacked = path.join(work, 'engine-unpacked');
  mkdirSync(unpacked);
  run('tar', ['-xzf', archive, '-C', unpacked]);
  for (const program of ['murmello-engine', 'murmello-computer'])
    run('codesign', [
      '--force',
      '--options',
      'runtime',
      '--timestamp',
      '--sign',
      identity,
      path.join(unpacked, program),
    ]);
  run('tar', ['--no-mac-metadata', '-czf', archive, '-C', unpacked, '.']);
  built.sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
}

function stageEngine() {
  const release = engineRelease();
  const list = JSON.parse(readFileSync(path.join(release, 'release.json'), 'utf8'));
  if (!list.targets?.[TARGET]) throw new Error(`The engine's release in ${release} has no build for ${TARGET}.`);
  const folder = path.join(work, 'engine');
  mkdirSync(folder);
  for (const file of ['install.sh', ...Object.values(list.targets).map((each) => each.file)])
    cpSync(path.join(release, file), path.join(folder, file));
  if (identity) signEngine(folder, list);
  writeFileSync(path.join(folder, 'release.json'), `${JSON.stringify(list, null, 2)}\n`);
  return folder;
}

function stageApp() {
  const folder = path.join(work, 'app');
  for (const part of ['shell', 'ui'])
    cpSync(path.join(dist, part), path.join(folder, 'dist', part), {
      recursive: true,
      filter: (from) => !from.endsWith('.map'),
    });
  const manifest = { name: 'murmello', productName: NAME, version, type: 'module', main: 'dist/shell/main.mjs' };
  writeFileSync(path.join(folder, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return folder;
}

function stageDictation() {
  const built = path.join(dist, 'native', 'murmello-dictation');
  if (!existsSync(built))
    throw new Error('The dictation helper was not built. It needs the Swift that comes with Xcode.');
  const folder = path.join(work, 'dictation');
  mkdirSync(folder);
  cpSync(built, path.join(folder, 'murmello-dictation'));
  return folder;
}

const entitlementsOf = (app, file) => {
  const named = (name) => path.join(root, 'packaging', `${name}.entitlements`);
  if (file === app || path.basename(file) === `${NAME} Helper.app`) return named('app');
  return path.basename(file).startsWith(`${NAME} Helper`) ? named('helper') : [];
};

try {
  run('npm', ['run', 'build']);
  const engine = stageEngine();
  const [folder] = await packager({
    dir: stageApp(),
    out: path.join(work, 'out'),
    name: NAME,
    appBundleId: IDENTIFIER,
    appVersion: version,
    buildVersion: version,
    appCategoryType: 'public.app-category.developer-tools',
    extendInfo: USES,
    icon: path.join(root, 'assets', 'icon', 'icon.icns'),
    extraResource: [engine, stageDictation()],
    electronVersion: JSON.parse(readFileSync(path.join(checkout, 'node_modules', 'electron', 'package.json'), 'utf8'))
      .version,
    platform: 'darwin',
    arch: 'arm64',
    asar: true,
    prune: false,
    quiet: true,
  });
  const app = path.join(folder, `${NAME}.app`);
  const resources = path.join(app, 'Contents', 'Resources');
  cpSync(path.join(folder, 'LICENSE'), path.join(resources, 'LICENSE.electron.txt'));
  cpSync(path.join(folder, 'LICENSES.chromium.html'), path.join(resources, 'LICENSES.chromium.html'));
  for (const file of ['LICENSE', 'NOTICE']) cpSync(path.join(checkout, file), path.join(resources, file));

  await flipFuses(app, {
    version: FuseVersion.V1,
    strictlyRequireAllFuses: true,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: identity !== null,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    [FuseV1Options.WasmTrapHandlers]: true,
  });

  if (identity) {
    await sign({
      app,
      identity,
      platform: 'darwin',
      preAutoEntitlements: false,
      identityValidation: identity !== '-',
      optionsForFile: (file) => ({ hardenedRuntime: true, entitlements: entitlementsOf(app, file) }),
    });
  } else run('codesign', ['--force', '--deep', '--sign', '-', app]);
  run('codesign', ['--verify', '--deep', '--strict', app]);
  if (notaryProfile) await notarize({ appPath: app, keychainProfile: notaryProfile });

  const made = path.join(dist, 'mac', `${NAME}.app`);
  rmSync(made, { recursive: true, force: true });
  mkdirSync(path.dirname(made), { recursive: true });
  renameSync(app, made);
  console.log(
    `${made} is ${identity ? 'signed' : 'not signed, for this Mac only'}${notaryProfile ? ' and notarized' : ''}.`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
