# Project: {{PROJECT_NAME}} (Next.js)

## Stack
- **Framework**: Next.js (App Router), React 19 / 18, TypeScript
- **Styling**: TailwindCSS, CSS Modules
- **UI Components**: shadcn/ui, Radix UI primitives, Lucide React
- **Animations**: Framer Motion
- **State Management**: Zustand / Redux Toolkit / React Query
- **Testing**: Playwright (E2E), Vitest / React Testing Library (Unit)

## Architecture Conventions
- `{{API_DIR}}`: Routing, Layouts, Server Components, Route Handlers.
- `components/ui/`: Atomic, reusable UI primitives (shadcn).
- `components/features/`: Feature-scoped composite components.
- `{{SERVICES_DIR}}`: API client services, fetch wrappers, and token management.
- `hooks/`: Custom client-side reusable hooks.

## Non-Negotiable Rules
1. **Server vs Client Boundary**: Default to Server Components. Mark `'use client'` strictly at the leaf interactive layer.
2. **Deterministic UI Testing**: Test key user flows using Playwright and webapp-testing skills.
3. **Responsive & Accessible**: Strict color contrast, keyboard navigation, and semantic HTML (a11y).
4. **Token Management**: Refresh tokens and credentials must be handled through HTTP-only cookies or dedicated services.
5. **Token Optimization (Caveman Protocol)**: All agents operate under the `caveman` skill to maximize engineering signal and minimize token waste (terse output, zero filler, immediate code/diff delivery).

## Multi-Agent Workflow & Complexity Fast-Path
- **`SMALL` Fast-Path (Zero-Ceremony):** If the task touches 1–2 files with no schema, auth, payment, or API contract changes, skip `manage-state.ts`, `STATE.json`, and `.agent-work/` artifacts. Read only the target file(s) and sibling tests, implement the minimal fix, run targeted tests, and run `npx create-agent-harness verify`.
- **Risk-Triggered `LARGE` (Multi-Path):** If the task touches auth, payments, DB migrations, tenancy, or cross-domain boundaries, force `LARGE` and require 2 candidate options + trade-offs before Gate 1.
- **`MEDIUM` / `LARGE` Pipeline:** Refer to `.agents/workflows/multiple-agent-workflow.md` for execution steps.

## Workflow Routing
| Task Type | Workflow | Command |
| :--- | :--- | :--- |
| Medium / Large feature or refactor | [multiple-agent-workflow.md](.agents/workflows/multiple-agent-workflow.md) | `/multiple-agent-workflow` |
| Live browser audit & rapid fix | [live-test-and-hotfix.md](.agents/workflows/live-test-and-hotfix.md) | `/live-test-and-hotfix` |
| Production bug / crash / security fix | [hotfix-workflow.md](.agents/workflows/hotfix-workflow.md) | `/hotfix-workflow` |

## Quick Commands
- Dev Server: `npm run dev`
- Typecheck: `npx tsc --noEmit`
- Linter: `npm run lint`
- E2E Tests: `npx playwright test`

## Golden Examples & Greenfield Day-0 Rule
- **Imitate Before Inventing (Existing Code Wins):** Check `.agents/examples/README.md` before writing new code. On existing repos, follow the real canonical files referenced there (existing codebase patterns always override starter templates). On fresh greenfield repos, imitate the starter files in `.agents/examples/`.
- **One-Command Verifier:** Run `npx create-agent-harness verify` after edits to execute the deterministic Outside Judge checks configured in `.agents/config.json`.
