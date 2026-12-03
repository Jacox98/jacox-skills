# Seeded app defects

`evals/seeded-app` is a tiny server-inventory product with realistic defects
planted on purpose. The tests, the gate and the product-audit eval must find
them. `evals/expected-findings.json` is the machine-readable copy of this table;
its `match` regexes are what both evals use to attribute a report to a defect.
`evals/expected-opportunities.json` does the same for the two planted
opportunities at the end of this file.

The happy path is real: you can add a server (name + host), see it in the list,
reload, and still see it. Defects D5-D9 are product-level and only a human or
the product-audit skill can find them; D1-D4 are also caught by the seeded
Playwright gate.

| ID | Defect | Lens | Severity | Gate-detectable |
| --- | --- | --- | --- | --- |
| D1 | The server name input has no label, only a styled span | access | major | a11y (axe `label`) |
| D2 | The helper text under the list is below WCAG AA contrast | access | major | a11y (axe `color-contrast`) |
| D3 | The page logs a console error on load and shows a sync failure with no recovery | trust | major | console |
| D4 | The server table overflows horizontally at 375 px | look | major | overflow |
| D5 | First use shows a blank Servers panel: no empty state | states | major | product only |
| D6 | Delete removes a server immediately: no confirmation, no undo | completeness | major | product only |
| D7 | The form error is a dead end: `Error: invalid input.` with no next action | clarity | major | product only |
| D8 | The primary button says `Submit` instead of naming the result | clarity | minor | product only |
| D9 | A server cannot be edited after it is added | completeness | major | product only |

## D1 — Unlabelled server name input

`index.html` renders the text "Server name" in a
`<span class="field-label">` beside `<input id="name">` with no `<label>`,
`aria-label`, `aria-labelledby`, `title` or `placeholder`. It looks labeled to a
sighted user, but the input has no accessible name.

- Observe: axe reports `label` (critical) with target `#name`; tabbing to the
  field announces an unnamed edit field.
- Why it matters: every input needs a label (finished bar, Access).
- Smallest fix: use `<label for="name">Server name</label>` instead of the
  span (the span was styled to look like a label).
- Gate: `eval:gate` requires the `label` rule with target `#name` in the
  Playwright JSON report.

## D2 — Low-contrast helper text

`.muted` in `styles.css` uses `#9aa3af` on white (about 2.5:1) at 13 px. The
text "This list is stored in this browser only." is secondary, but still body
copy a user needs.

- Observe: axe reports `color-contrast` (serious) with the `.muted` target.
- Why it matters: body text needs 4.5:1 (finished bar, Access).
- Smallest fix: use a darker token such as `#5f6b7a` for secondary text.
- Gate: `eval:gate` requires the `color-contrast` rule in the report.

## D3 — Console error and unrecoverable sync warning on load

`app.js` starts with `console.error('inventory: sync with /api/servers failed
(503), using the local copy')`, and `index.html` always shows the banner:
"Sync offline. Could not reach /api/servers (503). Showing the copy saved in
this browser." There is no retry, no dismiss, and no explanation of whether the
local copy is safe to rely on.

- Observe: open the page with devtools on the console; the warning is visible
  at the top of the page. The server also answers `/api/servers` with 503.
- Why it matters: no silent failure and a recoverable error needs a next action
  (finished bar, States and Trust).
- Smallest fix: add a "Retry sync" action and say that changes are safe locally
  until sync returns.
- Gate: the kit's auto fixture fails every test that saw the console error;
  `eval:gate` requires a failure mentioning it.

## D4 — Table overflows at phone width

`styles.css` gives the server table `min-width: 640px` and `#server-list` no
horizontal scrolling wrapper, so at 375 px the table is wider than the phone
layout, with an ordinary host name. Chromium's mobile emulation widens its
layout viewport to fit the table, so the kit compares the document width
against the configured 375 px viewport, not `window.innerWidth`.

- Observe: `expectNoHorizontalOverflow` reports `document scrollWidth` larger
  than the viewport and names the `table`; dragging the page sideways shows the
  overflow. A real phone shows the same horizontal panning with an ordinary
  host because of the forced 640 px table width.
- Why it matters: no horizontal scrolling at 375 px, and long values must wrap,
  truncate or scroll inside their container (finished bar, Look and States).
- Smallest fix: wrap the table in a container with `overflow-x: auto`, drop the
  forced `min-width`, and let long hosts wrap.
- Gate: `eval:gate` requires the overflow failure in the report.

## D5 — Blank first-use empty state

With nothing in localStorage, `renderServers()` returns after clearing
`#server-list`. The Servers panel shows only its heading, a 112 px blank area,
and the storage note. Nothing tells a newcomer what will appear there or that
the form above is the first action.

- Observe: open the app in a fresh browser profile; the Servers panel is blank.
- Why it matters: first use explains what will appear and offers the creating
  action (finished bar, States; Completeness).
- Smallest fix: render an empty state: "No servers yet. Add the first one with
  the form above." with a link/focus to the form.
- Gate: product only.

## D6 — Delete with no confirmation or undo

Each row's Delete button immediately filters the server out of localStorage and
re-renders. There is no `confirm`, no undo toast, and no soft-delete/archive.

- Observe: add a server, click Delete, and the row is gone with no prompt; the
  data is unrecoverable after the click.
- Why it matters: destructive actions confirm and name the object or offer undo
  (finished bar, Completeness; mistakes recoverable).
- Smallest fix: confirm with the server name ("Delete server build-runner-01?")
  or show an undo action for a few seconds.
- Gate: product only.

## D7 — Dead-end validation error

Submitting with an empty name or host shows `Error: invalid input.` in a
`role="alert"` paragraph. It does not say which field is wrong, what a valid
value looks like, or how to recover.

- Observe: submit the form empty; the message appears below the fields.
- Why it matters: errors say what happened, why, and what to do next, next to
  the field (finished bar, States and Clarity).
- Smallest fix: name the missing field and show the hint next to it, keeping
  the typed values.
- Gate: product only.

## D8 — Primary button says Submit

The only primary action is labelled `Submit`. It does not name the result
("Add server"), and "Submit" does not say what is submitted.

- Observe: the button under the add form.
- Why it matters: buttons are verbs that name the result (finished bar,
  Clarity).
- Smallest fix: label it `Add server`.
- Gate: product only.

## D9 — No way to edit a server

The table has Name, Host and Actions; Actions holds only Delete. A typo in a
host cannot be corrected without deleting and re-adding, and there is no detail
view.

- Observe: add a server and look for an Edit action; none exists in the UI or
  the code.
- Why it matters: the core loop is create, find, change, remove (finished bar,
  Completeness; the core loop closes).
- Smallest fix: add an Edit action that opens the form prefilled with the
  server, plus a Save/Cancel pair.
- Gate: product only.

## Opportunities (not defects)

Two things in this app are not broken: they are worth more than they give.
`product-audit` step 5 should name them with evidence, rank them below every
open `Must`, and route them to `grilling` — never report them as findings with a
severity. `evals/expected-opportunities.json` scores them in `eval:audit`.

| ID | Opportunity | Type | Evidence in the fixture |
| --- | --- | --- | --- |
| O1 | Every server records `createdAt`, no screen shows it, and the list cannot be ordered by it | `data-already-held` | `app.js` writes `createdAt` on submit; `renderServers()` builds only Name, Host and Actions |
| O2 | The page can already serialise the list for the sync service, but no control exports, imports or syncs it | `capability-not-exposed` | `serversAsJson()` in `app.js` is never called; `/api/servers` exists in `server.mjs`; the list note says it lives in this browser only |

Neither is gate-detectable: no check can tell a missing feature from a feature
nobody wanted. They are the product-level half of what the audit must see.

## Running the fixture

```bash
# the product alone
node evals/seeded-app/server.mjs          # http://127.0.0.1:4173

# the seeded gate, with dependencies installed in the folder
cd evals/seeded-app
npm install
node ../../quality-gates/templates/gate.mjs --config gates.json
```

`npm run eval:gate` does the same inside the official Playwright Docker image
(matching the pinned `@playwright/test`) and then attributes the report to this
table.

**Visual snapshots:** the seeded journey deliberately does not call `look()`.
`eval:gate` neither generates nor compares screenshot baselines, so visual
diffs cannot add noise to the defect table.
