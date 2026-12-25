import type { ReactNode } from "react";
import { fit } from "./fit";

/** The way in: the portal's own address is the sign. */
export function Door({ name, domain, sample, children }: { name: string; domain: string; sample?: boolean; children: ReactNode }) {
  // A sample stands inside a page, which has its own main part.
  const Half = sample ? "div" : "main";
  return (
    <div className="door">
      <div className="door-sign" data-fit={fit(name)}>
        <div className="label">Microsite Portal</div>
        <div>
          <span className="plate-name">{name}</span>
          <span className="plate-domain">{domain}</span>
        </div>
      </div>
      <Half className="door-form">{children}</Half>
    </div>
  );
}
