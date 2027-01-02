export type Access = 'ro' | 'rw';

export interface MountedRepository {
  name: string;
  access: Access;
  source: string;
  branch: string | null;
}

export interface RepositoryWait {
  id: string;
  asked: string;
  access: Access;
  reason: string | null;
  folder: string | null;
  origin: string | null;
  since: number | null;
}

export interface RepositoryHeld {
  path: string;
  modified: boolean;
}

export interface RepositoryNamed {
  folder?: string;
  origin?: string;
  access: Access;
}

export interface RepositorySet {
  name: string;
  shared: boolean;
  repositories: RepositoryNamed[];
}

export type RepositoryAnswer = { answer: 'no' } | { answer: 'yes'; access?: Access; folder?: string };

export interface RepositorySource {
  show(agent: string, path: string): void;
  answer(agent: string, id: string, answer: RepositoryAnswer): Promise<void>;
  sets(folder: string, machine: string): Promise<{ sets: RepositorySet[]; problem: string | null }>;
  keepSet(name: string, repositories: RepositoryNamed[], machine: string): Promise<void>;
  shareSet(name: string, folder: string, machine: string): Promise<string>;
}

export const accessWords: Record<Access, string> = { rw: 'Can change', ro: 'Only reads' };

export const repositoryName = (said: string): string =>
  said
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .split(/[/:]/)
    .filter(Boolean)
    .at(-1) ?? said;

export const modifiedOf = (held: RepositoryHeld[], at: string | undefined): RepositoryHeld[] =>
  held.filter((each) => each.modified || each.path === at);

export function shownOf(held: RepositoryHeld[], at: string | undefined, byHand: boolean): string | undefined {
  const now = held.find((each) => each.path === at);
  if (now && (byHand || now.modified)) return now.path;
  return (held.find((each) => each.modified) ?? now ?? held[0])?.path;
}
