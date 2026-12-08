import { Button, Icon } from '../kit.tsx';
import { useStore } from '../model/store.ts';
import type { Agent, FolderNotice } from '../model/types.ts';
import { noticeKey, setNoticeAside, ui } from '../model/ui.ts';

/** The notices that pause an agent until its folder is back. */
export const pausing: readonly string[] = ['folder_missing_paused', 'folder_replaced_paused'];

/** What the engine said about an agent's folder, in words, the machine named. */
export function folderNoticeWords(code: string, machine: string): string {
  switch (code) {
    case 'folder_missing_paused':
      return `This agent’s folder was moved or deleted on ${machine}, so the agent is paused. Put the folder back to let it go on.`;
    case 'folder_replaced_paused':
      return `Another folder is now where this agent’s folder was on ${machine}, so the agent is paused.`;
    case 'folder_case_rename_ignored':
      return `The disk on ${machine} doesn’t tell names apart by case alone, so the agent’s rename of a file to the same name in other capitals didn’t happen. Rename it in two steps, through another name.`;
    case 'folder_read_only_changes_kept':
      return 'The agent changed files while it was away, but it may only read this folder, so they weren’t written here. They’re kept in its history.';
    default:
      return `${machine} said something about this agent’s folder.`;
  }
}

/** The newest of an agent's notices the person hasn't set aside, and that isn't `over`, if any. */
export function shownNotice(
  agent: Pick<Agent, 'id' | 'notices'>,
  setAside: readonly string[],
  over: (notice: FolderNotice) => boolean = () => false,
): FolderNotice | null {
  let newest: FolderNotice | null = null;
  for (const notice of agent.notices ?? []) {
    if (!setAside.includes(noticeKey(agent.id, notice.at)) && !over(notice) && (!newest || notice.at > newest.at))
      newest = notice;
  }
  return newest;
}

/** What the engine noticed about an agent's folder, over its conversation: the newest notice not set aside, until the
 *  person dismisses it. */
export function FolderNoticeBanner({ agent }: { agent: Agent }) {
  const setAside = useStore(ui, (state) => state.setAside);
  const notice = shownNotice(agent, setAside);
  if (!notice) return null;
  const paused = pausing.includes(notice.code);
  const where = notice.to ? `${notice.path} → ${notice.to}` : notice.path;
  return (
    <div className="banner warn folder-notice" role="group" aria-label="About this agent’s folder">
      <Icon name={paused ? 'pause' : 'folder'} />
      <div className="grow">
        <span>{folderNoticeWords(notice.code, 'this machine')}</span>
        {where ? <small className="clip">{where}</small> : null}
      </div>
      <Button kind="quiet" small onClick={() => setNoticeAside(agent.id, notice.at)}>
        Dismiss
      </Button>
    </div>
  );
}
