# Progress

Which parts of [spec.md](spec.md) exist, and what comes next. The numbers are the ready-to-market criteria at the end of the spec.

## Built

| Criterion | What exists | Proof |
|---|---|---|
| 1. Install on a VPS with Docker, one wildcard DNS record | The Docker setup with Caddy, and the install guide | `bash deploy/live-check.sh` builds it and runs it on one machine with local certificates. Not yet run on a real server with a real domain |
| 2. Upload one HTML file, preview, publish with HTTPS, without the Market | Yes, on built-in subdomains. "Another domain the buyer owns" is not built | `test/http`, and the live check over HTTPS |
| 4. New version, publish with the right permission, restore; preview links; owner-only actions; activity log | Yes, except managing other domains, and buying and installing Market packages | `test/http/roles.test.ts` runs every admin address as each of the six kinds of person. `test/http/publish.test.ts`, `test/http/activity.test.ts` and `test/attack/preview.test.ts` cover publishing and restoring, the log, and preview links |
| 5. A broken or oversized file gets a message and the live version is untouched; the limit can be changed in the settings | The HTML half. The Market half waits for the Market | `test/http/upload.test.ts`, `test/attack/upload.test.ts` |
| 7. Publish on a built-in subdomain with HTTPS and no further DNS step; reserved and bad names refused; a deleted name can be used again; an offline site stops being served | Yes | `test/attack/subdomain.test.ts` for names, `test/hard/http.test.ts` for a deleted name used again, `test/http/serve.test.ts` for an offline site, and the live check |

## Not built

| Criterion | What is missing |
|---|---|
| 2, second half | Connecting another domain the buyer owns |
| 3 | Template Studio, the Market, orders with a unique amount |
| 5, first half | Sites staying up while the Market is down (there is no Market to be down) |
| 6 | The Market's security tests, and the installation key |
| 8 | Contributor and supporter credits |
| 9 | The copy editor, with the sample HTML file and the ready-to-copy prompt that teach its `data-edit` marker |

Also not built: image upload, shared hosting, and renaming a site.

## The pages

The admin pages are React components in the look that [design.md](design.md) describes, and `/kit` shows every part. They were walked through in Chromium at 2048, 1280, 768 and 390 px, in light and dark, with script and without. The buttons were also tried in Firefox and WebKit builds. Safari itself and a screen reader have not been tried.

## Next

1. Run the install guide on a real server with a real domain, and write down what differed.
2. Measure three to five real HTML exports and set the upload limit from them. The 5 MB default is a placeholder.
3. Another domain the buyer owns (the rest of criterion 2).
4. The copy editor (criterion 9).
5. Template Studio and the Market (criteria 3, 5, 6, 8).

## Open questions for the product owner

Each has a default that is built in today.

| Question | Today |
|---|---|
| Is the admin area always at `portal.<domain>`? | Yes. Someone who uses that name already installs under a deeper domain |
| Must a draft be previewed before it can be published? | No |
| Can a site be renamed? | No. The owner deletes it and creates it again |
| May a member with only the prepare permission show a draft to people outside the team? | Yes, through the preview link, for 24 hours |
| Who may create a site? | Anyone with the prepare permission, because the first upload is what creates it |
| Who may read the activity log? | Every signed-in member |
