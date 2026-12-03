---
name: quality-gates
description: Install and maintain one deterministic gate command for a project (code, product, infrastructure and security checks) plus its CI job, with dated waivers and no silent weakening. Use when a project has no gate, its stack changed, a waiver expired, or a check must be added.
---

# Quality Gates

Give the project one **gate**: a single command, `node scripts/gate.mjs`, that runs every deterministic check the project needs and exits non-zero when any blocking check fails. It is the verify command every station runs and the job CI runs on every change. Agents judge; the gate makes sure what can be checked mechanically always is.

Read [OPERATING.md](../product-audit/OPERATING.md) first: it owns decisions, evidence, severity and the verdict. The gate is a **ratchet**: checks are added and tightened freely, never removed, loosened or waived without the owner (an owner-only decision).

The runner, the Playwright kit and the CI workflow are templates in [templates/](templates/); the check catalog is [GATES.md](GATES.md). Copy the templates, never rewrite them.

## Modes

- **Install**: no `gates.json` yet. Run every step.
- **Maintain**: `gates.json` exists. Run step 1, then reconcile: add checks for stack the gate does not cover yet (steps 2-4 for those only), treat each expired waiver as a failing check to fix, and refresh the runner and kit from the templates. Refresh `gate.mjs` and `journey.ts` by copying them whole; never overwrite the adapted `playwright.config.ts` or `gates.json`. Carry on at step 5.

## Process

### 1. Detect

List what the project contains, from files rather than guesses: package manifests and lockfiles, their `scripts`, languages, a web UI (an HTML entry, a frontend framework, a dev server), a CLI binary, Dockerfiles, Compose files, shell scripts, CI workflows, Terraform or Kubernetes manifests, and the existing CI. Read `JOURNEYS.md` for the journeys that need e2e tests, and `FOCUS.md` when it exists for whether a product check applies at all: a Lighthouse budget belongs to a page the focus names, not to every page that happens to be public ([product-focus](../product-focus/SKILL.md#how-the-other-skills-use-it)).

Done when every row of the [catalog](GATES.md) has been marked applicable or not, with the file that decides it.

### 2. Choose checks

Take every applicable check from the catalog. Prefer the project's own commands (`npm run lint` over a new linter); add a tool only where the project has none for that row. Every check gets a stable `id`, its `layer`, a `timeout`, and runs non-interactively without network access beyond package and image downloads.

Done when every applicable row maps to a check, and every inapplicable row has its reason.

### 3. Install

- Copy [templates/gate.mjs](templates/gate.mjs) to `scripts/gate.mjs` and write `gates.json` at the repo root ([example](templates/gates.example.json)).
- For a web UI: add `@playwright/test` and `@axe-core/playwright` as dev dependencies, copy [templates/e2e/journey.ts](templates/e2e/journey.ts) into the e2e folder and adapt [templates/e2e/playwright.config.ts](templates/e2e/playwright.config.ts) (base URL, web server command). The `e2e` check runs the suite; `journey-proof` writes the journey tests.
- Add a `gate` script to the manifest when the project has one (`"gate": "node scripts/gate.mjs"`).
- Add `.gate/` and `.evidence/` to `.gitignore`.
- CI: when the project has no CI, copy [templates/ci/github-gate.yml](templates/ci/github-gate.yml) to `.github/workflows/gate.yml`. When it has CI, add one job or step that runs the gate and uploads `.gate/`, and leave the existing jobs alone.

Done when the files are in place and `node scripts/gate.mjs --list` prints every chosen check.

### 4. Baseline

Run the gate. For every failing check, decide by cost:

- Fix it now when the fix is mechanical and behavior-preserving (formatting, an auto-fixable lint rule, a missing label).
- Otherwise file a ticket in the tracker for it, then make the check non-blocking with a `waiver` naming that ticket and an `until` date 30 days ahead. While installing a gate where none existed, each waiver is a product decision under `owner_mode`; once the gate is green, adding or extending one is owner-only and goes to the `ask` round.

A check that cannot run in this environment (no Docker, no browser) is not waived: leave it blocking and report the missing prerequisite as a finding.

Done when the gate exits 0 here, or every remaining failure is a missing prerequisite reported as a finding.

### 5. Prove it bites

For each layer, make one deliberate violation (a type error, a lint error, an input without a label, a `docker` misconfiguration, a fake secret in a scratch file), run only the affected checks with `--only`, see them fail, and revert. A check that stays green on its own violation is broken: fix the command.

Done when every layer has been seen red on a deliberate violation and green after the revert.

### 6. Hand off

Commit the gate when `writes` is granted. Report the checks by layer, the waivers with their tickets and dates, and the prerequisites CI needs (secrets, Docker, browsers). Every `Must` journey without an e2e test is a `major` finding (lens `code`), never silence: a gate with no `e2e` check does not protect the journeys, and the report says so in its first line. When the product has no server the kit can start (a plugin, an extension, a desktop shell), say what harness the e2e needs (a throwaway host, a fixture backend) and put it in `next` as an `implement` ticket. Fill `next` with `journey-proof` for every `Must` journey without an e2e test.

## Rules for every station

- The gate is the verify command. A change that turns it red is not done.
- Never delete a check, set `blocking: false`, extend or add a waiver, raise a threshold, or update a visual baseline to make a failure pass. Those are owner-only; put them in the `ask` round with the failing evidence.
- An expired waiver is a failing check: fix the underlying problem, don't move the date.
- `.gate/report.json` is the evidence; cite it and the failing log.

## Verdict

- `ok`: the gate is installed or reconciled and every layer was proven to bite; any waiver it carries is recorded with a ticket and a date, and this run removed no check and loosened no threshold. Missing prerequisites and red checks this run cannot fix are `major` findings; they do not turn `ok` into `fail`.
- `ask`: an owner-only point blocks the gate: a waiver, a removed check, a paid tool, a CI secret.
- `fail`: the gate cannot be installed; findings say why.

```json
{"verdict":"ok|ask|fail","summary":"","findings":[],"decisions":[],"questions":[],"artifacts":["gates.json","scripts/gate.mjs",".github/workflows/gate.yml"],"next":[]}
```
