import { createElement, type ComponentType } from "react";
import { hydrateRoot } from "react-dom/client";
import { pages, type PageName } from "./registry";

const data = JSON.parse(document.getElementById("page-data")!.textContent!) as { page: PageName; props: object };
const root = document.getElementById("root")!;
// A copy of the server's page, taken before React touches it. It also keeps what was typed so far.
const server = root.cloneNode(true);

hydrateRoot(root, createElement(pages[data.page].view as ComponentType<object>, data.props), {
  // React takes the whole page away when a part throws. The server's page works without script, so it
  // goes back.
  onUncaughtError: (error) => {
    console.error(error);
    // Later, when React has finished taking its own away.
    setTimeout(() => root.replaceChildren(...server.childNodes));
  },
});
