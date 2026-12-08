import { shell } from '../lib/shell.ts';
import type { Profile, ProfileSource } from '../model/profiles.ts';
import { call, EngineError } from './client.ts';
import { type Json, number, object, objects, string, strings } from './json.ts';

/** A machine's profiles, through its engine's routes (`contract/src/profile-routes.ts`). */

const text = (value: unknown, key: string): string | null => string(value, key) ?? null;

function profileOf(read: Json | undefined): Profile | null {
  const id = string(read, 'id');
  if (!read || !id) return null;
  const account = object(read, 'account');
  const holds = object(read, 'holds');
  const signIn = object(read, 'signIn');
  return {
    id,
    name: string(read, 'name') ?? id,
    own: read.own === true,
    workspace: read.workspace === true,
    directory: string(read, 'directory') ?? '',
    agents: number(read, 'agents') ?? 0,
    account: account
      ? {
          signedIn: account.signedIn === true,
          method: text(account, 'method'),
          email: text(account, 'email'),
          organization: text(account, 'organization'),
          subscription: text(account, 'subscription'),
        }
      : null,
    holds: {
      instructions: holds?.instructions === true,
      skills: strings(holds, 'skills'),
      subagents: strings(holds, 'subagents'),
      commands: strings(holds, 'commands'),
      plugins: strings(holds, 'plugins'),
      servers: strings(holds, 'servers'),
    },
    signIn: signIn ? { url: text(signIn, 'url') } : null,
  };
}

const path = (id: string, rest = '') => `/v1/profiles/${encodeURIComponent(id)}${rest}`;

async function one(asked: Promise<unknown>): Promise<Profile> {
  const profile = profileOf(object(await asked, 'profile'));
  if (!profile) throw new EngineError('invalid_request');
  return profile;
}

export function profileSource(): ProfileSource {
  return {
    async list(machine) {
      const read = await call('GET', '/v1/profiles', undefined, machine);
      return objects(read, 'profiles').flatMap((each) => {
        const profile = profileOf(each);
        return profile ? [profile] : [];
      });
    },
    read: (machine, id) => one(call('GET', path(id), undefined, machine)),
    create: (machine, name, from) => one(call('POST', '/v1/profiles', { name, ...(from ? { from } : {}) }, machine)),
    rename: (machine, id, name) => one(call('PATCH', path(id), { name }, machine)),
    async remove(machine, id) {
      await call('DELETE', path(id), undefined, machine);
    },
    async signIn(machine, id) {
      return text(object(await call('POST', path(id, '/sign-in'), undefined, machine), 'signIn'), 'url');
    },
    async giveCode(machine, id, code) {
      await call('POST', path(id, '/sign-in/code'), { code }, machine);
    },
    async cancelSignIn(machine, id) {
      await call('DELETE', path(id, '/sign-in'), undefined, machine);
    },
    async signOut(machine, id) {
      await call('POST', path(id, '/sign-out'), undefined, machine);
    },
    shows: (machine) => machine === 'this' && shell() !== null,
    show: (profile) => shell()?.showInFolder(profile.directory),
    open(url) {
      if (!/^https:\/\//i.test(url)) return;
      const app = shell();
      if (app) app.openOutside(url);
      else window.open(url, '_blank', 'noopener');
    },
  };
}
