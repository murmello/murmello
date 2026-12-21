import { createStore } from './store.ts';

export interface Attached {
  name: string;
  path: string;
  image: boolean;
}

export type Preview = { kind: 'picture'; url: string } | { kind: 'text'; text: string };

export const attached = createStore<Record<string, Attached[]>>({});

export const previews = createStore<Record<string, Preview>>({});

const DRAWN = /^image\/(png|jpeg|gif|webp|bmp|svg\+xml|avif|x-icon|vnd\.microsoft\.icon)$/;

const asked = new Set<string>();

export function askThumbnail(path: string, ask: () => Promise<string | null>): void {
  if (asked.has(path) || previews.get()[path]) return;
  asked.add(path);
  void ask().then((url) => {
    if (url) previews.set((all) => (all[path] ? all : { ...all, [path]: { kind: 'picture', url } }));
  });
}

const TEXT =
  /\.(txt|md|markdown|csv|tsv|json|ya?ml|toml|ini|log|xml|html?|css|scss|[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|zsh|sql|graphql|env|conf)$/i;

async function firstPage(file: File): Promise<string | null> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const document = await task.promise;
  try {
    const page = await document.getPage(1);
    const plain = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 160 / plain.width });
    const canvas = window.document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    return canvas.toDataURL('image/png');
  } finally {
    void task.destroy();
  }
}

async function previewOf(file: File): Promise<Preview | null> {
  if (DRAWN.test(file.type)) return { kind: 'picture', url: URL.createObjectURL(file) };
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const url = await firstPage(file).catch(() => null);
    return url ? { kind: 'picture', url } : null;
  }
  const formatted = file.type === 'text/rtf' || /\.rtf$/i.test(file.name);
  if (!formatted && (file.type.startsWith('text/') || TEXT.test(file.name))) {
    const text = (
      await file
        .slice(0, 800)
        .text()
        .catch(() => '')
    ).trim();
    return text ? { kind: 'text', text } : null;
  }
  return null;
}

export function attach(agent: string, file: File, path: string): void {
  attached.set((all) => ({
    ...all,
    [agent]: [...(all[agent] ?? []), { name: file.name, path, image: file.type.startsWith('image/') }],
  }));
  void previewOf(file).then((preview) => {
    if (preview) previews.set((all) => ({ ...all, [path]: preview }));
  });
}

export function detach(agent: string, path: string): void {
  attached.set((all) => ({ ...all, [agent]: (all[agent] ?? []).filter((each) => each.path !== path) }));
}

export const clearAttached = (agent: string) => attached.set((all) => ({ ...all, [agent]: [] }));

export const namedPicture = (file: File): File =>
  file.name && file.name !== 'image.png'
    ? file
    : new File([file], `Pasted image.${file.type.split('/')[1] ?? 'png'}`, { type: file.type });

const IMAGE = /\.(png|jpe?g|gif|webp|heic|bmp|tiff?)$/i;

export function withAttachments(text: string, files: Attached[]): string {
  if (!files.length) return text;
  const named = files.map((file) => `@"${file.path}"`).join(' ');
  return text.trim() ? `${text.trimEnd()}\n\n${named}` : named;
}

export function splitAttachments(text: string): { text: string; files: Attached[] } {
  const files: Attached[] = [];
  const take = (path: string, name: string) => {
    files.push({ name, path, image: IMAGE.test(name) });
    return '';
  };
  const rest = text
    .replace(/@"([^"\n]*\/attachments\/[^"/\n]+\/([^"/\n]+))"/g, (_, path: string, name: string) => take(path, name))
    .replace(/@(\/[^\n]*?\/attachments\/[0-9a-f]{6,}\/(\S+))/g, (_, path: string, name: string) => take(path, name));
  return { text: rest.trim(), files };
}
