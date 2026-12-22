# Project: {{PROJECT_NAME}} (Python FastAPI)

## Stack
- **Framework**: FastAPI, Python 3.11+
- **Data Validation & Schemas**: Pydantic v2
- **Database**: PostgreSQL with SQLAlchemy 2.0 (Async) / Alembic
- **Testing**: pytest, pytest-asyncio, httpx
- **Linter & Formatter**: Ruff, mypy

## Architecture Conventions
- `{{API_DIR}}`: Route handlers and endpoint dependencies.
- `app/schemas/`: Pydantic request and response schemas.
- `{{SERVICES_DIR}}`: Business logic operations.
- `{{MODELS_DIR}}`: SQLAlchemy ORM database models.
- `{{CORE_DOMAIN_DIR}}`: Application settings, security, database session factories.

## Non-Negotiable Rules
1. **Async Discipline**: Do not block the event loop; use async database drivers (e.g. `asyncpg`) and async HTTP clients.
2. **Schema Invariants**: Always declare explicit response schemas with `response_model` or type annotations.
3. **Dependency Injection**: Use `Depends(...)` for auth, database sessions, and configuration.
4. **Testing**: Maintain high test coverage with isolated test database fixtures and `pytest-asyncio`.
5. **Token Optimization (Caveman Protocol)**: All agents operate under the `caveman` skill to maximize engineering signal and minimize token waste (terse output, zero filler, immediate code/diff delivery).

## Complexity & Risk Routing
- **Impact-Based Routing:** Follow [.agents/workflows/task-routing.md](.agents/workflows/task-routing.md) — classify by affected callers, behavior, reversibility, and handoff need (never file count alone).
- **`SMALL` Fast-Path:** Localized fix with stable contract & understood callers -> reuse closest existing implementation, skip `.agent-work/` & `manage-state.ts` (no `HANDOFF.md`), add targeted coverage, run `npx create-agent-harness verify` (plus `verify --record-qa --task <id>` + `release-check --task <id>` for release-gated tasks).
- **Risk-Triggered `LARGE` (Multi-Path):** Auth/permissions, payments, DB migrations, tenancy, public API contracts, or cross-domain changes force `LARGE` (2 architecture options + trade-offs before Gate 1) via [.agents/workflows/multiple-agent-workflow.md](.agents/workflows/multiple-agent-workflow.md).

## Workflow Routing
| Task Type | Workflow | Command |
| :--- | :--- | :--- |
| Select route by impact, callers & handoff | [task-routing.md](.agents/workflows/task-routing.md) | `/task-routing` |
| Scoped work with expected handoff (opt-in — `.agent-work/<task>/HANDOFF.md`) | [medium-light.md](.agents/workflows/medium-light.md) | `/medium-light` |
| Medium / Large feature or refactor | [multiple-agent-workflow.md](.agents/workflows/multiple-agent-workflow.md) | `/multiple-agent-workflow` |
| Live API / Postman audit & fix | [api-test-and-hotfix.md](.agents/workflows/api-test-and-hotfix.md) | `/api-test-and-hotfix` |
| Production bug / crash / security fix | [hotfix-workflow.md](.agents/workflows/hotfix-workflow.md) | `/hotfix-workflow` |

## Quick Commands
- Dev: `uvicorn app.main:app --reload`
- Tests: `pytest`
- Typecheck: `mypy app`
- Lint: `ruff check app`

## Golden Examples & Greenfield Day-0 Rule
- **Imitate Before Inventing (Existing Code Wins):** Check `.agents/examples/README.md` before writing new code. On existing repos, follow the real canonical files referenced there (existing codebase patterns always override starter templates). On fresh greenfield repos, imitate the starter files in `.agents/examples/`.
- **One-Command Verifier:** Run `npx create-agent-harness verify` after edits to execute the deterministic Outside Judge checks configured in `.agents/config.json`.
