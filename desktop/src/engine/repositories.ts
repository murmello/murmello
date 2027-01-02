import type {
  Access,
  MountedRepository,
  RepositoryHeld,
  RepositoryNamed,
  RepositorySource,
  RepositoryWait,
} from '../model/repositories.ts';
import { agentPath, call } from './client.ts';
import { type Json, object, objects, string } from './json.ts';

const accessOf = (said: Json): Access => (string(said, 'access') === 'rw' ? 'rw' : 'ro');

export const mountsOf = (record: Json): MountedRepository[] =>
  objects(object(record, 'workspace'), 'mounts').map((each) => ({
    name: string(each, 'name') ?? '',
    access: accessOf(each),
    source: string(each, 'source') ?? '',
    branch: string(each, 'branch') ?? null,
  }));

export const repositoryWaitsOf = (record: Json): RepositoryWait[] =>
  objects(record, 'waitingRepositories').map((each) => {
    const since = Date.parse(string(each, 'since') ?? '');
    return {
      id: string(each, 'id') ?? '',
      asked: string(each, 'asked') ?? '',
      access: accessOf(each),
      reason: string(each, 'reason') ?? null,
      folder: string(each, 'folder') ?? null,
      origin: string(each, 'origin') ?? null,
      since: Number.isNaN(since) ? null : since,
    };
  });

export const heldOf = (said: unknown): RepositoryHeld[] =>
  objects(said, 'repositories').map((each) => ({
    path: string(each, 'path') ?? '.',
    modified: each.modified === true,
  }));

const namedOf = (said: Json): RepositoryNamed => {
  const folder = string(said, 'folder');
  const origin = string(said, 'origin');
  return { ...(folder ? { folder } : {}), ...(origin ? { origin } : {}), access: accessOf(said) };
};

const setPath = (name: string, rest = '') => `/v1/repository-sets/${encodeURIComponent(name)}${rest}`;

export const repositorySource = (show: RepositorySource['show']): RepositorySource => ({
  show,
  async answer(agent, id, answer) {
    await call('POST', agentPath(agent, '/repositories/answer'), { id, ...answer });
  },
  async sets(folder, machine) {
    const said = await call('GET', `/v1/repository-sets?${new URLSearchParams({ folder })}`, undefined, machine);
    return {
      sets: objects(said, 'sets').map((each) => ({
        name: string(each, 'name') ?? '',
        shared: each.shared === true,
        repositories: objects(each, 'repositories').map(namedOf),
      })),
      problem: string(said, 'problem') ?? null,
    };
  },
  async keepSet(name, repositories, machine) {
    await call('PUT', setPath(name), { repositories }, machine);
  },
  async shareSet(name, folder, machine) {
    return string(await call('POST', setPath(name, '/share'), { folder }, machine), 'file') ?? '';
  },
});
