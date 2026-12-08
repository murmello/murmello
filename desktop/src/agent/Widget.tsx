import { useEffect, useMemo, useRef, useState } from 'react';
import { shell } from '../lib/shell.ts';
import { setDraft } from '../model/ui.ts';

/** The app's colours and type a widget is drawn with, read from the page as it is now (light or dark). */
const TOKENS = [
  '--ink',
  '--t2',
  '--t3',
  '--island',
  '--well',
  '--sunk',
  '--line',
  '--line2',
  '--accent',
  '--ok',
  '--del',
  '--info',
  '--add',
  '--sans',
  '--mono',
];

/** What a widget may load: scripts from a few public libraries' hosts, fonts from Google's; nothing else. */
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://esm.sh",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  'img-src data: blob:',
  'connect-src https://cdn.jsdelivr.net https://esm.sh https://unpkg.com',
].join('; ');

/** The page a widget is drawn in: the app's tokens as variables, its type, and a few calls it may make of the app,
 *  by messages, since the frame can reach nothing else. Its height is told as it changes, so the frame fits it. */
function pageOf(code: string, id: string): string {
  const root = getComputedStyle(document.documentElement);
  const variables = TOKENS.map((name) => `${name}: ${root.getPropertyValue(name).trim()};`).join(' ');
  const scheme = root.colorScheme || 'light dark';
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<style>
:root { ${variables} color-scheme: ${scheme}; }
html, body { margin: 0; padding: 0; background: transparent; }
#murmello-widget { display: flow-root; }
body { font: 14px/1.5 var(--sans); color: var(--ink); overflow: hidden; }
svg { max-width: 100%; height: auto; }
button { font: inherit; color: inherit; background: none; border: 1px solid var(--line2); border-radius: 8px; padding: 6px 12px; cursor: pointer; }
button:hover { background: var(--well); }
input, select, textarea { font: inherit; color: var(--ink); background: var(--sunk); border: 1px solid var(--line2); border-radius: 8px; padding: 6px 10px; }
a { color: var(--info); }
</style></head><body><div id="murmello-widget">
${code}
</div>
<script>
(() => {
  const say = (message) => parent.postMessage({ murmelloWidget: ${JSON.stringify(id)}, ...message }, '*');
  window.sendPrompt = (text) => say({ prompt: String(text).slice(0, 4000) });
  document.addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[href]');
    if (!link) return;
    event.preventDefault();
    say({ open: link.href });
  });
  // Its content's own height, so the frame shrinks again when something in it closes (the page's would never be less
  // than the frame's).
  const box = document.getElementById('murmello-widget');
  const tell = () => say({ height: Math.ceil(box.getBoundingClientRect().height) });
  new ResizeObserver(tell).observe(box);
  addEventListener('load', tell);
  tell();
})();
</script></body></html>`;
}

/**
 * A visual the agent showed (its `show_widget`), drawn in a sealed frame in the conversation: it runs its own scripts
 * but can't reach the app, the person's files or the network beyond a few libraries' hosts. It asks for what it may
 * do by messages: its height, a link opened in the person's browser, words put in the reply box (`sendPrompt`).
 */
export function Widget({ agent, title, code }: { agent: string; title: string; code: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const id = useMemo(() => `${title}-${Math.random().toString(36).slice(2)}`, [title]);
  // Drawn once with the theme of its moment; drawn again when the theme changes, so its colours follow.
  const [theme, setTheme] = useState(() => document.documentElement.className);
  useEffect(() => {
    const seen = new MutationObserver(() => setTheme(document.documentElement.className));
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    const flip = () => setTheme(`${document.documentElement.className} ${scheme.matches}`);
    scheme.addEventListener('change', flip);
    return () => {
      seen.disconnect();
      scheme.removeEventListener('change', flip);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn again as the theme changes
  const page = useMemo(() => pageOf(code, id), [code, id, theme]);
  // Served by the shell as a page of its own, under its own policy; written inline only where there is no shell.
  const [src, setSrc] = useState<string | null>(null);
  const [inline, setInline] = useState(false);
  useEffect(() => {
    const keep = shell()?.widget;
    if (!keep) {
      setInline(true);
      return;
    }
    let current = true;
    keep(page).then(
      (address) => {
        if (!current) return;
        if (address) setSrc(address);
        else setInline(true);
      },
      () => current && setInline(true),
    );
    return () => {
      current = false;
    };
  }, [page]);

  useEffect(() => {
    const heard = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const said = event.data as { murmelloWidget?: string; height?: unknown; prompt?: unknown; open?: unknown };
      if (said?.murmelloWidget !== id) return;
      if (typeof said.height === 'number' && Number.isFinite(said.height))
        setHeight(Math.max(40, Math.min(2400, said.height)));
      if (typeof said.prompt === 'string' && said.prompt.trim()) setDraft(agent, said.prompt.trim());
      if (typeof said.open === 'string' && /^https?:\/\//i.test(said.open)) shell()?.openOutside(said.open);
    };
    window.addEventListener('message', heard);
    return () => window.removeEventListener('message', heard);
  }, [agent, id]);

  return (
    <figure className="widget">
      {src || inline ? (
        <iframe
          ref={frame}
          title={title.replace(/_/g, ' ')}
          sandbox="allow-scripts"
          {...(src ? { src } : { srcDoc: page })}
          style={{ height }}
        />
      ) : null}
    </figure>
  );
}
