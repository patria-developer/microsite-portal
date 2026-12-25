import { Button } from "./Button";
import { ThemeButton } from "./Theme";

/** What the bar shows of a person: the address and the pages they may open. */
export type BarData = { email: string; team: boolean; settings: boolean };

export type Current = "sites" | "team" | "activity" | "settings" | "account";

export function Bar({ bar, current }: { bar: BarData; current?: Current }) {
  const link = (to: Current, href: string, label: string) => (
    <a href={href} aria-current={current === to ? "page" : undefined}>
      {label}
    </a>
  );
  return (
    <header className="bar">
      <a className="mark" href="/">
        Portal
      </a>
      <nav aria-label="Main">
        {link("sites", "/", "Sites")}
        {bar.team && link("team", "/team", "Team")}
        {link("activity", "/activity", "Activity")}
        {bar.settings && link("settings", "/settings", "Settings")}
        {link("account", "/account", "Account")}
      </nav>
      <div className="bar-end">
        <span className="who t-small" title={bar.email}>
          {bar.email}
        </span>
        <ThemeButton />
        <form method="post" action="/logout">
          <Button small>Sign out</Button>
        </form>
      </div>
    </header>
  );
}
