try {
  const kept = JSON.parse(localStorage.getItem('murmello.ui.1') || 'null');
  if (kept && (kept.theme === 'light' || kept.theme === 'dark')) document.documentElement.dataset.theme = kept.theme;
} catch {}
