---
description: Shared impact-based task routing contract selecting SMALL, full multi-agent, hotfix, or live validation workflows.
disable-model-invocation: true
---
<!-- TEMPLATE_VERSION: 1.0.0 -->

# Shared Task Routing Contract

`AGENTS.md` stays the single entry point. Inspect the task and the closest existing implementation before choosing a route. Classify by **affected callers, behavior, reversibility, and handoff need** — never by file count or a single keyword alone.

## Routing Decision Table

| Signal | Route & Minimum Action |
| :--- | :--- |
| **Explicit workflow request** | Follow the invoked workflow and its existing gates. If a required prerequisite (Playwright, Newman/Postman, Bun, PHP, etc.) is missing, report the gap and state exactly what could and could not be verified. |
| **Urgent incident or live validation required** | Use [hotfix-workflow.md](./hotfix-workflow.md) for production bugs, crashes, or security fixes; `live-test-and-hotfix.md` (when installed on frontend stacks) for live browser validation; or `api-test-and-hotfix.md` (when installed on backend stacks) for live API validation. Honor environment and approval boundaries. |
| **High-risk or cross-domain change** (auth or permissions policy, payments, DB migrations, tenancy, public API contracts, or ambiguous blast radius) | Use [multiple-agent-workflow.md](./multiple-agent-workflow.md) (`LARGE` multi-path planning: 2 candidate architecture options + trade-offs before Gate 1, code review, QA, and human gates). Treat ambiguous blast radius as a reason to inspect callers and escalate. |
| **Scoped work with expected handoff** (multiple callers, known interruption, or named successor) | Use [medium-light.md](./medium-light.md) when the user explicitly requests it for the task or project-owned `AGENTS.md` explicitly enables it for scoped handoffs. Use one handoff note at `.agent-work/<task-id>/HANDOFF.md` (seeded from [HANDOFF.md](../templates/HANDOFF.md)), add targeted regression coverage, and verify with the shared release gate (`npx create-agent-harness verify --record-qa --task <id>` + `npx create-agent-harness release-check --task <id>`). Otherwise follow the repository’s existing workflow for scoped work. Use [multiple-agent-workflow.md](./multiple-agent-workflow.md) (`MEDIUM`) when architecture review is needed. |
| **Clear localized fix (`SMALL`)** | Stable contract, understood callers, easily reversible, and no expected handoff. Reuse the closest existing implementation (`.agents/examples/README.md` and relevant repo memory), edit the narrowest surface, add targeted coverage, and run `npx create-agent-harness verify` (or `verify --record-qa --task <id>` + `release-check --task <id>` for release-gated tasks). Skip full multi-agent state ceremonies and create **no** handoff artifact. |
| **New risk discovered after edits (Escalation)** | Escalate immediately with the existing patch and findings intact. Record the escalation reason once, carry forward applicable evidence, and re-run verification (`verify --record-qa --task <id>` + `release-check --task <id>`) after further edits. |

## Precedence & Gate Invariants

- **Combine safely:** When multiple workflows apply, retain the stricter risk and review gates and run specialized live validation as an additional step.
- **No gate bypass:** A user-selected route never grants authority to deploy or bypass a required gate. Prose handoffs or Markdown QA claims never replace passing `npx create-agent-harness release-check --task <id>`.
- **Active task stability:** Existing in-flight tasks under `.agent-work/<task>/` stay on the workflow that created their state unless a maintainer explicitly migrates them.

## Existing-Install Opt-In & Rollback

Running `npx create-agent-harness update` installs this file without modifying `AGENTS.md` or `.agent-work/`. To opt into task routing on an existing repository, review and add this snippet to `AGENTS.md`. Include the LIGHT MEDIUM line when you want to enable it for scoped handoffs. The workflow listing in a fresh install is a reference. For a single task, request LIGHT MEDIUM or invoke `/medium-light`.

```markdown
## Task Routing
- Follow [.agents/workflows/task-routing.md](.agents/workflows/task-routing.md) to select the smallest safe route by impact, affected callers, reversibility, and handoff need (never file count alone).
- Enable LIGHT MEDIUM for scoped work with an expected handoff. Follow [.agents/workflows/medium-light.md](.agents/workflows/medium-light.md) (`.agent-work/<task>/HANDOFF.md`).
- High-risk/cross-domain changes escalate to [.agents/workflows/multiple-agent-workflow.md](.agents/workflows/multiple-agent-workflow.md) (`LARGE` multi-path planning: 2 architecture options + trade-offs before Gate 1).
- In-flight tasks under `.agent-work/` stay on the workflow that created their state unless explicitly migrated.
```

**Rollback:** Revert the opt-in block from `AGENTS.md` and invoke existing workflows directly. In-flight `.agent-work/` notes and evidence remain intact.
