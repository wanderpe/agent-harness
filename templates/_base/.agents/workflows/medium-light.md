---
description: Opt-in LIGHT MEDIUM single-handoff workflow for scoped tasks with multiple callers, known interruptions, or a named successor.
disable-model-invocation: true
---
<!-- TEMPLATE_VERSION: 1.0.0 -->

# Opt-In `LIGHT MEDIUM` Single-Handoff Workflow

A lightweight handoff workflow for scoped work where reconstructing decisions or missed callers across a session or developer transfer would be costly. See [task-routing.md](./task-routing.md) for route selection.

## 1. When to Use (Opt-In) & Boundaries

- **Opt in:** Explicitly request LIGHT MEDIUM for the task, invoke `/medium-light`, or explicitly enable it in project-owned `AGENTS.md`. Use it for scoped work with multiple callers to hand off, a known interruption, or a named successor.
- **No handoff on `SMALL`:** A clear localized fix with no expected handoff stays on `SMALL` and creates **no** handoff artifact.
- **Escalate to `LARGE`:** Changes to auth/permissions policy, payments, DB migrations, tenancy, public API contracts, or ambiguous cross-domain blast radius escalate to [multiple-agent-workflow.md](./multiple-agent-workflow.md) (`LARGE` multi-path planning). Keep the existing patch intact and record the escalation reason once.

## 2. Single Human-Readable Record vs. Release Evidence

- Routine `LIGHT MEDIUM` work creates **only one human-readable task record**: `.agent-work/<TASK_ID>/HANDOFF.md` (seeded from [HANDOFF.md](../templates/HANDOFF.md)).
- Machine-checkable release readiness lives in `.agent-work/<TASK_ID>/QA_EVIDENCE.json`, written only by `npx create-agent-harness verify --record-qa --task <TASK_ID>` and checked read-only by `npx create-agent-harness release-check --task <TASK_ID>`.
- **Prerequisite (`config.verify`):** `verify --record-qa` requires at least one meaningful command in `.agents/config.json` `"verify"`. `base-only` installs default to `[]` and fail with `MISSING_VERIFY_CONFIG`. Configure a real check before recording QA, or report the `MISSING_VERIFY_CONFIG` gap explicitly in `HANDOFF.md` — never claim readiness without a configured check.
- Editing `HANDOFF.md` never invalidates fresh `QA_EVIDENCE.json` and never promotes missing, failed, or stale QA.

## 3. Authoring & Transfer (At an Actual Transfer Point)

1. Draft or refresh `.agent-work/<TASK_ID>/HANDOFF.md` once at the transfer point. Provide the task path, branch, and checkpoint reference (`git rev-parse --short HEAD`).
2. Prioritize information the successor would otherwise have to rediscover:
   - Issue link and intended behavior
   - Touched paths and remaining callers
   - Material decisions and rejected approaches
   - Last verification and `.agent-work/<TASK_ID>/QA_EVIDENCE.json` status
   - Open risks and one concrete next action
3. **Memory & ADR discipline:** Link to [INDEX.md](../memory/INDEX.md), [conventions.md](../memory/conventions.md), or an existing ADR instead of duplicating stable repo facts. Create an ADR only for durable architectural decisions that warrant one; maintain verified repo facts in `.agents/memory/`; keep transient symptoms and open work in `HANDOFF.md`.
4. **Cross-developer / cross-workstation sharing:** Check that your repository excludes `.agent-work/` in `.gitignore` and add the rule if it is missing. If Git already tracks task files, run `git rm -r --cached .agent-work/`. This stages their removal from Git and leaves local copies on disk. Review `git status` and commit the staged removals with the ignore rule. Share the work-in-progress branch and sanitized note through the team’s approved PR draft, issue comment, or shared handoff location. Never include secrets, credentials, PII, or raw private traces in shared records.

## 4. Resume & Completion (Successor Steps)

1. Read the original issue/prompt, `.agent-work/<TASK_ID>/HANDOFF.md`, and linked repo memory. If the note is absent on a fresh workstation, retrieve the sanitized handoff note from the agreed PR draft, issue comment, or shared handoff location and restore it to `.agent-work/<TASK_ID>/HANDOFF.md` (or read it directly from that shared location) before running local resume steps.
2. Inspect the actual branch, `git status`, and `git diff` to verify claimed edits and remaining callers against the code.
3. Run `npx create-agent-harness release-check --task <TASK_ID>` to distinguish current candidate QA from earlier or stale evidence.
4. Complete remaining callers/work and add targeted regression coverage (any code edit invalidates prior QA).
5. Run `npx create-agent-harness verify --record-qa --task <TASK_ID>` and `npx create-agent-harness release-check --task <TASK_ID>`. If `verify --record-qa` fails with `MISSING_VERIFY_CONFIG`, configure at least one meaningful command in `.agents/config.json` `"verify"` first (or report the gap in `HANDOFF.md` instead of claiming readiness).
6. Refresh `HANDOFF.md` with final verification status and unresolved risks. **The verifier (`release-check`) is the source of the release result.**
