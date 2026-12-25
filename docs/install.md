# Install guide

How to put the Microsite Portal on your own server, keep it updated, and back it up.

`bash deploy/live-check.sh` runs the commands for starting, updating, backing up, restoring and resetting a password against the local setup at the end of this guide, which uses certificates Caddy makes itself. It adds its own project name and options that make it wait for each step. Obtaining public certificates on a real server with a real domain has not been run yet; [progress.md](progress.md) lists it as the next step.

## What you need

- A VPS with Docker and Docker Compose, reachable from the internet on ports 80 and 443.
- A domain you own. This is the install domain. Use the domain itself (`example.com`) or a part of it (`sites.example.com`).
- This repository on the server.

The portal will be at `portal.<install domain>`, and each site at `<name>.<install domain>`.

## 1. Add the DNS record

Add one record at your DNS provider:

| Type | Name | Value |
|---|---|---|
| A | `*.<install domain>`, for example `*.example.com` | your server's IPv4 address |

That one record covers the portal and every site you will ever create. It does not cover the install domain itself, which the portal does not use.

Do not add an AAAA (IPv6) record for it. Behind Docker's port mapping, IPv6 visitors may all appear to come from one address and would then share one count of failed sign-ins. This has not been tested.

## 2. Fill in the settings

From the repository root:

```sh
cp deploy/.env.example deploy/.env
```

Open `deploy/.env` and fill in all three values:

| Setting | What to put |
|---|---|
| `BASE_DOMAIN` | the install domain, such as `example.com`. No `https://`, no `*.`, no port |
| `OWNER_EMAIL` | the email of the first account, the portal owner |
| `OWNER_PASSWORD` | 10 to 200 characters, inside the single quotes. Without the quotes, Docker Compose replaces every `$` in it |

`OWNER_EMAIL` and `OWNER_PASSWORD` are read only while no owner exists. After the first start you can take the password out of the file.

## 3. Start it

```sh
docker compose -f deploy/compose.yml up -d --build
```

If a setting is wrong or missing, the portal does not start, and its log says which one and how to fix it:

```sh
docker compose -f deploy/compose.yml logs app
```

Open `https://portal.<install domain>` and sign in. The first visit to any address takes a few seconds longer, because that is when its certificate is obtained.

## Update

Bring the new code to the server (pull, or replace the files), then:

```sh
docker compose -f deploy/compose.yml up -d --build
```

Database changes are applied at start. Sites are unreachable for the seconds the restart takes. Back up first.

## Back up and restore

Everything the portal keeps is in one data volume: the database and the version files. The archive holds the password hashes and the key that signs preview links, so keep it private.

Back up (the portal is stopped for the copy, so the database is not caught mid-write):

```sh
docker compose -f deploy/compose.yml stop app
docker compose -f deploy/compose.yml run --rm --no-deps -T app tar -C /data -cf - . > portal-backup.tar
docker compose -f deploy/compose.yml start app
```

Restore, on the same server or a new one. This replaces everything in the data volume:

```sh
docker compose -f deploy/compose.yml stop app
docker compose -f deploy/compose.yml run --rm --no-deps -T app sh -c 'find /data -mindepth 1 -delete && tar -C /data -xf -' < portal-backup.tar
docker compose -f deploy/compose.yml up -d
```

On a new server, do steps 1 and 2 first with the same install domain. The accounts come from the backup, so `OWNER_EMAIL` and `OWNER_PASSWORD` are not used.

## A forgotten password

The portal sends no email.

- **A member** who forgets their password: the owner removes them on the Team page and adds them again. Their earlier entries stay in the activity log.
- **The owner**, or anyone else, from the server:

```sh
docker compose -f deploy/compose.yml exec -e NEW_PASSWORD='the new password' app bun src/cli.ts set-password owner@example.com
```

This also signs that account out everywhere.

## Stop or remove

```sh
docker compose -f deploy/compose.yml down        # stops it; sites, accounts and certificates are kept
docker compose -f deploy/compose.yml down -v     # also deletes all of them, for good
```

## Known limits

- **New certificates.** Each site gets its own certificate, and Let's Encrypt issues at most 50 new ones per registered domain in 7 days, with one more every 202 minutes ([their rate limits](https://letsencrypt.org/docs/rate-limits/)). If you create more new sites than that in a week, HTTPS for the extra ones waits. The portal does not count them for you.
- **Site names are public.** Issued certificates are listed in public logs, so a site's name can be found from the moment its address is first opened, also when only a preview was opened.
- **Preview links cannot be withdrawn.** A link works for 24 hours, or until its site is deleted.
- **Nothing is ever cleaned up by itself.** Every version of every site is kept until the site is deleted. Watch the disk.
- **Failed sign-ins are counted in memory.** A restart clears the count.

[architecture.md](architecture.md) has the full list of limits and of what the portal does not guarantee.

## Try it on one machine first

Without a domain or a server, the same setup runs on your own computer, on ports 4480 and 4443, with certificates from Caddy's own local authority. Put `OWNER_EMAIL` and `OWNER_PASSWORD` in `deploy/.env` (the install domain is set to `localhost` for you), then:

```sh
docker compose -f deploy/compose.yml -f deploy/compose.local.yml up -d --build
```

Open `https://portal.localhost:4443`. Your browser will warn about the certificate, because it does not know Caddy's local authority. Sites are at `https://<name>.localhost:4443`. Stop it with the same two `-f` options and `down`.

`bash deploy/live-check.sh` runs this setup by itself. It signs in, creates a site, previews, publishes, restores, takes the site offline and deletes it, as an allowed and as a refused person, then backs up, wipes and restores, and removes everything again.
