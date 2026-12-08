import { type ReactNode, useEffect, useRef } from 'react';
import { cx } from '../kit.tsx';
import { closeSheet } from '../model/ui.ts';

/** Something open over the window: it takes the keyboard while it is open, and Escape or a press on the dimmed
 *  window around it closes it. What is inside is drawn only while it is open, so it starts fresh each time. One the
 *  window's sheet doesn't hold (a shelf's own) says how it closes, `close`. */
export function Sheet({
  open,
  label,
  className,
  children,
  close = closeSheet,
}: {
  open: boolean;
  label: string;
  className?: string;
  children: ReactNode;
  close?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const wanted = useRef(open);
  wanted.current = open;

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  return (
    <dialog
      className={cx('sheet', className)}
      ref={dialog}
      aria-label={label}
      // Closed by Escape, it says so. Closed because something else took its place, it must not close that too.
      onClose={() => {
        if (wanted.current) close();
      }}
      onPointerDown={(event) => {
        // A press on the dialog itself, not on anything in it, is a press on the dimmed window around it.
        if (event.target === event.currentTarget) close();
      }}
    >
      {open ? children : null}
    </dialog>
  );
}
