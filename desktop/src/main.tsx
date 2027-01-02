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
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { followMachines } from './engine/client.ts';
import { createEngineSource } from './engine/source.ts';
import { restoreUI } from './model/ui.ts';
import { SourceProvider } from './world.tsx';

if (import.meta.env.DEV) void import('./dev/aligner.ts').then((aligner) => aligner.install());

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root to draw in.');

await followMachines();
restoreUI({ screen: 'needs-you' });
createRoot(root).render(
  <StrictMode>
    <SourceProvider value={createEngineSource()}>
      <App />
    </SourceProvider>
  </StrictMode>,
);
