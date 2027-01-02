import type { ComponentType } from 'react';
import type { MachineSource } from '../engine/client.ts';
import type { Runners } from '../model/runners.ts';
import type { Agent } from '../model/types.ts';
import type { TabKind } from '../model/ui.ts';

export interface WebPage {
  machines: MachineSource & {
    retry(id: string): void;
    wake(id: string): Promise<void>;
    remove(id: string): Promise<void>;
  };
  AddMachine: ComponentType<{ done: () => void }>;
  Account: ComponentType;
  Team?: ComponentType;
  Integrations?: ComponentType;
  runners?: Runners;
  share?: (agent: Agent) => void;
  LeadsElsewhere?: ComponentType<{ agent: Agent }>;
}

const SHELL_TABS: readonly TabKind[] = ['web', 'issues'];
const GUEST_TABS: readonly TabKind[] = ['changes', 'files'];

let page: WebPage | null = null;

export const webPage = (): WebPage | null => page;
export const offersTab = (kind: TabKind, agent?: Pick<Agent, 'guest'>): boolean =>
  agent?.guest ? GUEST_TABS.includes(kind) : !page || !SHELL_TABS.includes(kind);
export const setWebPage = (given: WebPage): void => {
  page = given;
};
