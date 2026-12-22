# Agent Harness

## The Engineering Operating System for AI Coding Agents

[![npm version](https://img.shields.io/npm/v/create-agent-harness.svg)](https://www.npmjs.com/package/create-agent-harness)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Zero CLI Dependencies](https://img.shields.io/badge/CLI%20dependencies-0-brightgreen.svg)](./package.json)

**Agent Harness** (`create-agent-harness`) is a shared engineering workflow and repository infrastructure layer that helps AI coding agents work consistently across projects.

> **Don't build another coding agent. Build the engineering system that makes your existing coding agents better.**

Instead of replacing Claude Code, OpenAI Codex CLI, Antigravity, Cursor, or GitHub Copilot, Agent Harness installs a structured `.agents/` workspace, `AGENTS.md` entrypoint, persistent project memory, task-state tracking, and deterministic verification gates directly inside your repository.

---

## The Problem

When teams use AI coding agents across real repositories, six failure modes repeat:

1. **Agents lose project context** — Every fresh session starts from scratch and guesses conventions, folder boundaries, and error-handling patterns.
2. **Different agents follow inconsistent standards** — Switching between Claude Code, Cursor, Codex, or Copilot fragments instructions across incompatible config files.
3. **Complex tasks lack structured execution** — Jumping straight from a prompt to code edits skips requirements clarification and architecture boundaries.
4. **Agent handoffs lose critical information** — Long single-thread chats degrade reasoning, and passing work between planning, coding, review, and QA drops context.
5. **Generated code needs independent verification** — Models frequently declare success without running tests, typechecks, or checking whether edits drifted outside scope.
6. **Large tasks need more coordination than simple fixes** — Applying a heavy multi-step pipeline to a one-line bug wastes tokens, while skipping design review on a schema migration invites regressions.

---

## The Solution

Agent Harness turns your repository into a shared, version-controlled engineering system that your existing coding agents read and follow:

- **Single source of truth** via `AGENTS.md` and `.agents/`, wired to tool-specific adapters (`CLAUDE.md`, `.cursor/rules/agent-harness.mdc`, `.github/copilot-instructions.md`).
- **Tiered project memory** (`.agents/memory/`) so agents load concise invariants and only the relevant domain or schema slice.
- **File-backed task state & handoff artifacts** (`.agent-work/<TASK_ID>/STATE.json` and markdown contracts) managed by deterministic scripts (`manage-state.ts`, `validate-artifact.ts`).
- **Complexity-gated workflows** (`SMALL`, `MEDIUM`, `LARGE`) in `.agents/workflows/multiple-agent-workflow.md` so trivial fixes stay fast and high-risk changes go through architecture, review, and QA gates.
- **Deterministic CLI guardrails** (`npx create-agent-harness verify`) that enforce protected-path rules, diff size budgets, and configured project test/lint commands before completion.

---

## Key Features

### 1. Cross-Agent Instructions & Shared Configurations
`AGENTS.md` and `.agents/` act as one canonical configuration. During `init`, `bin/cli.js` generates thin adapters and links `.agents/skills/` so multiple coding agents share the same rules, memory, and workflows without duplicating prompts.

### 2. Persistent Project Memory
Instead of dumping an entire codebase into every prompt, `.agents/memory/` organizes knowledge into progressive tiers:
- **Router:** `.agents/memory/INDEX.md` and `.agents/memory.md`
- **Tier 1 (Invariants):** `.agents/memory/conventions.md`
- **Tier 2 (Domain Chunks):** `.agents/memory/domains/domain-chunk.md`
- **Tier 2.5 (Lessons):** `.agents/memory/lessons/README.md`
- **Tier 3 (Catalogs):** `.agents/memory/catalogs/models-schema.md`, `services.md`
- **Archive:** `.agents/MEMORY_ARCHIVE.md`

### 3. Task State & Structured Handoffs
Non-trivial tasks use `.agent-work/<TASK_ID>/STATE.json` alongside structured handoff artifacts (`TASK_CONTEXT.md`, `ARCHITECTURE_PLAN.md`, `IMPLEMENTATION_PLAN.md`, `CODE_REVIEW.md`, `QA_REPORT.md`, `RELEASE_REPORT.md`).
- In `_base` and `node-typescript` templates, `manage-state.ts` (executed via Bun) manages allowed node transitions, review/QA cycle counters (circuit breaker after 3 review cycles), handoff receipts, an append-only `trace.jsonl`, and Git commit SHA + working-tree hash pinning for review and QA verdicts.
- `validate-artifact.ts` checks required markdown headings against `.agents/scripts/lib/contracts.ts`.
- For stacks or environments without Bun/PHP state scripts, non-human stage checks can write `.agent-work/<TASK_ID>/check.md` (first line `pass` or `fail: <reason>`) as a plain-file status fallback.

### 4. Complexity & Risk-Triggered Workflows
`AGENTS.md` and `.agents/workflows/multiple-agent-workflow.md` define three tiers:
- **`SMALL`** (1–2 files, clear bug/tweak, no schema/auth/payment/API change): **Zero-ceremony fast-path** — skips `manage-state` and `.agent-work/` artifacts, reads only target files + sibling tests, fixes, and runs `verify`.
- **`MEDIUM`** (single-domain feature/refactor): Runs Context Builder, single-path Architect, Implementer, Review, and QA.
- **`LARGE`** (risk-triggered: auth, payments, DB migrations, tenancy, or cross-domain): Full multi-stage pipeline with **Multi-Path Planning** (2 candidate options + trade-offs in `ARCHITECTURE_PLAN.md` before `Gate 1`), `Gate 0`, and Final Verdict.

### 5. Multi-Agent Coordination
Agent Harness defines six core role contracts under `.agents/agents/<role>/agent.md` (each starting with an explicit `## Stage Contract`: `Inputs`, `Do NOT load`, and `Check`):
- `task-context-builder`
- `architect`
- `implementation-engineer`
- `code-reviewer`
- `qa-validator`
- `release-manager`

Stack templates add specialized QA roles (`live-web-tester` for `nextjs`; `live-api-tester` for `laravel`, `node-typescript`, `python-fastapi`).

> **How coordination actually works:** Agent Harness does **not** spawn independent OS processes or run its own LLM runtime. It orchestrates multi-role execution through structured role prompts, handoff files, and state scripts executed by your host coding agent environment (or sequentially in a single-agent session when sub-agents are unavailable).

### 6. QA & Independent Verification
- `npx create-agent-harness verify` runs configured project checks from `.agents/config.json` (on `--mode existing` Node/Next.js repos, `init` auto-detects `package.json` `scripts` such as `typecheck`, `lint`, and `test` instead of blindly assuming `npx tsc --noEmit`).
- `manage-state.ts` pins `review_verification` and `qa_verification` to the current Git `HEAD` and working-tree hash so post-QA edits are flagged as `STALE`.
- Optional live QA workflows (`live-test-and-hotfix.md`, `api-test-and-hotfix.md`) integrate with Playwright or Newman/Postman when those external tools and MCP servers are configured in your IDE.

### 7. Engineering Guardrails & Tool Registry
Before running `config.verify` commands in a Git repository, `npx create-agent-harness verify` enforces deterministic checks configured in `.agents/config.json`:
- `protectedPaths` (default: `[".env", "*.pem", "*.key"]`) — fails immediately if modified.
- `maxFilesChanged` (default: `25`) — blocks runaway diffs unless `--allow-large-diff` is passed.
- `maxDiffLines` (default: `1000`) — enforces surgical change budgets (excluding `.agent-work/`).
- `registry` (`skills`, `mcpServers`) — tracks installed skills and approved MCP servers in `.agents/config.json`; `doctor` audits `.mcp.json` / `.cursor/mcp.json` / `.vscode/mcp.json` for plaintext API keys/tokens.

---

## Architecture

Agent Harness sits between your coding agent and your repository's memory, workflow state, and verification commands:

```mermaid
flowchart LR
    Dev["Developer"] --> Agent["Coding Agent Environment<br/>(Claude Code / Codex / Antigravity / Cursor / Copilot)"]
    Agent --> Harness["Agent Harness Layer<br/>(AGENTS.md + .agents/ + IDE Adapters)"]

    subgraph HarnessCore["Repository-Resident Infrastructure (.agents/)"]
        Mem["Persistent Memory<br/>memory/ + examples/ + rules/"]
        Plan["Workflows & Roles<br/>agents/ + workflows/ + skills/"]
        State["Task State & Contracts<br/>STATE.json + manage-state.ts + validate-artifact.ts"]
        Guard["CLI Guardrails & Runner<br/>npx create-agent-harness verify / doctor"]
    end

    Harness --> Mem
    Harness --> Plan
    Harness --> State
    Harness --> Guard

    Guard --> Checks["Project Checks & Optional Live QA<br/>(tests, lint, typecheck; optional Playwright/Newman MCP)"]
    Checks --> Result["Verified Diff & Updated Memory"]
    State --> Result
```

### Scaffolded Repository Layout

Running `npx create-agent-harness` creates:

```text
your-project/
├── AGENTS.md                           # Canonical root instructions
├── CLAUDE.md                           # Claude Code adapter (optional via --adapters)
├── .claude/skills -> .agents/skills    # Symlink / Windows junction (optional)
├── .cursor/
│   ├── rules/agent-harness.mdc         # Cursor adapter (optional)
│   └── skills -> .agents/skills        # Symlink / Windows junction (optional)
├── .github/copilot-instructions.md     # VS Code / GitHub Copilot adapter (optional)
└── .agents/
    ├── config.json                     # Stack, verify commands, and guardrail limits
    ├── context-policy.md               # Context-window loading policy
    ├── master-agent.md                 # Coordinator instructions
    ├── memory.md                       # Memory entry file
    ├── MEMORY_ARCHIVE.md               # Historical release archive
    ├── agents/                         # Role definitions (<role>/agent.md)
    ├── examples/                       # Existing-repo pointers or greenfield starters
    ├── memory/                         # INDEX.md, conventions.md, domains/, lessons/, catalogs/
    ├── rules/                          # codebase-standards.md, test-rules.md, qa-engineer.md
    ├── scripts/                        # Deterministic state & artifact validation scripts
    ├── skills/                         # Built-in curated skills (budgeted <= 2,200 tok/turn)
    ├── templates/                      # Markdown templates for .agent-work/ artifacts
    └── workflows/                      # multiple-agent-workflow.md, hotfix-workflow.md, live/api-test-and-hotfix.md
```

Add `.agent-work/` to the project’s `.gitignore` if it is missing. If Git already tracks task files, run `git rm -r --cached .agent-work/`. This stages their removal from Git and leaves local copies on disk. Review `git status` and commit the staged removals with the ignore rule.

---

## Installation & Quickstart

**Prerequisites:** Node.js `>= 16.0.0`. (Optional: [Bun](https://bun.sh/) if you execute the TypeScript `manage-state.ts` / `validate-artifact.ts` state scripts directly.)

### Step 1: Scaffold the Harness
Run inside your repository root:

```bash
npx create-agent-harness
```

Or specify stack(s) (including comma-separated monorepo stacks), standards mode, and IDE adapters non-interactively:

```bash
npx create-agent-harness --stack nextjs --mode existing --adapters all

# Monorepo / multi-stack (also auto-detected under apps/*, frontend/, backend/)
npx create-agent-harness --stack nextjs,python-fastapi --mode existing
```

### Step 2: Complete Setup with Master Agent (Required)
Open your AI coding agent (or pass `--launch` / `--launch codex` to `init`) and run:

```text
# On an existing codebase (--mode existing):
Read .agents/master-agent.md, scan this codebase, and ask me the onboarding questions.

# On a fresh greenfield repo (--mode greenfield):
Read .agents/master-agent.md and ask me the greenfield onboarding questions.
```

Answer the onboarding questions so the Master Agent confirms your `verify` commands, sets `"onboarded": true` in `.agents/config.json`, and (on existing repos) replaces generic stack defaults with your real canonical file pointers and domain chunks.

### Supported Stacks (`--stack`)
- `nextjs` — Next.js (App Router, React, Tailwind, shadcn/ui)
- `laravel` — Laravel / PHP
- `node-typescript` — Node.js & TypeScript
- `python-fastapi` — Python FastAPI
- `base-only` — Language-agnostic core roles, memory, and workflows

### Standards Mode (`--mode`)
- `existing` — References your repository's existing files in `.agents/examples/README.md` instead of installing starter code examples.
- `greenfield` — Installs starter golden example files for the chosen stack.

### Core CLI Commands

```bash
# Audit .agents/ health, Smart-Zone skill token budget, IDE links, relative markdown links, MCP secrets & live QA tools
npx create-agent-harness doctor

# Run Layer 5 diff/path trip wires and execute config.verify commands
npx create-agent-harness verify
npx create-agent-harness verify --allow-large-diff

# Record candidate-bound QA evidence (schema v1, works across all stacks with Node + Git — no Bun/PHP required)
npx create-agent-harness verify --record-qa --task fix/my-bug
npx create-agent-harness verify --record-qa --task fix/my-bug --timeout 120000 --json

# Read-only release gate (exits 0 only if fresh PASS evidence matches HEAD, worktree, index, and config.verify)
npx create-agent-harness release-check --task fix/my-bug
npx create-agent-harness release-check --task fix/my-bug --json

# Print an anonymized Markdown field report (0 telemetry) to share test results
npx create-agent-harness report

# Upgrade managed agents, skills, scripts, and workflows WITHOUT overwriting memory/, rules/, or examples/
npx create-agent-harness update
npx create-agent-harness update --dry-run

# Browse or install optional skills from the bundled skills/ catalog
npx create-agent-harness list-skills
npx create-agent-harness add-skill retro
```

Optional `package.json` script aliases for JS/TS projects:

```json
{
  "scripts": {
    "verify:qa": "npx create-agent-harness verify --record-qa --task",
    "release:check": "npx create-agent-harness release-check --task"
  }
}
```

> Local `QA_EVIDENCE.json` guards against accidental staleness during development. For deployment enforcement, run `verify --record-qa` / `release-check` inside a trusted CI job against the candidate revision.

### Additive Task Routing (Opt-In for Existing Installs)

- **Fresh installs** automatically wire `AGENTS.md` to `.agents/workflows/task-routing.md` (impact-based route selection by affected callers, behavior, reversibility, and handoff need rather than file count alone).
- **Existing installs:** Run `npx create-agent-harness update` to install `.agents/workflows/task-routing.md` without modifying `AGENTS.md` or in-flight `.agent-work/` tasks, then review and paste the opt-in `## Task Routing` snippet from `.agents/workflows/task-routing.md` into your `AGENTS.md`.
- **Opt-in `LIGHT MEDIUM` handoff:** Request LIGHT MEDIUM for one task, invoke `/medium-light`, or explicitly enable it for scoped handoffs in `AGENTS.md`. The workflow uses `.agents/templates/HANDOFF.md` (single `.agent-work/<task-id>/HANDOFF.md`, verified via `verify --record-qa` + `release-check`). No-handoff `SMALL` tasks create no handoff artifact.
- **Rollback:** Revert that opt-in block from `AGENTS.md` and invoke existing workflows directly. In-flight `.agent-work/` notes and evidence remain untouched.

### Example `.agents/config.json`

```json
{
  "version": "1.6.3",
  "stack": "node-typescript",
  "standardsMode": "existing",
  "adapters": ["antigravity", "codex", "claude", "cursor", "copilot"],
  "verify": ["npx tsc --noEmit", "npm test"],
  "guardrails": {
    "protectedPaths": [".env", "*.pem", "*.key"],
    "maxFilesChanged": 25,
    "maxDiffLines": 1000
  }
}
```

---

## Supported Environments

Verified adapter wiring in `bin/cli.js`:

| Environment | Integration Mechanism | Notes & Limitations |
| :--- | :--- | :--- |
| **Antigravity** | Native `AGENTS.md` + `.agents/skills/` | Native discovery; supports sub-agent delegation when available in the IDE. |
| **OpenAI Codex CLI** | Native `AGENTS.md` + `.agents/skills/` | Native discovery; multi-role execution runs sequentially unless host spawns sub-agents. |
| **Claude Code** | `CLAUDE.md` (`@AGENTS.md`) + `.claude/skills` symlink/junction | Minimal 1-line `@AGENTS.md` import plus skills link. Requires symlink/junction support (handled automatically on POSIX and Windows junctions when permitted). |
| **Cursor** | `.cursor/rules/agent-harness.mdc` + `.cursor/skills` | `alwaysApply: true` rule pointing to `AGENTS.md` and `.agents/`. |
| **VS Code / GitHub Copilot** | `.github/copilot-instructions.md` | References `.agents/skills/` and `.agents/` conventions; does not create a separate skills symlink. |

Other tools that read the open `AGENTS.md` convention (such as OpenCode) can use `AGENTS.md` directly, though only the five environments above are explicitly wired and tested in `tests/cli.test.mjs`. Control adapters with `--adapters all|claude,cursor,copilot|none`.

---

## Example Workflow

For a medium-to-large change (for example, fixing a timezone-sensitive scheduling bug across multiple forms):

1. **Initialize task state:** The agent (or developer) initializes `.agent-work/fix/schedule-tz/STATE.json` (`--complexity=MEDIUM`) via `manage-state.ts`.
2. **Scope & Context (`task-context-builder`):** Reads `.agents/memory/INDEX.md` and `conventions.md`, gathers affected files, writes `TASK_CONTEXT.md`, validates headings with `validate-artifact.ts`, and pauses at **Gate 0** for user confirmation.
3. **Architecture (`architect`):** Maps reuse points and edge cases into `ARCHITECTURE_PLAN.md` and pauses at **Gate 1**.
4. **Implementation (`implementation-engineer`):** Drafts `IMPLEMENTATION_PLAN.md`, implements minimal changes matching `.agents/examples/`, and runs targeted tests.
5. **Review & QA (`code-reviewer`, `qa-validator`):** Reviews the `git diff` against conventions (`CODE_REVIEW.md`), runs tests (`QA_REPORT.md`), and pins the passing Git commit SHA + tree hash in `STATE.json`.
6. **Deterministic Verification:** Run `npx create-agent-harness verify` to confirm zero protected-path edits, diff limits within budget, and passing `config.verify` commands.
7. **Release (`release-manager`):** Updates `.agents/memory/` / `MEMORY_ARCHIVE.md` and prepares the commit/PR after final user approval.

---

## Security and Credential Handling

- **Core CLI (`create-agent-harness`):** Runs strictly locally using Node.js built-ins. It makes **no** network requests, collects **no** telemetry, and never reads, stores, or transmits LLM provider API keys.
- **Host Agent Credentials:** Model API calls and authentication are handled entirely by your chosen coding agent environment (Claude Code, Codex CLI, Cursor, Antigravity, Copilot) according to your own local/cloud setup.
- **Optional Third-Party Skills (`skills/`):** Some optional skills in the `skills/` catalog (not installed into `.agents/skills/` by default unless added via `add-skill`) interact with external services when explicitly invoked:
  - `caveman-setup` / `caveman-discover` / `caveman-evidence-review` / `caveman-manage` / `caveman-optimize`: Instructions for wiring an application's LLM callsites through a **Caveman Cloud** gateway (e.g. `https://gateway.caveman.so`) using `CAVE_API_KEY` and either `stored` (server-side encrypted provider keys) or `byok` (sending `x-cave-upstream-key` per request). Only enable these if you intend to route application traffic through that gateway.
  - `caveman-compress`: An optional Python utility that sends the specified markdown file to Anthropic's API (`ANTHROPIC_API_KEY` via the Anthropic SDK, or falls back to the local `claude` CLI). See [`skills/caveman-compress/SECURITY.md`](./skills/caveman-compress/SECURITY.md).
- **Execution & Permission Boundaries:** `npx create-agent-harness verify` checks `git status` and `git diff` *after* edits are made; it is a trip-wire check, not an OS-level sandbox. Your coding agent's own file/shell permissions govern what commands can run during a session.
- **Reporting Vulnerabilities:** See [`SECURITY.md`](./SECURITY.md).

---

## Benchmarks & Evidence

Deterministic CLI/guardrail benchmarks (`npm run bench`) and reproducible Flash-tier A/B evaluations live in [`benchmarks/README.md`](./benchmarks/README.md).

- **Deterministic guardrails (`npm run bench`):** Verified `5/5` seeded trip-wire and upgrade-preservation scenarios locally with 0 LLM tokens, and verified template skill metadata stays under `2,200` estimated tokens/turn (`npm test`).
- **Observed trade-offs in real-codebase trials:** Earlier `v0.6.0` paired Codex trials on production Next.js repositories showed improved scope hygiene (`0` unrelated file edits vs. `17` in raw) and edge-case detection, at the cost of higher latency and input token usage (`~87%` slower and `~4.3x` input tokens in one paired trial). Those measurements motivated `v1.4.0`'s ~50% skill-budget reduction and complexity-gated routing. A clean paired `v1.4.0` Raw vs. Harness timing/token comparison has not yet been completed.

---

## Limitations

- **Model-dependent behavior:** Instructions, memory, and role files guide models, but output quality still depends on the underlying model, context window, and tool support.
- **Environment-dependent orchestration:** Multi-agent parallelism depends on whether your coding agent supports sub-agent delegation. Otherwise, roles run sequentially in one session.
- **Verification is not proof of correctness:** `verify` and `validate-artifact.ts` check structural contracts, diff budgets, protected paths, and whatever test/lint commands you configure in `config.verify`. They cannot prove business-logic correctness if your test suite is incomplete.
- **Script runtime parity across stacks:**
  - `_base` and `node-typescript` ship TypeScript state/validation scripts (`manage-state.ts`, `validate-artifact.ts`) that require **Bun** (`#!/usr/bin/env bun`).
  - `laravel` ships PHP scripts (`manage-state.template.php`, `validate-artifact.template.php`, `sync-catalogs.template.php`) which do not yet include the `trace.jsonl`, handoff-receipt, or Git SHA/tree-hash pinning implemented in `manage-state.ts`.
  - `python-fastapi` inherits the `_base` TypeScript scripts rather than native Python state scripts.
- **Live QA tools are external:** Browser and API QA roles (`live-web-tester`, `live-api-tester`) require you to install Playwright or Newman/Postman CLI and configure the corresponding MCP server in your IDE.

---

## Roadmap

Planned work (not yet implemented):

- **Full state-engine parity** across PHP (`laravel`) and native Python (`python-fastapi`) scripts with `manage-state.ts` (including `trace.jsonl` and commit SHA/tree-hash pinning).
- **Clean paired `v1.4+` timing and token benchmarks** measuring the net latency/token impact of complexity-gated routing vs. raw baselines.
- **Expanded stack templates** and community-contributed `benchmarks/llm-eval/` results.

---

## Troubleshooting & FAQ

- **`doctor` warns that `.claude/skills` or `.cursor/skills` link is missing:** On Windows, directory junctions may fail under restricted policies. Re-run `npx create-agent-harness update` or link `.claude/skills` -> `.agents/skills` manually.
- **`verify` fails with `TRIP WIRE (Write Limit Exceeded)` on a legitimate large refactor:** Pass `npx create-agent-harness verify --allow-large-diff` or raise `guardrails.maxFilesChanged` / `guardrails.maxDiffLines` in `.agents/config.json`.
- **Will `npx create-agent-harness update` overwrite my project memory or rules?** No. `update` refreshes `agents/`, `skills/`, `scripts/`, `templates/`, `workflows/`, `context-policy.md`, and `master-agent.md`, while preserving `AGENTS.md`, `.agents/memory/`, `.agents/rules/`, `.agents/examples/`, `.agent-work/`, and IDE adapters.
- **Does Agent Harness require an API key to install?** No. Installation, `doctor`, `verify`, `update`, and `npm run bench` run locally without any API keys.

---

## Contributing, Credits & License

- **Contributing:** See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for local setup (`npm run check`, `npm test`, `npm run pack:check`), branch naming, and PR requirements.
- **Third-Party Credits & Research:**
  - Bundled and adapted open-source skills (including `mattpocock/skills`, `JuliusBrussee/caveman`, and stack skills) are credited in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
  - Architectural patterns informed by **CSIRO Data61's Agent Design Pattern Catalogue** ([arXiv:2405.10467](https://arxiv.org/abs/2405.10467)) and **Interpretable Context Methodology** ([arXiv:2603.16021](https://arxiv.org/abs/2603.16021)).
- **Community Field Reports:** Tested `create-agent-harness` on a real repo? Run `npx create-agent-harness report` and open a [Field Report issue](https://github.com/wanderpe/agent-harness/issues/new?template=eval_report.md) — verified testers are credited in [`benchmarks/README.md`](./benchmarks/README.md).
- **License:** [MIT](./LICENSE).
