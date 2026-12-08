import '@fontsource-variable/inter';
import '@fontsource-variable/geist-mono';
import './design/tokens.css';
import './design/base.css';
import './design/icons.css';
import './design/kit.css';
import './design/app.css';
import './design/app-level.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { followMachines } from './engine/client.ts';
import { createEngineSource } from './engine/source.ts';
import { restoreUI } from './model/ui.ts';
import { SourceProvider } from './world.tsx';

// The aligner, a design tool for the dev build only (Control-Option-G): left out of every other build.
if (import.meta.env.DEV) void import('./dev/aligner.ts').then((aligner) => aligner.install());

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root to draw in.');

// Where this machine's engine is, asked of the shell first, so the first read goes to it.
await followMachines();
restoreUI({ screen: 'needs-you' });
createRoot(root).render(
  <StrictMode>
    <SourceProvider value={createEngineSource()}>
      <App />
    </SourceProvider>
  </StrictMode>,
);
