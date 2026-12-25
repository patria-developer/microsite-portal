import { useEffect, type MouseEvent, type ReactNode } from "react";
import type { SiteState } from "../../rules/state";
import { fit } from "./fit";

const LOOK: Record<SiteState, "live" | "draft" | "offline"> = { live: "live", unpublished: "draft", offline: "offline" };

/** Gives the clicked plate the name that lets it grow into the next page's plate, and takes it from every other. */
function carry(event: MouseEvent<HTMLElement>): void {
  for (const plate of document.querySelectorAll<HTMLElement>(".plate")) plate.style.viewTransitionName = "none";
  event.currentTarget.style.viewTransitionName = "plate";
}

function putBack(): void {
  for (const plate of document.querySelectorAll<HTMLElement>(".plate")) plate.style.viewTransitionName = "";
}

type Props = { name: string; domain: string; state: SiteState; href?: string; current?: boolean };

const words = (name: string, domain: string) => (
  <>
    <span className="plate-name">{name}</span>
    <span className="plate-domain">{domain}</span>
  </>
);

/** A site's sign. */
export function Plate({ name, domain, state, href, current }: Props) {
  // A page restored by the Back button still has what the click set.
  useEffect(() => {
    window.addEventListener("pageshow", putBack);
    return () => window.removeEventListener("pageshow", putBack);
  }, []);
  const look = { className: "plate", "data-state": LOOK[state], "data-fit": fit(name) };
  return href ? (
    <a {...look} href={href} aria-current={current ? "page" : undefined} onClick={carry}>
      {words(name, domain)}
    </a>
  ) : (
    <div {...look}>{words(name, domain)}</div>
  );
}

type Hero = { name: string; domain: string; state: SiteState; named?: boolean; heading?: boolean; children: ReactNode };

/** The big sign of one site, with what there is to say and do about it underneath. "heading": it names the page. */
export function HeroPlate({ name, domain, state, named = false, heading = false, children }: Hero) {
  const Words = heading ? "h1" : "p";
  return (
    <section className={named ? "plate plate-hero plate-named" : "plate plate-hero"} data-state={LOOK[state]} data-fit={fit(name)}>
      <Words className="plate-words">{words(name, domain)}</Words>
      <div className="plate-foot">{children}</div>
    </section>
  );
}
