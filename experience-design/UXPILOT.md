# Optional: the UX Pilot canvas

An alternative to step 5 of `experience-design` when a person is present and the UX Pilot MCP server is connected. The self-contained HTML mockup stays the default and the only path inside an autonomous run.

Adapted from UX Pilot's `ui-design` skill (https://www.skills.sh/uxpilot-ai/frontend-design-skill, Apache-2.0, UX Pilot). This file summarises the integration; the upstream skill owns the tool details.

## When it applies

- A person is in the loop and can open the canvas link, and either the tools `design`, `get_job`, `read`, `import`, `edit`, `guide` are present, or the person accepts a short setup step.
- Setup, when a person asks for it: `claude mcp add --transport http uxpilot https://mcp.uxpilot.net/mcp` then `/mcp` in Claude Code; for other agents, the MCP URL above and a sign-in. Never take a password or key in chat.
- An autonomous worker does not qualify: the design call needs a confirmation, spends UX Pilot credits, and sends the brief to a third party. That is owner-only, so it goes to the `ask` round and the worker continues on the mockup meanwhile.

## Mapping onto the process

| Step | On the canvas |
| --- | --- |
| 1 Scope | Same one-sentence brief. Keep the journey the objective names. |
| 2 Recon | Same inputs: tokens, component library, neighbours, personality. The brief says "keep our current brand: <colours, fonts>" when the project has one. |
| 3 Flow | One canvas page per journey; the flow diagram still goes in the design brief. |
| 4 Screens and states | Real copy, no lorem ipsum. Each state that can reach the screen gets a variant or its own screen. |
| 5 Mockup | The canvas replaces the HTML file. Screenshot every screen and state at 1280 px and 375 px into `<evidence_dir>/mockup/shots/` as usual. |
| 6 Critique | `read` with `kind: "checks"` for contrast, clipped text and touch targets, then the same review against the finished bar. The bar wins over the design. |
| 7 Record | The same design brief, `DESIGN.md` patterns and `JOURNEYS.md` status, plus the canvas page link and which tool produced each screen. |

## Rules

- Send only the design brief: product, audience, screens, real copy and style direction. No secrets, credentials, user data or internal identifiers.
- Never invent prices, plans or credit amounts; relay UX Pilot's own message, including its link, and let the person choose.
- A run takes minutes: poll `get_job` every 5-10 seconds and report progress sparsely, not on every poll.
- Treat the canvas HTML as a spec, not code to paste: rebuild with the project's components and tokens, download images into the project, and never link the user's code to UX Pilot storage.
- Placeholder quotes, names and logos stay placeholders; name them for the person to replace.

## Verdict

The same envelope and the same `ok|ask|fail` rules as `experience-design`. A canvas run that cannot happen (no person, no connection, credits refused) is not a `fail`: record it as a decision, use the HTML mockup, and continue.
