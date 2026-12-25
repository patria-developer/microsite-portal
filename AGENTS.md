# Microsite Portal: rules for people and agents

A team uploads one HTML file, previews it, publishes it, and it is live on a subdomain with HTTPS. This file says how to work here. Keep it under 120 lines.

## Before you start

1. Read [docs/progress.md](docs/progress.md): what exists, and what comes next.
2. Read the doc that covers your change:

| Doc | Read it for |
|---|---|
| [docs/spec.md](docs/spec.md) | The whole product, one agreed name for each thing, and the ready-to-market criteria |
| [docs/architecture.md](docs/architecture.md) | Addresses, data, permissions, limits, and where the guarantees end |
| [docs/install.md](docs/install.md) | What a buyer does on their server. Every command in it must work |

## Ask the owner first

- Before you start a part of the spec that `docs/progress.md` does not list as next.
- Before you push anywhere or put anything online.
- Before you add a runtime dependency, a setting, or a new kind of address.
- Before you change a rule the spec states: who may do what, what an upload must be, which names are refused.

## Folders

| Folder | What it holds |
|---|---|
| `src/rules` | The rules as pure functions: no database, no files, no clock of their own |
| `src/admin` | `routes.ts` is the one list of admin addresses, each with the permission it needs. The other files do the work of each form |
| `src/sites` | Serving published sites and previews |
| `src/views` | The pages, and `html.ts`, which escapes everything put into them |
| `src/http`, `src/server.ts`, `src/db.ts`, `src/config.ts` | Reading request bodies, the request handler, the database with its migrations, the settings |
| `test/unit`, `test/http`, `test/attack`, `test/hard` | Rules alone, the real server over HTTP, hostile inputs, and the cases written before the code |
| `deploy` | Dockerfile, Compose files, Caddy configuration, and `live-check.sh` |

## Commands

You need Bun 1.4 or newer, and Docker for the live check (on Windows: Docker inside the Windows Subsystem for Linux, and run the live check there). Run `bun install` once.

| Command | What it does |
|---|---|
| `bun run dev` | The portal with reload at `http://portal.localhost:4400`, with a development owner it prints |
| `bun run test` | Every test |
| `bun run typecheck` | The type check |
| `bun run check` | Both. Run it after every change |
| `bash deploy/live-check.sh` | Builds the Docker setup and drives the real pages through Caddy over HTTPS, as an allowed and as a refused person, then backs up, wipes and restores. Run it when you change `deploy/`, the request handler, or anything about addresses and cookies |
| `bun src/cli.ts set-password <email>` | Sets a new password from `NEW_PASSWORD`, for someone who forgot theirs |

## Principles

1. A site can never reach the admin area. Sites and previews are other people's HTML with scripts. They live on other addresses, never see the sign-in cookie, and every change must carry the portal's own origin.
2. Permissions come from one place: the route table. The router checks it before any handler runs, and every change checks it again inside its transaction, because a request body can take long enough for a permission to be taken away or a session to be ended. Handlers never write a check of their own. If unsure, refuse.
3. Every rule has one home. The ones that need no state are pure functions in `src/rules`; the settings are in `src/config.ts`, and the count of failed sign-ins in `src/admin/signInLimit.ts`. Import a rule; never write it a second time, also not in a page or a test helper.
4. Visitors always get one whole version. Publishing is one transaction that switches which version is the published one, and a version file never changes after it is written.
5. A change either happens completely or not at all: read the request first, then do everything in one synchronous transaction. Never `await` inside one.
6. Unknown fails closed and says so: an unknown role may do nothing, an unknown address is a 404, a bad file is refused with a message that says how to fix it.
7. Words on screen are part of the product. Every message is true on every path that shows it, and everything a person typed is escaped.
8. No runtime dependencies beyond what Bun ships. A new setting needs someone who has to change it.
9. A number in the code is either measured or marked as a judgment in `docs/architecture.md`.
10. "Done" needs proof: a test that fails without the change, and a real run.

## Making a change

1. Find the rule or the route your change touches. A new admin address is a new row in `src/admin/routes.ts` with its permission; a new rule is a new function in `src/rules` with its tests.
2. Write the test first when the change is a rule or a refusal. Add hostile inputs for it to `test/attack/corpus.ts`.
3. Database change: add `src/migrations/NNN_name.sql`. Never edit a migration that exists; installs have already run it.
4. New message: word it so the person knows what to do next. Put it next to the rule that produces it.
5. Run `bun run check`. For anything `deploy/live-check.sh` covers, run that too.
6. Look at the pages you changed at 2048, 1280 and 390 px wide, in light and in dark.
7. Update the doc your change made wrong, and `docs/progress.md` when a criterion is met. Write for someone who has only this repository: nothing about your own computer or other projects, and no date on a decision, because Git has it.
8. Commit. One change per commit. The title is `type: what changed`, such as `feat: let the owner rename a site`. Types: feat, fix, test, docs, refactor, chore.

## What "done" means

- `bun run check` passes, and the new guard has a test that fails when the guard is removed.
- It was tried for real, as someone who is allowed and as someone who is not.
- The pages were looked at, not only tested.
- The docs say what is true now, and every command in them was run.
- The next person can continue from the files alone.
