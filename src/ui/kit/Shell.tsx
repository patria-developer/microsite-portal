import type { ReactNode } from "react";
import { Bar, type BarData, type Current } from "./Bar";

/** The bar, the page and the foot. Without a person there is no bar. */
export function Shell({ bar, current, children }: { bar: BarData | null; current?: Current; children: ReactNode }) {
  return (
    <>
      {bar ? <Bar bar={bar} current={current} /> : <div />}
      {children}
      <footer className="foot">Microsite Portal</footer>
    </>
  );
}

/** An ordinary page: its name, what goes with the name, and its parts. */
export function Page({ title, line, action, children }: { title: string; line?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <main className="page">
      <div className="head">
        <div>
          <h1 className="t-page">{title}</h1>
          {line && <p>{line}</p>}
        </div>
        {action}
      </div>
      {children}
    </main>
  );
}
