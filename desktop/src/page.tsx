import '@fontsource-variable/inter';
import '@fontsource-variable/geist-mono';
import './design/tokens.css';
import './design/base.css';
import './design/icons.css';
import './design/kit.css';
import './design/app.css';
import './design/app-level.css';
import './design/computer.css';
import './design/sandbox.css';
import './design/cloud.css';
import './design/environments.css';
import './design/fleet.css';
import './design/phone.css';
import './design/share.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { followMachines, type MachineSource, placeAgent } from './engine/client.ts';
import { createEngineSource } from './engine/source.ts';
import { setWebPage, type WebPage } from './lib/web.ts';
import { setRunners } from './model/runners.ts';
import { restoreUI } from './model/ui.ts';
import { SharedSession } from './share/SharedSession.tsx';
import { SourceProvider } from './world.tsx';

export async function showApp(root: HTMLElement, page?: WebPage): Promise<void> {
  if (page) setWebPage(page);
  if (page?.runners) setRunners(page.runners);
  await followMachines(page?.machines);
  restoreUI({ screen: 'home' });
  createRoot(root).render(
    <StrictMode>
      <SourceProvider value={createEngineSource()}>
        <App />
      </SourceProvider>
    </StrictMode>,
  );
}

export interface SharedPage {
  machines: MachineSource;
  machine: string;
  agent: string;
  expires: number;
}

export async function showShared(root: HTMLElement, page: SharedPage): Promise<void> {
  placeAgent(page.agent, page.machine);
  await followMachines(page.machines);
  createRoot(root).render(
    <StrictMode>
      <SharedSession machine={page.machine} agent={page.agent} expires={page.expires} />
    </StrictMode>,
  );
}
