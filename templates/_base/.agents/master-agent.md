# Master Agent — Step 2 Setup (Required): Onboarding & Memory Sync

This is **Step 2 of 2** after `npx create-agent-harness` (and can also be re-run after major structural changes) to scan the codebase, ask the user onboarding questions, and populate the harness with verified repository knowledge.

## Execution Flow
1. **Read `.agents/config.json` & Scan the Codebase:** Read the already-selected `stack`, `standardsMode`, and `verify` commands from `.agents/config.json` (do **not** re-ask the user what stack they chose). On existing repos, inspect directory layout, entrypoints, services, models/schemas, auth/middleware, and test suites. *(For greenfield repos with little or no code yet, skip scanning non-existent modules and review `.agents/config.json` + starter `.agents/examples/` instead.)*
2. **Ask the User Onboarding Questions:** Present any findings and ask the user to confirm or clarify the items below before writing memory files.
3. **Populate the Harness & Mark Onboarded:** Update `AGENTS.md` (`<= 60` lines), `.agents/config.json` (`verify` commands and `"onboarded": true`), `.agents/memory/conventions.md`, `.agents/memory/catalogs/`, `.agents/memory/domains/`, `.agents/memory/INDEX.md`, and `.agents/examples/README.md` (or replace `TBD` domain entries as the project grows on greenfield repos).
4. **Validate Harness Health:** Run:
   ```bash
   npx create-agent-harness doctor
   npx create-agent-harness verify
   ```

## Onboarding Questions (Ask the User)
1. **Architecture & Directory Boundaries:** Are the mapped directories (domain, services, API/controllers, models) accurate, or are there legacy/special modules to treat carefully?
2. **Core Conventions & Invariants:** What rules are non-negotiable (e.g., auth/tenancy isolation, money/precision handling, transaction boundaries, error response shape, naming)?
3. **Canonical Reference Files:** Which 2–3 existing files best represent how new features, services, models, and tests should be written?
4. **Domain Boundaries:** What are the main business domains in this repo that should each have a modular chunk under `.agents/memory/domains/`?
5. **Verification Commands:** Are the commands in `.agents/config.json` (`verify` array) the exact lint, typecheck, and test gates every change must pass?

## Goals
1. Keep `AGENTS.md` a concise routing map (`<= 60` lines) with zero unverified guesses.
2. Populate `.agents/memory/conventions.md` with verified repository invariants.
3. Populate `.agents/examples/README.md` with direct pointers to real canonical files so agents imitate existing patterns before inventing new ones.
4. Replace starter `TBD` entries in `.agents/memory/domains/` and `catalogs/` with real discovered services/models and update `.agents/memory/INDEX.md` `[TAG:...]` rows.
