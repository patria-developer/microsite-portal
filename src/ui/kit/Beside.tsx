import type { ReactNode, Ref } from "react";

/** A form, and beside it what it will make. On a narrow screen that comes first. */
export function Beside({ ref, form, children }: { ref?: Ref<HTMLDivElement>; form: ReactNode; children: ReactNode }) {
  return (
    <div className="beside" ref={ref}>
      {form}
      <div className="beside-show">{children}</div>
    </div>
  );
}

/** A list, and beside it the form that adds to it. */
export function WithSide({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="with-side">
      {children}
      {side}
    </div>
  );
}
