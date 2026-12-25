import type { ReactNode } from "react";

/** A site's page, and every site at its left on a wide screen. The page comes first in the document. */
export function Split({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="split">
      <main className="page">{children}</main>
      <aside className="side">{side}</aside>
    </div>
  );
}

export function SideHead({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="head">
      <h2 className="t-part">{title}</h2>
      {action}
    </div>
  );
}

export function Columns({ children }: { children: ReactNode }) {
  return <div className="cols">{children}</div>;
}

export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="part">
      <h2 className="t-part">{title}</h2>
      {children}
    </section>
  );
}
