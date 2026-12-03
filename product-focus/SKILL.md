---
name: product-focus
description: Work out what a project's product is for and write it in FOCUS.md as the one goal every later run keeps to, separating what the project declares from what its code shows. Use when a project has no FOCUS.md, when its purpose is unclear or contested, before the first product-audit, or when a request, a journey or an idea looks like it leaves that goal.
---

# Product Focus

Say what this product is **for**, in one sentence, and write it where every later run reads it. Without that sentence each run re-derives the purpose from whatever it happened to open, and the product drifts one reasonable decision at a time.

Read [OPERATING.md](../product-audit/OPERATING.md) first: it owns decisions, evidence, durable files, severity and the verdict. This skill is read-only on product code; the only durable file it writes is `FOCUS.md`, and its working notes go to `evidence_dir`.

The **focus** is one goal: who the product is for, the job it does for them, the result they keep, and the one condition that says the job was done. Journeys, designs, checks and ideas are judged against it — never the other way round.

## Modes

- **Write**: no `FOCUS.md` yet. Run every step.
- **Revisit**: it exists. Run steps 1 and 2 against today's product, then step 3 on what changed. A `Confirmed` goal belongs to the owner: propose a change in `questions`, never rewrite it. An `Inferred` goal you may correct, with the evidence that corrects it recorded as a product decision.

## Process

### 1. Read what the project declares

Take the purpose from what the project says, in this order, and quote the line you took it from: `README`, the package manifest's `description`, `GLOSSARY.md`, ADRs in `docs/adr/`, the landing or docs copy the product ships, `docs/agents/issue-tracker.md`, `JOURNEYS.md` (its opening and its `Must` journeys), `SIGNALS.md` (the owner's bets), and the repository description.

A document that names a user, a job and a result is **declared** evidence. A slogan without a user ("the best way to manage things") is not: it goes under open questions.

Done when every declared statement is quoted with its source, or you can say no document states one.

### 2. Read what the project does

The code is the other witness, and it argues with marketing. Look at: entry points and routes or CLI commands, the data model (what the product stores is what it is about), the dependencies it pays for, the first screen a new user meets, and `git log` for where the work actually went in the last months.

When the product starts in seconds from its documented command, start it and look at the first screen. Otherwise work from the code and say so.

Done when you can name, as **built** evidence, the three things this product lets someone do most directly.

### 3. Reconcile declared and built

Declared and built rarely match. Name the gap in one line each:

- **Declared, not built**: the goal is an intention. The focus may still state it, marked as the goal the product is heading for, with the gap listed as the work.
- **Built, not declared**: the product does something nobody wrote down. If it serves the declared user, the focus states it; if it serves nobody from step 1, it goes under **Out of focus** and becomes a `Drop` candidate for the audit.
- **Contradiction**: the declared goal and the built product serve different users. The declared one wins, because a person wrote it; say in the file which evidence lost and why.

One goal only. If you cannot write it in one sentence without "and", this project carries two products: write the one the evidence supports best, put the other in `questions` as an owner question with your recommendation, and never silently pick for them.

Done when the conflicts are named and one goal stands.

### 4. Draw the boundary

A goal nobody can fail is decoration. Write:

- **Done when**: the one condition that says the product did its job for one user, observable from outside (a result they keep, a job finished without help).
- **In focus**: each capability or journey that serves the goal, with the evidence that puts it there.
- **Out of focus**: what was considered and left out, each with its reason and the date. This is the record of what the project said no to, so the next run does not propose it again.
- **Not for**: who this product does not serve, when the code or the docs invite the confusion.

Done when every capability you found in step 2 is either in focus or out of it, with a reason.

### 5. Write FOCUS.md

Create or update `FOCUS.md` at the repo root:

```markdown
# Focus

**Goal:** <who it is for, the job it does for them, the result they keep: one sentence>
**Status:** Inferred (<date>, product-focus) | Confirmed (<date>, <who>)
**Done when:** <the one condition, observable from outside, that says the job was done>

## Who it is for

- <the user, named by what they do> — <what they arrive with, what they leave with>
- **Not for:** <who this product does not serve> — <why>

## In focus

- <capability or journey> — <how it serves the goal> (declared: <source> | built: <route, command, table>)

## Out of focus

- <what was left out> — <why> (<date>)

## Evidence

- **Declared:** <file, and the line it says>
- **Built:** <routes, commands, stored data, dependencies>
- **Conflict:** <where the two disagree and which one this file follows>

## Open questions

- Q1 <what only the owner can settle> — recommended: <your answer>
```

`Status` is the whole contract of this file:

- **`Inferred`** is what this skill writes. It binds the skills immediately — that is the point of the file — but it never binds the owner: a request of theirs that leaves an inferred focus is carried out, with the conflict recorded as a product decision.
- **`Confirmed`** is the owner's word, set only by a person editing the line (or by answering the `ask` round under `owner_mode: approve`). No skill promotes `Inferred` to `Confirmed`, ever. From then on, a contradiction with the goal is owner-only, like a contradiction with the spec.
- Whatever a person wrote in this file stays. Add, mark and date; never silently rewrite their sentence.

Done when `FOCUS.md` holds a goal, a `Done when`, both boundary lists, its evidence and its status.

### 6. Hand off

Report the goal, the status, what the reconciliation cost (which evidence lost), and the boundary lists. Then fill `next`:

- No `JOURNEYS.md`, or one written before this focus → `product-audit`: it sets the cut line inside the focus.
- Two products and the owner must choose → `grilling`, with the question's id in `for`.
- A capability now out of focus whose code still ships → `product-audit`, which decides `Drop` with the owner's window.
- No gate yet → `quality-gates`.

## How the other skills use it

`FOCUS.md` is the fixed reference, not a second opinion. Every skill reads it when it exists and stays inside it:

| Skill | What it takes from the focus |
| --- | --- |
| `product-audit` | The purpose statement it would otherwise re-derive, the ranking of `Must` and `Should` by contribution to the goal, `Drop` for journeys serving nobody in it, and the rule that an opportunity outside the focus is not proposed. It appends the dated **Out of focus** lines itself; the goal, the boundary and the status stay this skill's |
| `experience-design` | The user and the job a screen must serve; a design that needs to leave the focus is raised, not drawn |
| `journey-proof` | Which journeys matter first when the objective names none, and whether an expectation only makes sense outside the focus |
| `quality-gates` | Whether a product check applies at all: a public page's Lighthouse budget matters when that page is part of the focus |

When something leaves the focus, what happens depends on what it is:

| What leaves the focus | What happens |
| --- | --- |
| A journey the product already supports | `Drop` in the cut line with `FOCUS.md` cited: a product decision under `owner_mode`. Deleting the code stays owner-only |
| An idea or opportunity | Not proposed. One dated line under **Out of focus**, so the next run does not re-derive it |
| The run's own objective | `Inferred` focus: do the work and record the conflict as a product decision. `Confirmed` focus: park it as an `ask` with the contradiction as evidence |
| A design, a test or a check that would only serve an out-of-focus user | Reported in the findings, not built |

Nothing is thrown away silently, and nothing outside the focus is built silently.

## Verdict

- `ok`: `FOCUS.md` is written or proposed, with one goal, its status and its boundary.
- `ask`: the project carries two products and only the owner can choose, the focus would contradict a `Confirmed` goal, or `owner_mode` is `approve` and the goal needs approval.
- `fail`: nothing in the project says what it is for and the code is too thin to show it; findings say what would settle it.

```json
{"verdict":"ok|ask|fail","summary":"","findings":[],"decisions":[],"questions":[],"artifacts":["FOCUS.md"],"next":[]}
```
