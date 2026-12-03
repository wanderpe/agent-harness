# Contributing to `create-agent-harness`

Thanks for helping make `create-agent-harness` sharper for everyone!

## Core Engineering Principles
1. **Zero Runtime Dependencies:** `bin/cli.js` uses Node.js built-ins only. Do not add npm dependencies without strong justification.
2. **Smart-Zone Token Discipline:** Every skill in `templates/*/.agents/skills/` adds to the always-loaded system prompt. Keep templates ≤ 2,200 tokens/turn (`npm test` enforces this automatically).
3. **YAGNI & KISS:** Keep diffs focused, minimal, and free of unrelated edits or speculative abstractions.
4. **Cross-Platform Parity:** Changes to `bin/cli.js` must work on both POSIX (Linux/macOS) and Windows (keep `bin/cli.js` strictly LF).

## Development Setup
```bash
git clone https://github.com/wanderpe/agent-harness.git
cd agent-harness
npm run check      # Syntax check bin/cli.js
npm test           # Run full zero-dependency CLI & template test suite
npm run pack:check # Verify npm tarball contents & zero publish warnings
```

## Branch & Commit Conventions
- **Branches:** `feat/<slug>`, `fix/<slug>`, `docs/<slug>`, `chore/<slug>`
- **Commits:** Conventional Commits (`feat(cli): ...`, `fix(templates): ...`, `docs(readme): ...`)

## Pull Request Requirements
- Fill out `.github/PULL_REQUEST_TEMPLATE.md` completely (problem, solution, affected stacks, testing evidence, and Merge Danger).
- All bug fixes and new CLI behaviors must include regression coverage in `tests/cli.test.mjs`.
- All local checks (`npm run check`, `npm test`, `npm run pack:check`) must pass before merge.
- Third-party skills added to the repository must have compatible permissive licenses (MIT/Apache-2.0) and be credited in `THIRD_PARTY_NOTICES.md`.
