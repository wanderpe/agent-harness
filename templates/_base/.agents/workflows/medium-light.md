---
description: Opt-in LIGHT MEDIUM workflow for a scoped change that needs a handoff.
disable-model-invocation: true
---
<!-- TEMPLATE_VERSION: 1.0.0 -->

# LIGHT MEDIUM

Use this workflow when the user requests LIGHT MEDIUM or the repository opts in through `AGENTS.md`, and the scoped change has an expected handoff. Apply the precedence and escalation rules in [task-routing.md](./task-routing.md). If the change needs architecture review, follow the [full workflow](./multiple-agent-workflow.md).

## Implement and hand off

1. Read the task, the nearest existing implementation and its tests. Trace affected callers and identify the behavior the patch must preserve. Add focused regression coverage for the cases affected by the change.
2. At the transfer point, write or refresh `.agent-work/<task-id>/HANDOFF.md` using the same task ID as verification. Include facts the successor would need to rediscover. Share the note and the branch or patch together through the team's usual handoff channel when the successor uses a different checkout. Local ignored files do not travel with a branch.
3. After the final candidate edit, run both commands with the same task ID. Replace `fix/my-task` with the actual ID.

   ```sh
   npx create-agent-harness verify --record-qa --task fix/my-task
   npx create-agent-harness release-check --task fix/my-task
   ```

4. Record the observed result in the note. If the patch is partial or a check is skipped, fails, or reports stale evidence, record the blocker and report readiness as blocked. Required review, live validation, and approval still apply.

## Resume

Open the handoff, then check its branch or patch reference, changed files, and test results against the current checkout. Inspect the remaining callers and preserve the task's constraints. Run verification and the release check after the final edit before reporting readiness.

## Handoff note

```markdown
# Handoff
- Task and branch or patch reference
- Completed behavior and the relevant files or callers
- Remaining behavior and the next concrete action
- Material decisions and why they were made, with links if useful
- Last check result and any blocker
```
