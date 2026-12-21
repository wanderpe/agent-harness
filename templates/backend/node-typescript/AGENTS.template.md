# Project: {{PROJECT_NAME}} (Node.js & TypeScript)

## Stack
- **Runtime**: Node.js 20+ / Bun, TypeScript 5+
- **Framework**: Express / Fastify / NestJS
- **Database**: PostgreSQL / MongoDB via Prisma or Drizzle ORM
- **Testing**: Vitest / Jest, Supertest
- **Validation**: Zod / TypeBox

## Architecture Conventions
- `{{CORE_DOMAIN_DIR}}`: Pure business logic, entities, value objects (framework-agnostic).
- `{{SERVICES_DIR}}`: Use cases, services, DTOs.
- `{{MODELS_DIR}}`: Repositories, database models/schemas, third-party adapters.
- `{{API_DIR}}`: HTTP routes/controllers, middlewares, CLI commands.

## Non-Negotiable Rules
1. **Strict TypeScript**: `noImplicitAny: true`, `strict: true`. No unvetted `any` casts.
2. **Deep Modules & Clean Boundaries**: Enforce dependency direction with `dependency-cruiser` (domain never imports infrastructure).
3. **Validation at the Boundary**: Validate 100% of incoming payloads with Zod schemas before touching application services.
4. **Comprehensive Error Handling**: Use structured domain errors mapped to HTTP status codes at the controller layer.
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
- Dev: `npm run dev`
- Build: `npm run build`
- Typecheck: `npx tsc --noEmit`
- Tests: `npm test`

## Golden Examples & Greenfield Day-0 Rule
- **Imitate Before Inventing (Existing Code Wins):** Check `.agents/examples/README.md` before writing new code. On existing repos, follow the real canonical files referenced there (existing codebase patterns always override starter templates). On fresh greenfield repos, imitate the starter files in `.agents/examples/`.
- **One-Command Verifier:** Run `npx create-agent-harness verify` after edits to execute the deterministic Outside Judge checks configured in `.agents/config.json`.
