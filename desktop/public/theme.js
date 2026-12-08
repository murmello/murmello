// Runs before the page is first drawn, so a pinned theme is there from the first frame and the window never shows
// the other one for an instant. The interface itself keeps the choice (src/lib/theme.ts); this only reads it early.
try {
  const kept = JSON.parse(localStorage.getItem('murmello.ui.1') || 'null');
  if (kept && (kept.theme === 'light' || kept.theme === 'dark')) document.documentElement.dataset.theme = kept.theme;
} catch {
  // Nothing kept, or nothing that can be read: the system's theme stands.
}
