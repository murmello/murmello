import type { ReactNode } from 'react';

export function Section({ title, about, children }: { title: string; about?: string; children?: ReactNode }) {
  return (
    <section className="sb-section" aria-label={title}>
      <h6>{title}</h6>
      {about ? <p>{about}</p> : null}
      {children}
    </section>
  );
}
