# Project: {{PROJECT_NAME}}

## Stack
- **Primary Language & Runtime**: {{PRIMARY_STACK}}
- **Framework**: {{FRAMEWORK}}
- **Database / Cache**: {{DATABASE_CACHE}}
- **Authentication**: {{AUTH_SYSTEM}}
- **Testing**: {{TESTING_FRAMEWORK}}

## Architecture & Boundaries
- **Core Domain**: `{{CORE_DOMAIN_DIR}}`
- **Application Services**: `{{SERVICES_DIR}}`
- **Controllers / API Endpoints**: `{{API_DIR}}`
- **Data Models & Schema**: `{{MODELS_DIR}}`

## Non-Negotiable Engineering Conventions
1. **Deterministic Quality**: Every modification must pass automated linting, type-checking, and tests.
2. **Context Budgeting**: Load only the memory chunks and schemas needed for your specific task.
3. **Traceability**: All non-trivial changes require an architecture review and verification plan.
4. **No Premature Release**: Strictly observe agent stage boundaries and human confirmation gates.
5. **Token Optimization (Caveman Protocol)**: All agents operate under the `caveman` skill to maximize engineering signal and minimize token waste (terse output, zero filler, immediate code/diff delivery).

## Tiered Memory System
- **Tier 1 (System Invariants)**: `.agents/memory/conventions.md` (Primary keys, tenancy, error-handling, naming conventions)
- **Tier 2 (Domain Chunks)**: `.agents/memory/domain-chunk.template.md` (Domain rules & schemas)
- **Tier 3 (Catalogs)**: `.agents/memory/services.md` and `models-schema.md` (Service maps and active schema tables)
- **Memory Router**: `.agents/memory/INDEX.md` or `.agents/MEMORY.md` (Master index table)

## Multi-Agent Workflow & Complexity Fast-Path
- **Impact-Based Routing:** Follow [.agents/workflows/task-routing.md](.agents/workflows/task-routing.md) — classify by affected callers, behavior, reversibility, and handoff need (never file count alone).
- **`SMALL` Fast-Path:** Localized fix with a stable contract, understood callers, and no expected handoff -> reuse the closest existing implementation, skip `.agent-work/` state ceremonies (no `HANDOFF.md`), add targeted coverage, and run `npx create-agent-harness verify` (plus `verify --record-qa --task <id>` and `release-check --task <id>` for release-gated tasks).
- **Risk-Triggered `LARGE` (Multi-Path):** Auth/permissions, payments, DB migrations, tenancy, public API contracts, or cross-domain changes force `LARGE` (2 architecture options + trade-offs before Gate 1).
- **`MEDIUM` / `LARGE` Pipeline:** Adhere to [.agents/workflows/multiple-agent-workflow.md](.agents/workflows/multiple-agent-workflow.md):
1. **Agent 0 (Task Context Builder)**: Gathers scope, files, and contracts -> writes `TASK_CONTEXT.md` -> [User Gate 0]
2. **Agent 1 (Architect)**: Evaluates trade-offs, schemas, edge cases -> writes `ARCHITECTURE_PLAN.md` -> [User Gate 1]
3. **Agent 2 (Implementation Engineer)**: Executes code changes following plans -> conducts self-review
4. **Agent 3 (Code Reviewer)**: Audits against conventions & security -> writes `CODE_REVIEW.md` (PASS/FAIL)
5. **Agent 4 (QA Validator)**: Executes unit/integration/E2E test suite -> writes `QA_REPORT.md`
6. **User Final Approval Gate**: Verification before release
7. **Agent 5 (Release Manager)**: Updates changelog, memory tiers, and creates pull request.

## Workflow Routing
| Task Type | Workflow | Command |
| :--- | :--- | :--- |
| Select route by impact, callers & handoff | [task-routing.md](.agents/workflows/task-routing.md) | `/task-routing` |
| Scoped work with expected handoff (opt-in — `.agent-work/<task>/HANDOFF.md`) | [medium-light.md](.agents/workflows/medium-light.md) | `/medium-light` |
| Medium / Large feature or refactor | [multiple-agent-workflow.md](.agents/workflows/multiple-agent-workflow.md) | `/multiple-agent-workflow` |
| Production bug / crash / security fix | [hotfix-workflow.md](.agents/workflows/hotfix-workflow.md) | `/hotfix-workflow` |

## Commands
- **Run Tests**: `{{TEST_COMMAND}}`
- **Run Linter / Typecheck**: `{{LINT_COMMAND}}`
- **Build**: `{{BUILD_COMMAND}}`

## Golden Examples & Greenfield Day-0 Rule
- **Imitate Before Inventing (Existing Code Wins):** Check `.agents/examples/README.md` before writing new code. On existing repos, follow the real canonical files referenced there (existing codebase patterns always override starter templates). On fresh greenfield repos, imitate the starter files in `.agents/examples/`.
- **One-Command Verifier:** Run `npx create-agent-harness verify` after edits to execute the deterministic Outside Judge checks configured in `.agents/config.json`.
