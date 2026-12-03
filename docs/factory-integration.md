# Wiring the skills into a software factory

How a factory that runs autonomous workers station by station (BB Factory or a similar system) should use these skills. No factory wires them into its stations yet; this is the contract a host implements.

## What the host provides

Each station prompt carries the skill's `SKILL.md` (inlined, or as a path the worker reads) plus the inputs from [OPERATING.md](../product-audit/OPERATING.md#inputs-from-the-host): `objective`, `scope`, `owner_mode`, `evidence_dir`, `base`, `writes`, `mode`, `signals`. The skills' sibling files (`FINISHED.md`, `OPERATING.md`, `OPPORTUNITIES.md`, `GATES.md`, `templates/`, and `product-focus/SKILL.md`, which the others link for the focus rules) must travel with them at the same relative paths: vendor the five folders whole.

The host adds a short "how this station differs from the skill" section only for what is truly station-specific (branch names, commit rights, the tracker). It never needs to strip interaction: the skills already end in a verdict instead of waiting for a person.

The host parses the last fenced `json` block of the reply. An unparseable reply counts as `fail`.

## When the worker is already a magpie agent

A factory whose workers run as agents magpie manages (omp, Claude Code, Codex) needs no vendoring: the skills are in the magpie library, symlinked at this repository, and every agent reaches them through its `magpie-skills` router skill, sibling files and `templates/` included. The station prompt then names the skill and supplies the inputs above, instead of carrying its text. Vendoring stays the route for a worker outside magpie, or for a factory that pins a skill version per run the way BB Factory pins Matt Pocock's.

## Where each skill runs

```mermaid
flowchart LR
  subgraph Onboarding
    PF[product-focus] --> QG1[quality-gates: install] --> PA1[product-audit]
  end
  subgraph "Feature run"
    G[grill] --> ED{UI or flow changes?}
    ED -->|yes| X[experience-design] --> S[spec]
    ED -->|no| S
    S --> T[tickets] --> I[implement + journey-proof author]
    I --> R[review] --> V[verify: gate + journey-proof verify]
    V -->|fail| F[fix] --> R
    V -->|pass| D[deliver]
  end
  subgraph Maintenance
    QG2[quality-gates: maintain] --> PA2[product-audit: re-baseline] --> N[next feature, veto window]
  end
  PA1 --> N
  N --> G
```

| Station | Skill and mode | Host input | Verdict → transition |
| --- | --- | --- | --- |
| Focus (first run on a project, or when the goal is contested) | `product-focus` | `writes` granted | `ok` → onboarding continues; `ask` → park: two products to choose between, or a `Confirmed` goal that would have to change |
| Onboarding a project | `quality-gates` (install), then `product-audit` | `writes` granted | `ok` → continue; `ask`/`fail` → park for the owner |
| Design (after grill, when the objective touches UI or a user flow) | `experience-design` (HTML mockup; the UX Pilot canvas only when a person is present, see [UXPILOT.md](../experience-design/UXPILOT.md)) | `writes` granted, `scope` = the journey | `ok` → spec; `ask`/`fail` → park |
| Spec | The host's spec skill, reading the design brief | | |
| Implement, per ticket touching a journey | `journey-proof` (author) alongside the host's implement skill | `writes` granted | `fail` → its findings feed the implementer's own loop; no separate transition |
| Verify | `journey-proof` (verify): runs the gate, drives uncovered cases | read-only | `pass` → deliver; `fail` → fix round with `findings`; `ask` → park |
| Fix | The host's fix skill, given the verify `findings` | `writes` granted | |
| CI on the delivery PR | `node scripts/gate.mjs` | | red → fix round |
| Maintenance, weekly | `quality-gates` (maintain), then `product-audit` (re-baseline) | `writes` granted | `next[0]` → candidate runs |

The gate command is the run's verify command. A host that derives CI from project scripts should run `node scripts/gate.mjs` when `gates.json` exists, instead of deriving its own list.

## Owner involvement

`owner_mode` is a project setting the host passes to every station:

- `veto` (default): workers decide product questions and record them with `owner_review: "veto"`. The host shows those decisions to the owner (notification, PR body, run page) and lets them overturn one within a window (for example 24 hours) before the dependent work merges or deploys. An overturned decision becomes the objective of a follow-up run.
- `autonomous`: decisions are recorded; nothing waits.
- `approve`: product decisions park the run as an `ask`.

`FOCUS.md` is the project's goal, and its `Status` line decides how hard it binds: an `Inferred` goal (written by `product-focus`) binds the workers but not the owner, so a request of theirs that leaves it is carried out with the conflict recorded; a `Confirmed` goal is owner-only to contradict. The owner confirms by editing that line — the host should surface it the way it surfaces a veto decision, and no station promotes it.

Owner-only points (money, authority, credentials, irreversible effects, spec, ADR or `Confirmed` focus contradictions, weakening a gate) always park the run, whatever the mode. A UX Pilot design run spends credits, so it is one of them.

## Choosing the next feature

In maintenance, the host asks `product-audit` for the next feature. The audit orders `next` by consequence for the user: `next[0]` is the single `Must` item to build, and its `why` carries the rationale and the evidence. The host announces it under `owner_mode` and starts a feature run with that objective. Maintenance runs never add features on their own; this hand-off is the only path from audit to new behavior.

When no `Must` is open, `next[0]` may instead be an **opportunity** (`O1`, `O2`, … from [OPPORTUNITIES.md](../product-audit/OPPORTUNITIES.md)) routed to `grilling`. The host starts that run at the grill station, never at spec: an opportunity is new behaviour whose decisions belong to the owner. The owner's input to the audit is `SIGNALS.md`, which the host passes as `signals` and nobody but the owner writes.

At the same maintenance run the audit closes the experiments in `EXPERIMENTS.md`: a `Lost` result is evidence for the next objective, an `Overdue` one is a decision the owner sees before another round, and a shipped opportunity without an experiment is a `learnability` finding.

## Blocking rules the host enforces

- Verify cannot `pass` with an open `blocker` or `major` finding, or with the gate red.
- A diff that weakens the gate needs an owner decision on record: removing a check, setting `blocking: false`, adding or extending a waiver, raising a threshold, adding an allow-list entry, or accepting a visual baseline outside the designed screens. Adding checks and tightening them is the gate's ratchet and needs none. The host's review should reject a weakening diff without the decision.
- `minor` findings go into the PR body and the next audit's baseline; they never block.
- Opportunities are not findings: they carry no severity, never block verify or delivery, and only enter a run through `grilling` after the owner picks one.
- A diff that builds a capability `FOCUS.md` lists as out of focus needs an owner decision on record; the host's review should reject it otherwise.

## Mapping onto BB Factory today

For reference when the integration is built (`~/Projects/bb-factory`, December 2026):

- Vendor the five folders the way `scripts/vendor-matt-skills.mjs` vendors Matt Pocock's skills, and inline them with `skillSection`.
- Verdicts map directly: `journey-proof` verify returns `pass|fail|ask` like the verify station; `product-focus`, `quality-gates`, `product-audit` and `experience-design` return `ok|ask|fail` like the spec and setup stations.
- New pieces: a `focus` station ahead of onboarding, a `design` station in the feature Procedure between grill and spec, `owner_mode` in the project's Autonomy policy, `node scripts/gate.mjs` as the default `verifyCommand` and as the CI command when `gates.json` exists, and the scorecard and decisions in `JOURNEYS.md` as the evidence behind `pilot announce`.
