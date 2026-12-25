# The look

The rules of the admin pages' look, for whoever adds a page or a part. The parts live in `src/ui/kit`, and `/kit` on a running portal shows every one of them in every state.

## The idea: signage

A site is a place with a sign on it. Its address is the sign, and the sign shows the state:

| State | The plate |
|---|---|
| Live | Lit: filled with the one bright colour |
| Never published | An outline with a dashed edge |
| Offline | Hatched and dimmed |

The version that visitors get is lit the same way in the list of versions, so "what is live" reads the same everywhere. Nothing else on a page is lit except the one main button and a version that waits to be published.

## Colour

Named for what they do, in `src/ui/kit/kit.css`. Each has a light and a dark value; the lit colour and the text on it are the same in both.

| Name | Used for |
|---|---|
| `--paper`, `--ground` | The page, and what sits behind a side column, a notice or an add-on |
| `--ink`, `--ink-2` | Text, and quieter text and the edges of fields |
| `--line` | The line between rows |
| `--lit`, `--lit-deep`, `--on-lit` | A lit plate, row or button, its hover, and the text on it |
| `--live` | The lamp of a live site, and the edge of a notice |
| `--stop` | A refusal, and a button that removes something |
| `--link` | Links and the focus ring |
| `--bar`, `--on-bar`, `--on-bar-2` | The bar on top |

Dark mode is a deep green, not black. Without a choice the page follows the system; the button in the bar remembers a choice in the `portal_theme` cookie.

`test/unit/contrast.test.ts` reads the colours from the stylesheet and fails when text falls under 4.5 to 1, or a lamp or a field's edge under 3 to 1, in either mode. The lit colour alone is weak against white paper, which is why a lit button keeps a dark edge.

## Type

One family, Archivo, served from the portal itself. Its width axis does the work a second family would do: a short name is set wide, a long one narrow, so an address of 63 characters still fits a plate without being cut. `fit()` in `src/ui/kit/fit.ts` picks one of four widths from the length of the name.

| Class | Size | Used for |
|---|---|---|
| (body) | 16 px | Everything not listed here |
| `t-small` | 14 px | Who and when, hints |
| `t-part` | 20 px | The heading of a part of a page |
| `t-page` | 28 px | The one heading of a page |
| `plate-name` | 24 px in a row, up to 96 px on a site's page | The name on a plate |

Numbers that change line up (`tabular-nums`). No capitals for labels, no second typeface for small text.

## Space, corners, depth

- Space comes in eight steps, `--s1` (4 px) to `--s8` (72 px). Use a step, not a number.
- Two corners: `--r-s` (6 px) for buttons and fields, `--r-m` (10 px) for plates, rows that are lit, and the upload slot. The lamp is the only round thing.
- No shadows and no gradients. The one pattern is the hatch of an offline plate, because it carries meaning.
- No frame around a part that does not need one. Rows are divided by a line, parts by space.

## Layout

Pages use the whole width.

- A list has its filters above it and takes the width: the board, the activity log, the team.
- A form sits at the left, at most 560 px wide, and what it changes is shown beside it: the plate while a site is named, the upload slot while the limit is set.
- A site's page has the other sites in a side column from 1100 px, and its activity beside the versions from 1500 px.
- Under 720 px everything is one column and a table becomes one block per row.

Look at a changed page at 2048, 1280, 768 and 390 px, in light and in dark.

## Movement

Movement answers what a person did, and there is little of it: a plate that is opened grows into the plate of its page, and after publishing the lit row moves to the version that is now live. Both are off for people who ask their system for less motion, and `bun run dev` does not have them: there the stylesheet is fetched anew on every load, which Chromium answers with an error when a page moves.

## Words

- A button says what happens, then that it is happening: "Publish", then "Publishing". A second press within 3 seconds is ignored.
- A state is words with a lamp, never a colour alone.
- A refusal says what to do next, in the sentence its rule gives. The browser shows the same sentence the server would, from the same function.
- No sentence that explains the page. If a part needs explaining, change the part.

## What a part may not do

The pages are sent with a policy that allows scripts, styles and fonts only from the portal's own address. So a part has no `style` attribute and no inline script, and loads nothing from elsewhere. It also works before its script arrives and without it: every button is a form.
