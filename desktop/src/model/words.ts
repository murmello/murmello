const said: Record<string, string> = {
  engine_unreachable:
    'Murmello can’t reach its engine on this machine. It starts again on its own; try again in a moment.',
  unauthorized: 'This app isn’t let in by the engine any more. Quit Murmello and open it again.',
  invalid_request: 'That wasn’t something Murmello could do. Try again.',
  route_not_found: 'The engine on that machine is older than this app, and can’t do that yet. Update Murmello there.',
  machine_host_invalid: 'Type the machine as SSH reaches it: a name, an alias from your SSH config, or user@host.',
  machine_exists: 'That machine is added already.',
  machine_name_invalid: 'Give it a name.',
  machine_not_found: 'That machine isn’t here anymore.',
  machine_password_refused:
    'That password wasn’t accepted there. Check it, and the user name the machine was added with.',
  machine_sign_in_failed:
    'The sign-in didn’t go through. Check that the machine is on and that SSH is turned on there.',
  machine_key_failed: 'This computer’s key couldn’t be made.',
  engine_update_failed: 'The engine couldn’t be updated. The machine’s card says why.',
  pairing_ssh_off: 'No SSH server answers on this computer, so a phone can’t reach it.',
  pairing_unsupported: 'Pairing a phone isn’t there on Windows yet.',
  pairing_failed: 'The pairing couldn’t be set up: ~/.ssh/authorized_keys couldn’t be written.',
  agent_not_found: 'That agent is gone.',
  branching_full: 'As many as its owner allows were started from it. Stop one of yours first.',
  branching_needs_sandbox: 'Only a session that runs in a sandbox, in a terminal, can be branched by others.',
  agent_state_conflict: 'The agent changed state. Try again.',
  agent_not_running: 'This agent isn’t running. Start it first.',
  agent_not_ended: 'Archive this agent first.',
  agent_busy: 'This agent is working on something. Try again when it has finished.',
  agent_unavailable: 'This agent can’t be reached right now.',
  runtime_missing: 'That coding agent isn’t installed on this machine.',
  runtime_too_old: 'That coding agent is older than Murmello can drive. Update it, then try again.',
  profile_not_found: 'That profile isn’t there anymore.',
  profile_is_own: 'Those are your own settings: Murmello leaves them as they are.',
  profile_is_workspace: 'That is the Workspace agent’s profile: it is renamed and deleted by no one.',
  profile_in_use: 'An agent is on that profile, archived ones included. Delete those agents first.',
  profile_failed: 'The profile couldn’t be made. Check the disk has room, then try again.',
  sign_in_failed: 'Claude Code’s sign-in didn’t start. Try again in a moment.',
  sign_in_not_started: 'That sign-in ended. Start it again.',
  sign_out_failed: 'Claude Code didn’t sign it out. Try again in a moment.',
  folder_not_found: 'That folder isn’t there anymore.',
  not_a_repository: 'That folder isn’t a git repository.',
  worktree_failed: 'The worktree couldn’t be made. Check the repository, then try again.',
  terminal_not_found: 'That shell has closed.',
  terminal_waiting: 'It is waiting for an answer. Answer it in its terminal, then send this again.',
  terminal_unavailable:
    'It couldn’t be typed in: its program has ended, or hasn’t started yet. Check its terminal, then send this again.',
  files_path_invalid: 'That isn’t a file or folder in this agent’s folder.',
  file_not_found: 'That file or folder isn’t there anymore.',
  files_not_a_folder: 'That’s a file, not a folder. Open it to see what’s in it.',
  files_not_a_file: 'That’s a folder, not a file. Open it to see its files.',
  files_exists: 'Something there already has that name. Pick another.',
  files_changed: 'The file changed since you opened it. Open it again to see what’s there now.',
  files_not_sent: 'Murmello on that machine is older than this app, and can’t send files yet. Update Murmello there.',
  file_not_kept: 'The file didn’t get here whole. Check this computer has room, then try again.',
  machine_unreachable: 'That machine isn’t reached right now. Try again once it is connected.',
  files_unavailable: 'This agent’s files couldn’t be read right now. Try again in a moment.',
  file_too_large: 'That file is over 20 MB, too large to save here.',
  attachment_too_large: 'That file is over 20 MB, too large to add.',
  attachment_name_invalid: 'That file’s name can’t be used. Rename it, then add it again.',
  git_failed: 'Git couldn’t do that. Try again in a moment.',
  git_branch_not_found: 'That branch isn’t there anymore.',
  git_commit_not_found: 'That commit isn’t there anymore.',
  git_branch_in_use: 'That branch is checked out in another folder.',
  git_changes_in_the_way: 'Changes that aren’t committed would be overwritten. Commit or discard them first.',
  git_branch_exists: 'A branch already has that name.',
  git_branch_name_invalid: 'Git doesn’t take a branch of that name.',
  git_branch_current: 'The folder is on that branch. Switch to another first.',
  git_uncommitted: 'Something isn’t committed. Commit or discard it first.',
  git_worktree_in_use: 'An agent works in that worktree. End it first.',
  git_conflicts: 'It stopped at a conflict, so nothing was changed.',
  git_nothing_to_commit: 'Nothing changed, so there’s nothing to commit.',
  git_commit_refused: 'Git refused the commit: a hook or a conflict stopped it.',
  git_file_not_changed: 'That file didn’t change.',
  git_hunk_changed: 'That part changed meanwhile. Look again, then try again.',
  git_behind: 'The remote has commits this branch doesn’t. Pull first, then push.',
  git_no_remote: 'This repository has no remote to reach.',
  git_remote_refused:
    'The remote didn’t accept who you are. Sign in to it with git on this computer (or `gh auth login`), then try again.',
  git_merge_refused: 'GitHub didn’t merge it: a check, a review or a conflict is in the way.',
  gh_missing:
    'Opening a pull request needs the GitHub CLI. Install it with `brew install gh`, then sign in with `gh auth login`.',
  gh_signed_out: 'The GitHub CLI isn’t signed in. Run `gh auth login`, then try again.',
  orchestrator_needs_sandbox:
    'Only a program in Murmello’s own sandbox can lead others. Start a new agent sandboxed, in a terminal.',
  sandbox_changed: 'The repository asks for something else now. Look at it again.',
  computer_unavailable: 'This computer can’t do that: it takes a Mac, with a Murmello that has computer use.',
  repository_not_found: 'That repository isn’t there. Choose its folder on this machine.',
  repository_name_taken: 'It already holds a repository of that name.',
  repository_failed: 'The repository couldn’t be copied for it. Check its address and that the disk has room.',
  repositories_need_sandbox: 'Several repositories need a program in a sandbox of Murmello’s.',
  not_a_workspace: 'This agent was started in one folder, so it can’t be given another repository.',
  set_not_found: 'That set isn’t there anymore.',
  set_without_origin: 'A repository in it has no remote, so the team couldn’t find it. Add one, then share it.',
  set_not_shared: 'The repository’s file of sets couldn’t be written.',
  question_answered: 'That was answered already.',
  no_worktree: 'This agent works in its folder itself, not in a worktree.',
  worktree_dirty: 'The worktree has changes that aren’t committed yet. Commit them first.',
  no_base: 'The branch this worktree lands on is gone.',
  merge_failed: 'Landing the work failed. Try again in a moment.',
  update_failed: 'Bringing in the base’s changes failed. Try again in a moment.',
};

export function errorWords(code: string): string {
  return said[code] ?? 'Something went wrong. Try again in a moment.';
}

export function conversationWords(code: string): string {
  switch (code) {
    case 'agent_unavailable':
    case 'agent_not_found':
      return 'The agent isn’t running. Start it again to carry on.';
    case 'mode_invalid':
      return 'That mode couldn’t be set.';
    case 'model_invalid':
      return 'That model couldn’t be set.';
    case 'approval_answered':
      return 'That was answered already.';
    case 'approval_unknown':
      return 'That isn’t waiting for an answer any more.';
    case 'protocol_unsupported':
      return 'This app and the engine don’t speak the same version. Update Murmello.';
    case 'forbidden':
      return 'That isn’t allowed here.';
    default:
      return 'That didn’t go through. Try again.';
  }
}
