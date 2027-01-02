import type { ReactNode } from 'react';

export function Section({
  title,
  about,
  aside,
  children,
}: {
  title: string;
  about?: string;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="sb-section" aria-label={title}>
      {aside ? (
        <div className="sb-title">
          <h6>{title}</h6>
          {aside}
        </div>
      ) : (
        <h6>{title}</h6>
      )}
      {about ? <p>{about}</p> : null}
      {children}
    </section>
  );
}
