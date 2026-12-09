// Takes the contract from the engine's repository. The engine declares the API the apps reach it through; `contract/`
// here is that declaration as this app was written against it, so the app builds and is checked without the engine's
// sources. It is never edited here: a change is made in the engine's repository and taken with
// `npm run contract:take`, from the engine's checkout beside this one or the folder given as the argument.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const engine = path.resolve(
  process.argv[2] ?? process.env.MURMELLO_ENGINE_CHECKOUT ?? path.join(root, '..', 'murmello-engine'),
);
const from = path.join(engine, 'contract');
const to = path.join(root, 'contract');

if (!existsSync(path.join(from, 'src', 'version.ts'))) {
  console.error(`The engine's repository isn't checked out at ${engine}. Name its folder as the argument.`);
  process.exit(1);
}

const git = (...args) => execFileSync('git', ['-C', engine, ...args], { encoding: 'utf8' }).trim();
// The commit the contract is as of; `+` when the engine's checkout holds changes to it that no commit has yet.
const commit = `${git('rev-parse', 'HEAD')}${git('status', '--porcelain', '--', 'contract') ? '+' : ''}`;

rmSync(path.join(to, 'src'), { recursive: true, force: true });
cpSync(path.join(from, 'src'), path.join(to, 'src'), { recursive: true });

// What the copy offers and what it needs are the source's own.
const theirs = JSON.parse(readFileSync(path.join(from, 'package.json'), 'utf8'));
const ours = JSON.parse(readFileSync(path.join(to, 'package.json'), 'utf8'));
ours.exports = theirs.exports;
ours.dependencies = theirs.dependencies;
writeFileSync(path.join(to, 'package.json'), `${JSON.stringify(ours, null, 2)}\n`);

writeFileSync(
  path.join(to, 'source.json'),
  `${JSON.stringify({ repository: 'https://github.com/murmello/murmello-engine', commit }, null, 2)}\n`,
);

const version = /generation:\s*(\d+),\s*revision:\s*(\d+)/.exec(
  readFileSync(path.join(to, 'src', 'version.ts'), 'utf8'),
);
console.log(`Took contract ${version ? `${version[1]}.${version[2]}` : ''} as of ${commit}.`);
if (commit.endsWith('+'))
  console.log('The engine’s checkout holds contract changes not committed yet: take it again once they are.');
