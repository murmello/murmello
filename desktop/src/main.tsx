import { showApp } from './page.tsx';

if (import.meta.env.DEV) void import('./dev/aligner.ts').then((aligner) => aligner.install());

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root to draw in.');

await showApp(root);
