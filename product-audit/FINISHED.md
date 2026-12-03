# The finished bar

The product-level standard a project meets before it counts as finished. `product-audit` judges against it, `experience-design` designs to it, `journey-proof` checks it on the running product. This file is the single source of truth for all of them.

Checks marked *(gated)* are also enforced mechanically by the gate `quality-gates` installs: a gated check that fails there is a `major` finding without further judgement. The rest need an agent looking at the running product.

Each check says what to look for and how to observe it. Apply what the interface reaches: a CLI has no hover state, but it does have empty, error and progress states. Web-specific checks are marked *(web)*.

A check fails only on observed evidence. "Could be nicer" is not a failure.

Apply the bar to what the focus keeps: when `FOCUS.md` exists, a surface serving nothing in its goal is a cut-line question for `product-audit`, not a bar failure to polish.

## 1. Completeness: can the user finish the job?

- **The core loop closes.** Whatever the user creates, they can find again, change, and remove or archive. A create without an edit, or a list without a way back to the item, is a missing capability.
- **Nothing dead-ends.** Every screen and every command output offers a next action: continue, go back, retry, or a pointer to what to do.
- **Finding scales.** Once a list can grow past one screen, there is search, filter or sort that matches how the user thinks about the items.
- **Mistakes are recoverable.** Destructive actions either confirm and name the object ("Delete server `db-01`?") or offer undo. Edits can be cancelled without losing the original.
- **Their data is theirs.** Where the product holds the user's data, they can get it out (export, backup, or a documented location) and back in.
- **What varies per user is configurable.** Settings exist for what users actually differ on, with sensible defaults so first use needs none.
- **First use is designed.** A new user, with no data and no configuration, is told what the product is for and shown the first action.

## 2. States: does every screen handle every situation?

For each screen or command, check every state that can occur in production:

| State | What finished looks like |
| --- | --- |
| First use / empty | Explains what will appear here and offers the action that creates it. Never a blank area. |
| No results | Says the search or filter matched nothing and how to widen it. Distinct from first-use empty. |
| Loading / in progress | Feedback appears within about a second; long operations show progress or what is happening. CLI: a progress line or spinner on long steps. |
| Populated | Realistic data, not demo data: real lengths, real counts. |
| Overflow | Long names, many items, big numbers wrap, truncate with full value reachable, or paginate. Nothing escapes its container. |
| Error | Says what happened, why, and what to do next, in the user's words. Recoverable errors offer a retry. Input is kept. CLI: message on stderr and a non-zero exit code. |
| Partial failure | When some items fail, the user can see which and act on them. |
| Success | The result is visible: the new item appears, a confirmation names what changed. |
| Disabled / not allowed | Says why and what would enable it. |
| Backend down / offline | The interface says the service is unreachable instead of hanging or showing empty data. |

## 3. Clarity: can a newcomer understand it?

- **Five-second test.** On each main screen, a newcomer can say what this is, where they are, and what they can do here.
- **One primary action per screen**, visibly stronger than the rest.
- **The user's words.** Labels, buttons and messages use the domain terms from `GLOSSARY.md` and the user's vocabulary, never internal IDs, table names, stack traces or HTTP codes.
- **Buttons are verbs that name the result**: "Save server", not "Submit" or "OK".
- **Same thing, same name, same place.** A concept has one name across screens, docs and CLI flags; recurring controls sit in the same position.
- **Immediate feedback.** Every action visibly does something within about 100 ms (pressed state, spinner, optimistic update).
- **Help is where the question arises**: inline hints on non-obvious fields, `--help` with examples for CLIs, empty states that teach.

## 4. Trust: is it safe to rely on?

- **Saved means saved.** The result survives reload, restart and a second session *(gated: journey tests read back)*. Unsaved changes warn before they are lost.
- **Validation before submission**, next to the field, saying how to fix the value. Valid input is never rejected for formatting the product could normalise.
- **No silent failure.** A failed background action surfaces to the user. The browser console stays free of errors and the page's own requests succeed *(web, gated)*.
- **Secrets stay hidden** in the interface, logs and error messages, and out of the repository *(repository: gated)*.

## 5. Look: does it look finished?

- **Clear hierarchy.** The eye lands first on what matters most: size, weight and position agree on importance.
- **Consistent spacing and alignment** from one scale; edges line up across sections.
- **Few type sizes** (about four) with consistent roles; body text is comfortable to read.
- **Colour carries meaning** (status, primary action, danger) consistently, never as the only signal.
- **Works at phone and desktop width** *(web)*: check at 375 px and 1280 px; no horizontal scrolling *(gated)*, no overlapping elements.
- **Matches `DESIGN.md`** when it exists: tokens, components and patterns are the project's own, not one-off values.

## 6. Access: can everyone operate it?

- **Keyboard reaches everything** in a logical order, with a visible focus indicator *(web/desktop)*.
- **Every input has a label**; every meaningful image or icon-only button has a text alternative *(web, gated)*.
- **Text contrast** meets WCAG AA (4.5:1 for body text) *(web, gated)*.
- **Motion respects reduced-motion settings** *(web)*.

## 7. Operability: can someone else run it?

- **Install and launch from the README alone**, on a clean machine or container, without tribal knowledge.
- **Configuration errors are explained at startup**: which setting, what is wrong, an example of a valid value.
- **The running version is visible** (about screen, `--version`, health endpoint).
- **Upgrades keep data**: migrations run automatically or the README says how.

## 8. Engineering floor: does it stay finished?

- **One gate, always green.** A single command runs every check below and passes on the default branch; CI runs it on every change *(gated)*.
- **Every proven journey has a test** that the gate runs and that fails when the journey breaks *(gated)*.
- **Code checks pass**: typecheck, lint, format and tests in the project's own tools *(gated)*.
- **Infrastructure is valid**: Dockerfiles, Compose files, shell scripts, CI workflows and IaC lint clean and validate *(gated)*.
- **No known high or critical vulnerability** in dependencies or container configuration *(gated)*.
- **Waivers are rare and dated.** Every non-blocking check names its reason and an expiry date; none has expired *(gated)*.

## 9. Learnability: can the next decision be made from evidence?

- **Every `Must` journey leaves a trace.** Finishing it and failing it are both observable afterwards (an event, a log line, a counter), so nobody has to guess whether people get through.
- **The trace has a home.** The README or `docs/` says where those signals are read. A signal nobody can find is not a signal.
- **First use is measurable.** How many new users reach the first saved result is answerable without writing new code first.
- **What users say is kept.** Requests and complaints land somewhere durable (`SIGNALS.md`, a tracker label), so the next audit can point at them instead of guessing.
- **An opportunity ships with its judge.** Before it is built, the number that will say whether it worked is named with its source and a kill date (`EXPERIMENTS.md`); a result nobody reads is not a result.

Findings from this section use the lens `learnability`. Nothing here is gated: a product can be finished and unmeasurable, which is exactly how it stops improving.
