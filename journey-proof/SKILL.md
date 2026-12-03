---
name: journey-proof
description: Prove user journeys work on the running product through the real interface, with read-back of every result, and keep them proven with end-to-end tests the gate runs. Use when implementing or verifying user-facing behaviour, or when asked what really works.
---

# Journey Proof

Show, on the running product, that a user can complete each **journey** and keep the result. A **proof** is a check through the interface the user actually uses (browser, desktop window, CLI, API), started the way the user starts it, ending in a **read-back** of the result from where it lives. Unit tests, a green build or a clean diff review are inputs, not proof.

Read [OPERATING.md](../product-audit/OPERATING.md) first: it owns decisions, evidence, durable files, severity and the verdict.

Ask of every proof, when writing it and when it passes: **which ordinary action could fail while this proof still passes?** A proof that passes on a broken product is a **false green**.

## Two modes

- **Author** (`writes` granted; implementation and fix stations): plan the cases, drive them, and encode them as e2e tests the gate runs.
- **Verify** (read-only; verify and review stations): run the gate, drive the cases the tests do not cover, and judge. Never edit files; report what must change.

The host picks the mode with its `mode` input. When it does not, an objective that asks to verify or judge means verify, and otherwise `writes` decides: granted means author, read-only means verify.

Steps 1-3 and 6 apply to both; step 4 is author only; step 5 is verify only.

## Process

### 1. Select

Take the journeys the objective names. Otherwise take those whose steps the change touches: read the spec and tickets, `git diff <base>...HEAD`, and `JOURNEYS.md`; when `FOCUS.md` exists, prove the journeys carrying its `Done when` first, and treat an expectation that only makes sense outside the focus as a `minor` finding for `product-audit` rather than a pass or a fail ([product-focus](../product-focus/SKILL.md#how-the-other-skills-use-it)). Read `DESIGN.md` and the design brief for the states, copy and patterns the built journey must show.

Write a proof plan table in `<evidence_dir>/plan.md`:

| Case | Start state | Actions | Expected result | Read-back |
| --- | --- | --- | --- | --- |
| First use | Empty data, no config | … | … | Reload, still there |

Cover the main path from first use, the main path with realistic data, and every ordinary failure the journey can meet: invalid input, empty or no-result data, an error from a dependency, not allowed, cancel. [The finished bar](../product-audit/FINISHED.md) lists the states to draw from. Expected results come from the spec, the design brief and `JOURNEYS.md`, never from what the code happens to do.

Done when every case has an expected result an outsider could check, and the false-green question has an answer for each.

### 2. Launch it for real

Start the product the way its user does: the documented command, a real build, real dependencies (the database, queue or service it really uses, in containers where the project provides them). Start first-use cases from a clean instance in an isolated home or data directory with no credentials, never from the owner's populated one: a populated instance cannot show the empty and not-configured states this case exists for.

Fake only an outer edge that is unsafe or unreachable (a payment provider, a third-party API without a sandbox); name each fake and keep the behavior under proof on the real side of it.

Done when the product answers on its real entry point and you recorded how it was started and against what.

### 3. Drive it as a user

- **Web and desktop**: browser automation with real clicks and typing. Calling handlers or dispatching synthetic events skips the part being proved.
- **CLI**: the real binary as a separate process; check output, exit code and files written.
- **API or worker**: the real route or job, with real auth.

Read back every result from where it lives, independently of the action that made it: reload, a new session, a restart, a list through the public interface. Check what the user sees against the design brief and the finished bar: the right state shows, feedback appears, nothing overflows at 375 px, the keyboard reaches the controls, the console is clean. Save evidence per step in `evidence_dir`.

Done when every case has run, with evidence per step and a read-back for every result.

### 4. Encode (author mode)

Encode each journey as one e2e test at the highest seam, its cases as steps or sibling tests, in the project's e2e runner. For web UIs use the Playwright kit that `quality-gates` installs (`journey.ts`): its auto fixture fails on console errors, page errors and failed requests; call `expectAccessible` and `expectNoHorizontalOverflow` on every screen the journey shows, and `look` on screens whose design the brief fixes. Apply the `tdd` skill for what makes a test worth keeping.

Make sure the gate runs these tests (the `e2e` check in `gates.json`); when the project has no gate, put `quality-gates` in `next` and save the driving script in `evidence_dir`.

New visual baselines are written only for screens this change designed or redesigned; say which in `decisions`. Accepting a changed baseline for any other screen is weakening a gate.

Prove each test bites: break the journey's central behavior once (comment out the save, return early), watch the test go red, restore it, and watch it go green. Record both runs.

Done when each journey's test passes, has been seen red against a broken product, and runs inside the gate.

### 5. Judge (verify mode)

Run `node scripts/gate.mjs` and read `.gate/report.json`. Every failing blocking check is a `major` finding (a `blocker` when it is a journey test on a `Must` journey), citing its log. A missing gate is a `major` finding with `quality-gates` in `next`.

Verify writes nothing, visual baselines included: run the gate so that a missing or changed snapshot fails instead of being written (`CI=1` does this with `quality-gates`' Playwright kit). A baseline this run would have written is a `major` finding asking for an author run, never a silent accept.

Then compare the cases you drove in step 3 with what the e2e tests cover. A case that failed is a finding; a case that passed but has no test is a `minor` finding asking for one.

A failure is a defect in the product. Keep the expectations as written; changing one is a product decision, handled by `owner_mode`.

### 6. Record

Update each journey in `JOURNEYS.md` (author mode; in verify mode list the changes under `artifacts` as proposed): `Proven (<date>, <test path>)` when every case passed with read-back and a test, `Broken` with the failing case otherwise, and the remaining gaps under **Open gaps**.

Report a table (journey, result, cases passed, test, evidence), failures first. Fill `next` with `implement` for each failure; when the whole product has not been audited since the last round of work, add `product-audit`. In verify mode the `JOURNEYS.md` updates are proposals: name the station that applies them (fix or deliver) in `next`, and when no host applies them, the `product-audit` entry makes the next audit fold them into the baseline.

## Verdict

- `pass`: every selected journey passed every case with read-back, the gate is green, and no `blocker` or `major` finding is open.
- `fail`: anything else that could be run; each finding gives the step, the expected and actual result, the evidence and how to reproduce it.
- `ask`: the result depends on an owner-only point (a credential the real dependency needs, an expectation the owner must change).

```json
{"verdict":"pass|fail|ask","summary":"","findings":[],"decisions":[],"questions":[],"artifacts":["<evidence_dir>/plan.md","JOURNEYS.md"],"next":[]}
```
