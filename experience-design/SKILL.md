---
name: experience-design
description: Design a user journey's flow, screens, every state, real copy and visual direction as a reviewed mockup before it is specified. Use when a change adds or alters UI or a user-facing flow, or JOURNEYS.md marks a journey Confusing or Missing.
---

# Experience Design

Turn a **journey** into a concrete experience: the **flow** from start to saved result, every screen it passes through, every state each screen can be in, the words on it, and the look. The deliverable is a **design brief** with a mockup and its screenshots, recorded where the spec writer and the implementers read it.

Read [OPERATING.md](../product-audit/OPERATING.md) first: it owns decisions, evidence, durable files, severity and the verdict. There is no human to approve the mockup: the finished bar, `DESIGN.md` and the self-critique loop in step 6 stand in for that review. Production code stays untouched.

## Process

### 1. Scope

Read `FOCUS.md` when the project has one: the user and the job it names are what every screen in this design must serve, and a design that would have to leave the focus is raised, never drawn ([product-focus](../product-focus/SKILL.md#how-the-other-skills-use-it)). Then read `JOURNEYS.md` (its scorecard and decisions), `DESIGN.md`, `GLOSSARY.md`, the objective and the latest audit report when one exists. Take the journey the objective names; otherwise the first `Must` journey whose status is not `Works`, `Designed` or `Proven`.

When the objective names an **opportunity** (`O1`, `O2`, … in `JOURNEYS.md`, see [OPPORTUNITIES.md](../product-audit/OPPORTUNITIES.md)), design the journey it implies: it has no entry yet, so write one into `JOURNEYS.md` with the cut line the audit gave the opportunity, and move the opportunity to `Designing`. Keep the opportunity's **Not included** as your scope boundary; widening it is a product decision.

One journey per run. Two journeys sharing most of their screens can go together; anything wider, design the highest-leverage journey, say which and why, and list the rest under `next`.

Restate the brief in one sentence: who, starting from what, does what, and ends up with what.

### 2. Recon

Map what the design must stand on, by looking:

- **The current experience**: run the product and screenshot the screens this journey touches, at both widths.
- **Stack**: framework, styling system, component library.
- **Tokens**: colours, type, spacing, radii, motion values, and the file that defines them. The code is their source of truth.
- **Neighbours**: navigation, the screens before and after, the patterns already used for lists, forms, empty states and errors.
- **Personality**: daily-use tool, occasional admin console, consumer app. It bounds density and tone.

With no existing UI, use the stack's mainstream component library (shadcn/ui for React), neutral greys, one accent colour and the system font stack, and record that as a product decision.

Done when you can name the tokens file, the component library and the patterns the journey must match.

### 3. Flow

Draw the journey as a Mermaid flowchart: entry point, each screen as a node, each user action as an edge, ending at the saved result and the return visit. Add the branches ordinary use reaches: cancel, invalid input, error, empty data, not allowed.

Done when every branch ends on a screen with a next action or rejoins the main path.

### 4. Screens and states

For each screen in the flow write:

- **Job**: the one thing the user does here, and its primary action.
- **Hierarchy**: what the eye lands on first, second, third.
- **Content**: final copy in the user's words: headings, labels, button text, helper text, every message. `GLOSSARY.md` terms; buttons are verbs naming the result.
- **States**: every state from [the states table](../product-audit/FINISHED.md#2-states-does-every-screen-handle-every-situation) that can occur here, each with its copy and next action.

Apply the rest of [the finished bar](../product-audit/FINISHED.md) as design constraints now, not as a later review.

Done when every screen has a job, a primary action, final copy and a design for every state that can reach it.

### 5. Mockup

When a person is present and the UX Pilot MCP server is connected, [UXPILOT.md](UXPILOT.md) offers a canvas that replaces this step; the HTML mockup is the default and the only path inside an autonomous run.

Otherwise build one self-contained HTML file at `<evidence_dir>/mockup/index.html` (inline CSS and JS, the project's token values, no network). It shows one screen at a time at full size in its real surroundings, with controls to step through the flow and to switch each screen between its states, realistic data throughout (plausible names, real lengths, believable numbers), and the flow diagram on an overview page.

Screenshot every screen in every state at both widths into `<evidence_dir>/mockup/shots/`.

Done when every screen and state is reachable in the mockup, renders without console errors, and has its screenshots.

### 6. Critique and converge

Review your own screenshots as a strict design reviewer would, against the finished bar and `DESIGN.md`: hierarchy, spacing, alignment, type scale, contrast, overflow at 375 px, state coverage, copy. Every failure is a finding; fix it in the mockup and re-shoot. Where the project's Playwright kit is installed, run `expectAccessible` and `expectNoHorizontalOverflow` against the mockup so the mechanical part is not judged by eye. Repeat until a full pass finds nothing above `minor`, with at most three passes: whatever is still above `minor` after the third becomes a finding for the spec and the implementers.

When one piece has two or more reasonable designs that trade one cost for another and neither `DESIGN.md` nor the finished bar decides, build each as a variant that differs on a named axis (layout, density, interaction model, emphasis), compare their screenshots side by side, and choose by who uses the product and how often. Record the choice as a product decision, with the losing variants' screenshots as its evidence.

Done when a full critique pass finds nothing above `minor` (or the third pass has run), and every product decision is recorded.

### 7. Record

- **Design brief** next to the spec, where `docs/agents/issue-tracker.md` puts feature material (for a local tracker, `.scratch/<feature-slug>/design.md`): the one-sentence brief, the flow diagram, each screen's job, hierarchy, copy and states, the product decisions, and one desktop and one phone screenshot per screen copied beside it. Say which path produced the screens, and add the canvas link when one exists. The spec writer turns this into user stories and interaction decisions; the implementers build from it.
- **`DESIGN.md`** at the repo root: the product's personality in one line, a pointer to the tokens file and component library (never a copy of their values), and the reusable patterns this run settled: how empty states, errors, confirmations, forms and lists look and speak. Patterns only, never per-journey details.
- **`JOURNEYS.md`**: rewrite this journey's steps as designed, set its status to `Designed`, and list the states each step must handle.
- **`EXPERIMENTS.md`** when the journey comes from an opportunity: one entry, written before the build, with the hypothesis, the metric and its source, and the window's kill date (format in [OPPORTUNITIES.md](../product-audit/OPPORTUNITIES.md#the-experiment-how-an-opportunity-earns-its-place)). If nobody can read the metric, say so in the brief: that is a `learnability` finding for the audit.

Fill `next` with `to-spec` for this journey, then `journey-proof` once it is built.

## Verdict

- `ok`: the design brief, `DESIGN.md` and `JOURNEYS.md` are written or proposed, with no `blocker` or `major` finding open.
- `ask`: an owner-only point blocks the design, or `owner_mode` is `approve` and a product decision needs approval.
- `fail`: the journey cannot be designed (contradictory requirements, missing product); findings say why.

```json
{"verdict":"ok|ask|fail","summary":"","findings":[],"decisions":[],"questions":[],"artifacts":[".scratch/<feature-slug>/design.md","DESIGN.md","JOURNEYS.md","EXPERIMENTS.md"],"next":[]}
```
