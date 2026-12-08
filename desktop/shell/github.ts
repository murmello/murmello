import { execFile } from 'node:child_process';
import type { GitHubState, Outcome } from './bridge.ts';

/**
 * GitHub on this computer, as its GitHub CLI (`gh`) is signed in: pull requests and pushes go through it, so the app
 * keeps no GitHub token of its own. A person whose CLI isn't signed in gives it a token here, and the CLI keeps it (in
 * the login keychain), and git is set to sign in with it too (`gh auth setup-git`).
 */

/** An app started from the Dock gets a short PATH: where Homebrew and the like put `gh` is looked in too. */
const PATH = [process.env.PATH ?? '', '/opt/homebrew/bin', '/usr/local/bin', `${process.env.HOME ?? ''}/.local/bin`]
  .filter(Boolean)
  .join(':');

function gh(args: string[], input?: string): Promise<{ ok: boolean; out: string; err: string; missing: boolean }> {
  return new Promise((resolve) => {
    const child = execFile(
      'gh',
      args,
      { env: { ...process.env, PATH, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }, timeout: 20_000 },
      (error, out, err) =>
        resolve({
          ok: !error,
          out: String(out).trim(),
          err: String(err).trim(),
          missing: (error as NodeJS.ErrnoException | null)?.code === 'ENOENT',
        }),
    );
    if (input !== undefined) child.stdin?.end(input);
  });
}

export async function gitHubState(): Promise<GitHubState> {
  const status = await gh(['auth', 'status', '--hostname', 'github.com']);
  if (status.missing) return { cli: 'missing', login: null };
  if (!status.ok) return { cli: 'signed-out', login: null };
  const user = await gh(['api', 'user', '--jq', '.login']);
  return { cli: 'ready', login: user.ok && user.out ? user.out : null };
}

/** Signs the GitHub CLI in with a token (a classic or fine-grained personal access token), and git with it. */
export async function connectGitHub(token: string): Promise<Outcome<GitHubState>> {
  const given = token.trim();
  if (!given || /\s/.test(given)) return { failed: 'issues_fields_missing' };
  const login = await gh(['auth', 'login', '--hostname', 'github.com', '--with-token'], `${given}\n`);
  if (login.missing) return { failed: 'github_cli_missing' };
  if (!login.ok)
    return { failed: /401|bad credentials|invalid/i.test(login.err) ? 'issues_unauthorized' : 'issues_failed' };
  await gh(['auth', 'setup-git', '--hostname', 'github.com']);
  return { done: await gitHubState() };
}
