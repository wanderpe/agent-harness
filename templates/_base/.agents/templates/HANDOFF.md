# Task Handoff — {{TASK_ID}}

- **Task Path:** `.agent-work/{{TASK_ID}}/HANDOFF.md`
- **Branch / Checkpoint:** `<branch> @ <git rev-parse --short HEAD>`
- **Issue / Ticket:** `<URL or ID>`
- **Evidence Record:** `.agent-work/{{TASK_ID}}/QA_EVIDENCE.json` (file `status`: `PASS | FAIL | IN_PROGRESS | absent`)
- **Release Check:** `npx create-agent-harness release-check --task {{TASK_ID}}` (exact `code`, e.g. `READY | MISSING_EVIDENCE | STALE_CHECKOUT | STALE_HEAD | VERIFICATION_FAILED | MISSING_VERIFY_CONFIG`)
- **Memory / ADR Links:** `<.agents/memory/... or ADR path, if applicable>`

## Intended Behavior

<!-- One or two sentences describing what must be true when done -->

## Touched Paths

- `<path>` — `<summary of change>`

## Remaining Callers & Work

- `<caller or file>` — `<what still needs updating or checking>`

## Material Decisions & Rejected Approaches

- `<decision>` — `<why chosen, and what was rejected>`

## Last Verification

- **Command:** `<command>`
- **Candidate / Status:** `<short SHA or dirty worktree> — release-check <code> (and QA_EVIDENCE.json status if present; record exact values, do not paraphrase)`

## Open Risks

- `<risk or unverified boundary, or "None">`

## Next Concrete Action

1. `<single concrete starting step for the successor>`

---
Keep transient task state here, verified repo facts in `.agents/memory/`, and durable architectural decisions in an ADR only when warranted. Never include secrets, credentials, PII, or raw private traces. Re-run `npx create-agent-harness verify --record-qa --task {{TASK_ID}}` and `npx create-agent-harness release-check --task {{TASK_ID}}` after any code edit.
