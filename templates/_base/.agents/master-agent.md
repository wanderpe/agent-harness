# Master Agent — Repository Onboarding & Memory Sync

Use this guide when onboarding an existing repository onto **Agent Harness** or refreshing `.agents/memory/` after major structural changes.

## Goals
1. Keep `AGENTS.md` a concise routing map (`<= 60` lines).
2. Populate `.agents/memory/conventions.md` with verified repository invariants (auth, error envelopes, validation boundaries, test commands).
3. Populate `.agents/examples/README.md` with direct pointers to 2–3 real canonical files in the repository so agents imitate existing patterns before inventing new ones.
4. Keep domain knowledge modular under `.agents/memory/domains/` and update `.agents/memory/INDEX.md` with `[TAG:...]` rows.

## Onboarding Checklist
1. **Inspect Stack & Commands:** Confirm test, lint, and typecheck commands in `.agents/config.json` (`verify` array).
2. **Record Invariants:** Document real patterns (never guessed defaults) in `.agents/memory/conventions.md`.
3. **Link Canonical Examples:** Add real file paths to `.agents/examples/README.md`.
4. **Validate Harness Health:** Run:
   ```bash
   npx create-agent-harness doctor
   npx create-agent-harness verify
   ```
