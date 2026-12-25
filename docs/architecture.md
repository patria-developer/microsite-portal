# Architecture

How the portal is put together: which address does what, what is stored, who may do what, the limits, and where the guarantees end. [spec.md](spec.md) says what the product is; this says how the part that exists works.

## The pieces

```text
visitor / team member
        |
        v
  Caddy (ports 80, 443)      obtains a certificate per address, the first time it is opened
        |
        v
  the portal (one Bun process, port 4400, not reachable from outside)
        |
        +-- portal.db                           SQLite: accounts, sites, versions, settings, activity
        +-- sites/<site id>/<version id>.html   one file per version, never changed after it is written
```

Everything the portal keeps is in one data folder. That folder is the whole backup.

The admin pages are React components. The server renders each page to HTML, so it arrives complete, and the browser then makes the same components interactive from the data the server put beside the HTML. Every change is still a form that posts and redirects, except creating a preview link, which answers with the link, and filters are forms that put their values in the address. So every page works before its script arrives, and without it. What script adds is on top: the address shown while a site is named, a file checked before it is sent, a list that filters while someone types, times in words.

A page's component gets only what the page shows, built on purpose by its handler, never a row of the database. The same data goes into the page, where anyone who can open the page can read it. [design.md](design.md) has the rules of the look.

## Addresses

The portal looks at the address of a request before anything else, and there are only three kinds:

| Address | What answers |
|---|---|
| `portal.<install domain>` | the admin area |
| `<name>.<install domain>`, one label of lowercase letters, digits and hyphens | the site with that name |
| anything else | a plain 404 |

On the admin address, four files are served to anyone, signed in or not: `/assets/app.js`, `/assets/app.css` and two font files. They are built once at start and kept in memory under these fixed names, so a request never names a file on disk. `/kit` shows every part of the pages with made-up data, for people who work on the look; any member can open it, and its buttons change nothing.

`portal` is a reserved site name, so the admin area can never collide with a site. Someone who already uses `portal.<domain>` for something else installs under a deeper domain, such as `sites.<domain>`.

One wildcard DNS record, `*.<install domain>`, covers the admin area and every site. Before Caddy obtains a certificate for an address, it asks the portal whether that address is the admin area or an existing site. So nobody can make the server request certificates for made-up names.

Two internal addresses, `/healthz` and `/internal/tls-allow`, are answered only for requests that did not come through Caddy. Everything Caddy forwards carries an `X-Forwarded-For` header, and a request with that header gets a 404 there, so neither can be reached from outside.

## Sites and previews

- `/` and `/index.html` on a site's address serve the published version, when the site is online. In every other case (no such site, nothing published, taken offline) the answer is the same 404 page. A name without a site can still be told apart: it gets no certificate.
- `/__preview/<token>` serves one version to whoever has the link. The token names the version and an end time, and is signed with a key kept in the database. It works for 24 hours, in every state of the site, and only on the address of the site the version belongs to.
- Nothing else is served from a site's address, and a site response never reads or sets a cookie.

Publishing and restoring happen in one transaction that switches which version is the published one. A visitor gets the old version until it commits and the new one after it, never a mix.

## Keeping sites away from the admin area

A site is HTML someone uploaded, scripts included. It runs on a sibling address of the admin area, and browsers treat sibling addresses as the same site: a script on `festival.<domain>` can send a request to `portal.<domain>` and the browser attaches the sign-in cookie. These rules are what keep that harmless:

1. **Every change must come from the portal's own pages.** A request that is not GET or HEAD must carry an `Origin` header equal to the admin address, or it is refused before anything else is looked at. This includes sign-in and sign-out. GET and HEAD never change anything.
2. **The sign-in cookie belongs to the admin address only.** Its name starts with `__Host-`, so a site cannot read it and cannot plant its own in its place.
3. **Admin pages cannot be embedded or loaded by another address**, and they run no inline script or style.
4. **A site's script can still flood the browser with cookies for the whole domain.** The portal accepts large request headers so this cannot lock anyone out; at worst the person signs in again.

## Data

| Table | Holds |
|---|---|
| `users` | email, password hash, role (`owner` or `member`), the two permissions. Exactly one owner |
| `sessions` | a hash of each sign-in token, and when it ends |
| `sites` | name, title, online or offline, which version is published |
| `versions` | per site: number, file name as uploaded, size, hash, who uploaded it, when it first went live |
| `settings` | the upload size limit, and the key that signs preview links |
| `activity` | who did what, when, on which site. Text copies, so the log stays readable after a member or a site is removed |

Ids given to sites and versions are never handed out twice. Otherwise an old preview link could open a new site's draft after a name is used again.

Every change reads the request first, then does everything in one transaction: check the rows it depends on, make the change, write the activity row. An upload writes its file inside that transaction, so a version never exists without its file being written. A crash or a failed removal can leave a file without a version; no address serves it.

Database changes are numbered files in `src/migrations`, applied in order at start. A database newer than the code stops the start with a message.

## Who may do what

| | not signed in | member, no permission | prepare | publish | owner |
|---|---|---|---|---|---|
| see sites, the activity log and `/kit`, change own password | no | yes | yes | yes | yes |
| create a site, upload a version | no | no | yes | no | yes |
| create a preview link | no | no | yes | yes | yes |
| publish, restore | no | no | no | yes | yes |
| take a site offline or put it back, delete a site, manage the team, change settings | no | no | no | no | yes |

`src/admin/routes.ts` lists every admin address with the permission it needs. The router checks that list before it calls anything, and the account is read again on every request, so a removed member or a changed permission counts from the next click. A change checks once more inside its transaction: someone who is removed, loses a permission or is signed out while their upload is still arriving does not get it stored.

## What an upload must be

Checked in this order; the first failure is reported with what to do about it:

1. one file was chosen
2. its name ends in `.html` or `.htm`
3. it is not empty
4. it is within the size limit
5. it is not UTF-16 and holds no NUL byte
6. it decodes as UTF-8
7. it contains `<!doctype html` or `<html`

One exception to the order: a file more than 64 KB over the limit is refused for its size first, whatever its name, because the portal stops keeping it while it arrives.

A site name is trimmed and lowercased, then must be 1 to 63 lowercase letters, digits and hyphens, without a hyphen at either end, not starting with `xn--`, not one of `www`, `admin`, `mail`, `api`, `portal`, and not in use.

## Limits

Two of these limits are not ours: the length of a site name comes from DNS, and the certificates from Let's Encrypt. None of the others is measured on real use yet. Each of those is a judgment, written down so it is not mistaken for a finding.

| Limit | Value | Past it |
|---|---|---|
| upload size | 5 MB at first; the owner can set 1 to 50 MB | a message that states the limit |
| preview link | works for 24 hours | the "not valid or has expired" page |
| "Your password was changed." | shown for 60 seconds after the change | the plain account page |
| stylesheet in a browser | used for 10 seconds without asking, then once more while the browser fetches the new one | after an update, one load can look off; the script is asked for on every load and is never old |
| a second press of the same button | ignored for 3 seconds | sent again, whatever the button reads |
| fonts in a browser | kept for 7 days | a changed font needs a new file name |
| sign-in | stays for 30 days | sign in again |
| failed sign-ins | 10 per client IP address in 15 minutes | refused until the 15 minutes are over, also with the right password |
| password | 10 to 200 characters | a message |
| site name | 63 characters, the limit of DNS | a message |
| title | 100 characters | a message |
| email | 254 characters | a message |
| file name kept with a version | 200 characters | the rest is cut; the name is only shown, never used as a path |
| a form without a file | 64 KB | the "could not read this form" page |
| request headers | 1 MiB, in Caddy and in the portal | refused |
| any request body | 1 GiB | the connection is cut without a message |
| new certificates | 50 per registered domain in 7 days, one more every 202 minutes; this is Let's Encrypt's limit | HTTPS for a new site waits. The portal does not count them |
| versions per site, sites per install | no limit | the disk fills |

## Where the guarantees end

- **The portal does not judge the HTML.** A stored version is UTF-8 text within the size limit that calls itself HTML. Whether it is well formed, harmless or honest is not checked. It is served as it is.
- **Site names are not secret.** The first visit to an address, a preview included, has a certificate issued for it, and certificates are listed in public logs.
- **A preview runs on the site's own address.** A draft's script can read and write what the live page stored in that viewer's browser. It cannot reach the portal. Sites that keep accounts or private data in the browser are outside what this product is for.
- **A preview link cannot be withdrawn.** It ends after 24 hours, or when its site is deleted. Someone with only the prepare permission can show a draft to anyone they send the link to.
- **The portal sends no email.** A member who forgets a password is removed and added again by the owner. The owner gets a new password through a command on the server; [install.md](install.md) shows it.
- **Failed sign-ins are counted in memory.** A restart clears the count.
- **A site can choose light or dark for a visitor's admin pages.** The choice is a cookie that a site on the same domain can also set. It accepts only the two words, and is used for nothing else.
- **Right after an update, one load can show a new page with the old stylesheet.** It works, and the next load is right. If a page's script fails to start, the page stays as the server sent it, with working forms.
- **A button can read busy longer than it is.** A browser does not always say that a load was stopped. So the word on the button is a hint, and the button works again after 3 seconds whatever it reads.
- **The checks in the browser are a convenience.** The server checks everything again. The browser stops only what cannot have changed since the page was sent: no file, a file that is not `.html`, an empty file. A file over the limit gets a warning and is still sent, because the owner may have raised the limit meanwhile.
- **Movement between pages was tried in Chromium only**, and only the production build has it. The buttons were tried in Chromium, Firefox and WebKit builds on Windows, not in Safari itself.
