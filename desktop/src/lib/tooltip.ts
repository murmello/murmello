/** A control names itself after the pointer rests on it: `data-tip` is its name, `data-keys` its shortcut. One
 *  label for the whole window, drawn above everything (an island clips what is inside it; a menu or a sheet is in the
 *  page's top layer, over anything with a z-index, so the label is a popover in that layer too), placed under its control
 *  (over it, for one with `data-tip-above`) and kept inside the window. Moving from one control to the next shows the next name at once. */

const REST = 480;
const WARM = 400;
const MARGIN = 6;

export function installTooltips(): () => void {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('popover', 'manual');
  document.body.append(tip);

  let shown = false;
  let over: HTMLElement | null = null;
  let waiting = 0;
  let hiddenAt = -Infinity;

  const hide = () => {
    window.clearTimeout(waiting);
    if (shown) {
      hiddenAt = performance.now();
      tip.hidePopover();
      shown = false;
    }
    tip.classList.remove('in');
    over = null;
  };

  const show = (target: HTMLElement) => {
    const name = target.dataset.tip;
    if (!name || !target.isConnected) return;
    // A control that shows its own name is named again only while that name is hidden, as a tab drawn as its icon.
    const words = target.dataset.tipWhenHidden ? target.querySelector(target.dataset.tipWhenHidden) : null;
    if (words && words.getBoundingClientRect().width > 1) return;
    const keys = target.dataset.keys;
    tip.replaceChildren(name, ...(keys ? [Object.assign(document.createElement('kbd'), { textContent: keys })] : []));
    // Shown anew each time, so it is the newest in the top layer: over a menu or a sheet opened since it was last.
    if (shown) tip.hidePopover();
    tip.showPopover();
    shown = true;
    const box = target.getBoundingClientRect();
    const mine = tip.getBoundingClientRect();
    const left = Math.min(
      window.innerWidth - mine.width - MARGIN,
      Math.max(MARGIN, box.left + box.width / 2 - mine.width / 2),
    );
    const below = box.bottom + MARGIN;
    const above = box.top - mine.height - MARGIN;
    // Under its control, else over it where there is no room under; `data-tip-above` asks for over first (a
    // thumbnail with words under it), else under.
    const top =
      target.dataset.tipAbove !== undefined
        ? above >= MARGIN
          ? above
          : below
        : below + mine.height > window.innerHeight - MARGIN
          ? above
          : below;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    // The next frame, so the label fades in from where it now is.
    requestAnimationFrame(() => tip.classList.add('in'));
  };

  const entered = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tip]') : null;
    if (target === over) return;
    const warm = performance.now() - hiddenAt < WARM || shown;
    hide();
    if (!target) return;
    over = target;
    waiting = window.setTimeout(() => show(target), warm ? 0 : REST);
  };

  document.addEventListener('pointerover', entered);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
  return () => {
    document.removeEventListener('pointerover', entered);
    document.removeEventListener('pointerdown', hide, true);
    document.removeEventListener('keydown', hide, true);
    document.removeEventListener('scroll', hide, true);
    window.removeEventListener('blur', hide);
    window.clearTimeout(waiting);
    tip.remove();
  };
}
