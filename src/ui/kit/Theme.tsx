import { useEffect, useState } from "react";
import { THEME_COOKIE, type Theme } from "../theme";
import { ScriptButton } from "./Button";

const YEAR = 365 * 24 * 60 * 60;

/** Switches between light and dark. Choosing what the system says forgets the choice. */
export function ThemeButton() {
  const [shown, setShown] = useState<Theme>("light");
  const system = () => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const read = () => (document.documentElement.getAttribute("data-theme") as Theme | null) ?? system();

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setShown(read());
    update();
    media.addEventListener("change", update);
    // A page restored by the Back button may show the choice made since.
    window.addEventListener("pageshow", update);
    return () => {
      media.removeEventListener("change", update);
      window.removeEventListener("pageshow", update);
    };
  }, []);

  const toggle = () => {
    const next: Theme = read() === "dark" ? "light" : "dark";
    const own = next !== system();
    if (own) document.documentElement.setAttribute("data-theme", next);
    else document.documentElement.removeAttribute("data-theme");
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${THEME_COOKIE}=${own ? next : ""}; Path=/; SameSite=Lax; Max-Age=${own ? YEAR : 0}${secure}`;
    setShown(next);
  };

  return (
    <ScriptButton small onClick={toggle}>
      {shown === "dark" ? "Light" : "Dark"}
    </ScriptButton>
  );
}
