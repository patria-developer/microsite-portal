# Microsite Portal

Upload one HTML file, look at a preview, press Publish, and it is live at `https://<name>.<your domain>/` with HTTPS. The portal runs on your own server, under your own domain.

It is the first part of a larger platform for static microsites. [docs/spec.md](docs/spec.md) describes the whole product, and [docs/progress.md](docs/progress.md) says which parts exist.

## What it does today

- **Sites.** Each site gets a built-in subdomain of your install domain. The portal suggests a free name, and HTTPS is set up by itself the first time the address is opened.
- **Versions.** Every upload is a new draft. Visitors keep seeing the live version until someone publishes another one. Any earlier version can be restored.
- **Preview links.** A draft opens through a signed link that works for 24 hours, so it can be checked before it goes live.
- **Team.** Three levels: prepare (upload and preview), publish (preview, publish and restore), and the portal owner (also the team, the settings, taking a site offline and deleting it).
- **Activity log.** Who did what, and when.
- **Upload checks.** One `.html` file, UTF-8, within a size limit the owner sets. A refused file gets a message that says how to fix it, and the live version is not touched.

Not there yet: the copy editor, other domains you own, and the template Market with Template Studio.

## Try it on your computer

You need [Bun](https://bun.sh) 1.4 or newer.

```sh
bun install
bun run dev
```

Open `http://portal.localhost:4400` and sign in with the account the command prints. A site you publish is at `http://<name>.localhost:4400`. Chromium browsers (Chrome, Edge) open addresses ending in `.localhost` without any setup. The data goes into `./data`; delete that folder to start over.

## Put it on a server

You need a VPS with Docker, a domain, and one wildcard DNS record. [docs/install.md](docs/install.md) walks through it: first start, updates, backup and restore, a forgotten password, and the known limits.

## How it is built

One [Bun](https://bun.sh) process answers three kinds of address: the admin area at `portal.<domain>`, the sites at `<name>.<domain>`, and nothing for everything else. It keeps one SQLite file and one folder of version files that never change. [Caddy](https://caddyserver.com) sits in front and obtains a certificate for each address the first time it is opened. The admin pages are React, rendered on the server and made interactive in the browser. React and one font are the only packages it runs on.

Sites are other people's HTML, scripts included, so they are kept away from the admin area: they live on other addresses, never get the sign-in cookie, and the portal refuses any change that does not come from its own pages. [docs/architecture.md](docs/architecture.md) explains this, the data, the permissions and where the guarantees end.

| Folder | What it holds |
|---|---|
| `src/rules` | The rules that need no state, as functions without side effects: names, titles, uploads, preview links, permissions, hosts, states |
| `src/admin` | The admin area: the route table, sign-in, and what each form does |
| `src/sites` | Serving published sites and previews |
| `src/ui` | The pages: a kit of parts, one component per page, and the code that renders and serves them |
| `test` | Unit tests, tests through the real server, tests of the pages in a simulated browser, and the attack inputs |
| `deploy` | The Docker setup, the Caddy configuration and the live check |
| `docs` | The product spec, the architecture, the look, the install guide and the progress |

## Working on it

```sh
bun run check          # typecheck and every test
bash deploy/live-check.sh   # the whole thing through Caddy over HTTPS, in Docker
```

[AGENTS.md](AGENTS.md) has the rules for changing this repository, for people and for coding agents.
