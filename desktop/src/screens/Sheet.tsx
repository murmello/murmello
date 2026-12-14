import { type ReactNode, useEffect, useRef } from 'react';
import { cx } from '../kit.tsx';
import { closeSheet } from '../model/ui.ts';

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
      onClose={() => {
        if (wanted.current) close();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      {open ? children : null}
    </dialog>
  );
}
