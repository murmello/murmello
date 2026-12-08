import { type ReactNode, useEffect, useRef } from 'react';

/** A question over the window, answered here: the page's own, not one of the window's sheets. */
export function Ask({
  title,
  children,
  actions,
  close,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  return (
    <dialog
      className="sheet ask"
      ref={dialog}
      aria-label={title}
      onClose={close}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="sheet-in">
        <header className="ch">
          <div className="grow">
            <h1>{title}</h1>
          </div>
        </header>
        <div className="detail tight">{children}</div>
        <div className="foot">
          <span className="grow" />
          {actions}
        </div>
      </div>
    </dialog>
  );
}
