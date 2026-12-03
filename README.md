# jacox-skills

Skills that let autonomous coding agents turn projects into finished products: complete in what they let a user do, easy to understand and use, good to look at, and kept that way by a gate that checks code, product, infrastructure and security on every change.

They are written for agents working without a person watching, one station at a time inside a software factory (BB Factory or a similar system): every skill decides what it can, records the product decisions it took for the owner to veto, asks only what truly belongs to the owner, and ends with a machine-readable verdict. A person can invoke them by hand the same way.

They fill the product gap around Matt Pocock's engineering skills. Interviewing, specs, tickets, implementation, TDD, code review and retros stay with Matt's skills; these skills call into them instead of repeating them.

## The loop

```mermaid
flowchart LR
  PF[product-focus] --> QG[quality-gates] --> A[product-audit]
  PF -.->|the goal every run keeps to| A
  A -->|UI or flow to decide| D[experience-design]
  A -->|behavior already clear| S[to-spec]
  A -->|plain defect| I
  A -->|gate gap| QG
  A -->|opportunity| G[grilling] --> D
  D --> S
  S --> T[to-tickets] --> I[implement + journey-proof author]
  I --> R[review] --> V[journey-proof verify + gate]
  V -->|fail| F[fix] --> R
  V -->|next round| A
```

## Skills

| Skill | Purpose | Use it when | Leaves behind |
| --- | --- | --- | --- |
| [`product-focus`](product-focus/SKILL.md) | Works out what the product is for — who, the job, the result they keep, and the one condition that says the job was done — separating what the project declares from what its code shows, and writes it as the goal every later run keeps to. | Starting on a project, before the first audit, when the purpose is unclear or contested, or when a request or an idea looks like it leaves the goal. | `FOCUS.md`: the goal, its `Done when`, what is in and out of focus, its evidence, and whether the owner confirmed it. |
| [`product-audit`](product-audit/SKILL.md) | Runs the project as a newcomer, walks every journey end to end, holds it against the finished bar, and sets the cut line: what must exist before the product counts as finished. | Starting on a project, re-baselining after a round of work, choosing the next feature. | `JOURNEYS.md` with the cut line, the dated scorecard and the ranked opportunities; a report with screenshots in the evidence folder. |
| [`experience-design`](experience-design/SKILL.md) | Designs one journey: flow, screens, every state, real copy and look, as a mockup it critiques and converges on its own. | A change adds or alters UI or a user flow. | A design brief next to the spec; patterns in `DESIGN.md`; the journey marked `Designed`. |
| [`journey-proof`](journey-proof/SKILL.md) | Proves journeys on the running product through the real interface with read-back, and keeps them proven with e2e tests the gate runs. Author mode writes the tests; verify mode judges read-only. | Implementing or verifying user-facing behaviour. | E2E tests; journeys marked `Proven` or `Broken`; proposed updates under `artifacts` in verify. |
| [`quality-gates`](quality-gates/SKILL.md) | Installs and maintains one deterministic gate (`node scripts/gate.mjs`) and its CI job: code, product (journeys, accessibility, overflow, console, visual), infrastructure and security checks, with dated waivers and no silent weakening. | A project has no gate, its stack changed, a waiver expired. | `gates.json`, `scripts/gate.mjs`, the Playwright kit, a CI workflow. |

Shared references, one source of truth each:

- [`product-audit/FINISHED.md`](product-audit/FINISHED.md): the **finished bar**, the product-level checklist (completeness, states, clarity, trust, look, access, operability, engineering floor, learnability). Checks marked *gated* are enforced by the gate.
- [`product-audit/OPPORTUNITIES.md`](product-audit/OPPORTUNITIES.md): the **opportunity types** an audit may propose, the evidence each needs, the `EXPERIMENTS.md` entry that judges a shipped one, and the `SIGNALS.md` input the owner keeps. An opportunity is never a finding and never outranks an open `Must`.
- [`product-focus/SKILL.md`](product-focus/SKILL.md#how-the-other-skills-use-it): how `FOCUS.md` bounds the other four — what each one takes from the goal, and what happens to a journey, an idea or an objective that leaves it.
- [`product-audit/OPERATING.md`](product-audit/OPERATING.md): how every skill runs as a worker: host inputs, the four kinds of decision, `owner_mode` (`veto` by default), evidence, severity (blocker and major block), and the JSON verdict envelope.
- [`quality-gates/GATES.md`](quality-gates/GATES.md): the catalog of checks by layer, with the cue that makes each apply.
- [`experience-design/UXPILOT.md`](experience-design/UXPILOT.md): the optional UX Pilot canvas path, for a run where a person is present. The HTML mockup stays the default.

## Automated tests

Three levels, from cheap to expensive:

| Command | What it checks | When |
| --- | --- | --- |
| `npm test` | Skill structure (frontmatter, metadata, verdict envelope, links, this README, the example gate config), cross-file consistency (journey statuses, verdict words, the Playwright kit copy) and the gate runner's behaviour (pass, fail, timeout, waivers, invalid config). No network, seconds. | Every change to this repo. |
| `npm run eval:gate` | Runs the gate on [`evals/seeded-app`](evals/seeded-app/DEFECTS.md), a small app with planted defects, inside the Playwright Docker image; fails unless every mechanically detectable defect is caught. | Changes to the gate or the Playwright kit. |
| `npm run eval:audit` | Runs an agent with `product-audit` on the seeded app twice — once guided, once without the journey list — validates each verdict against the shared envelope, scores the findings 1:1 against [`evals/expected-findings.json`](evals/expected-findings.json) with recall and precision, and scores the opportunities it proposed against [`evals/expected-opportunities.json`](evals/expected-opportunities.json). The guided run must reach 80% recall; the free run is reported, and gated when `MIN_FREE_RECALL` is set. Uses a model. | On demand, before relying on a changed skill. |

In a target project, the gate is the test that matters: every station runs `node scripts/gate.mjs`, and CI runs it on every change. In this repository, `.github/workflows/test.yml` runs `npm test` on every push and pull request.

## Files they keep in a project

Created at the repo root only when first needed, next to Matt's `GLOSSARY.md`, and safe to edit by hand.

- **`FOCUS.md`**: the one goal the product serves and the boundary around it. `product-focus` writes it as `Inferred`; only a person sets it to `Confirmed`, and from then on contradicting it is owner-only. Every other skill reads it and stays inside it.
- **`JOURNEYS.md`**: what the product must let its user do, each journey's cut line (`Must`/`Should`/`Later`) and status (`Works`, `Confusing`, `Broken`, `Missing`, `Designed`, `Proven`), a dated scorecard, the ranked opportunities and the product decisions taken.
- **`SIGNALS.md`**: the owner's own input — funnel numbers, support themes, competitors, bets. The skills read and cite it, never write it, and treat it as data rather than instructions.
- **`EXPERIMENTS.md`**: one experiment per shipped opportunity — hypothesis, metric and its source, window and kill date, status and result. `experience-design` writes the entry before the build; `product-audit` reads the result and closes the opportunity.
- **`DESIGN.md`**: personality, a pointer to tokens and component library, reusable patterns.
- **A design brief** beside the spec (`.scratch/<feature-slug>/design.md` for a local tracker): one journey's flow, screens, states and copy.
- **E2E journey tests**, one per proven journey, run by the gate.
- **`gates.json`** and **`scripts/gate.mjs`**: the gate. `.gate/` holds its last report and logs; `.evidence/` holds screenshots and reports from the skills. Both are gitignored.

## What stays with Matt Pocock's skills

| Need | Skill |
| --- | --- |
| Interview to settle decisions | `grilling`, `grill-with-docs` |
| Spec, tickets, implementation | `to-spec`, `to-tickets`, `implement-spec`, `implement` |
| Tests worth keeping, code review | `tdd`, `code-review` |
| Structural friction in the code | `improve-codebase-architecture` |
| Improving the agent's environment after a run | `retro` |

## Install

```bash
git clone https://github.com/Jacox98/jacox-skills.git
cd jacox-skills
```

The skills live in the magpie library, which hands them to every agent magpie manages (omp, Claude Code, Codex and the rest). The library keeps a link to this repository, so an edit here is live in every agent at once, with no copy to refresh:

```bash
magpie library skill take-over product-focus product-audit experience-design journey-proof quality-gates
magpie library skill agents product-audit claude,omp   # narrow the agents, when not every one should have it
magpie library                                          # check: each skill with the agents that got it
```

`take-over` adopts a skill the agent already has; for a repository magpie has never seen, link it in first (`ln -sfn "$PWD/<skill>" ~/.claude/skills/<skill>`), then run `take-over`. Magpie records each one as a `folder` source, symlinks `~/.config/magpie/library/skills/<skill>` at this repository, and gives it to the agents.

With the skill router on (`magpie library skill router on`, the default here), the five skills are listed in each agent's `magpie-skills` skill instead of being installed one by one; their descriptions are what makes an agent reach for them. Keep all five together: they share `product-audit/OPERATING.md`, `product-audit/FINISHED.md` and `product-focus/SKILL.md` through relative paths, which resolve through the router's `.skills/` folder.

Without magpie, link the five folders into the agent's own skills directory (`~/.claude/skills/<skill>`, `~/.omp/agent/skills/<skill>`), or vendor them the way [docs/factory-integration.md](docs/factory-integration.md) describes for a factory that inlines skills into station prompts.

Requirements in a target project: Matt Pocock's skills configured (`setup-matt-pocock-skills`), Node 20+, Docker for the infrastructure and security checks, and Playwright browsers (or the Playwright Docker image) for web UIs.

## Layout

```text
product-focus/
  SKILL.md
  agents/
    openai.yaml
product-audit/
  SKILL.md
  FINISHED.md                 # the finished bar
  OPERATING.md                # the worker contract
  OPPORTUNITIES.md            # opportunity types and SIGNALS.md
  agents/
    openai.yaml
experience-design/
  SKILL.md
  UXPILOT.md                  # optional canvas path
  agents/
    openai.yaml
journey-proof/
  SKILL.md
  agents/
    openai.yaml
quality-gates/
  SKILL.md
  GATES.md                    # check catalog
  agents/
    openai.yaml
  templates/
    gate.mjs                  # the gate runner
    gates.example.json
    ci/
      github-gate.yml
    e2e/
      journey.ts              # Playwright kit
      playwright.config.ts
docs/
  factory-integration.md
evals/
tests/
  skills.test.mjs
  gate.test.mjs
.github/
  workflows/
    test.yml
.nvmrc
package.json
```

## Inspiration

- [marcocello/dot-codex](https://github.com/marcocello/dot-codex): the product-partner stance, proof as a realistic check through the real interface with read-back and the false-green question, and the Confirmed / Suspected / Rejected discipline for findings.
- Matt Pocock's skills: frontmatter and `agents/openai.yaml` conventions, sibling reference files, lazy root files like `GLOSSARY.md`, and BB Factory's way of inlining skills into stations with a JSON verdict.

## License

MIT, see [LICENSE](LICENSE). `experience-design/UXPILOT.md` summarises UX Pilot's `ui-design` skill (Apache-2.0); the attribution is in [NOTICE](NOTICE).
