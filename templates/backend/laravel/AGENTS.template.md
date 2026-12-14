# Project: {{PROJECT_NAME}} (Laravel Full-Stack / Blade & API)

## Stack
- **Framework**: Laravel 12 / 11, PHP 8.3+
- **Frontend / Views**: Blade Templates (`resources/views/`), Tailwind CSS, Vite (`resources/js/`, `resources/css/`)
- **Database / Cache**: PostgreSQL / MySQL, Redis
- **Authentication**: Session / Sanctum / Laravel Passport (OAuth2)
- **Testing & Quality**: PHPUnit / Pest (`php artisan test`), PHPStan / Larastan, Laravel Pint

## Architecture Conventions
- `app/Services/` & `app/Actions/`: Domain business logic and atomic single-responsibility operations.
- `app/Http/Requests/` & `app/Http/Resources/`: Form Request validation and API serialization (never validate inside controllers).
- `resources/views/`: Blade layouts, components (`<x-...>`), and views; routes in `routes/web.php` and `routes/api.php`.
- `app/Policies/`: Authorization gates and tenant/model permissions.

## Non-Negotiable Rules
1. **Tenancy & Auth**: Mandatory tenant scoping and Policy authorization on all queries and mutations.
2. **Blade & Web Security**: Escape output with `{{ }}` (avoid raw `{!! !!}` on untrusted input) and include `@csrf` in all web forms.
3. **Atomic Writes & N+1**: Wrap multi-model writes in `DB::transaction()`; eager-load relations (`with()`).
4. **Strict Types & Standards**: Use `declare(strict_types=1);` and follow `.agents/skills/laravel-best-practices/rules/` (`blade-views.md`, `security.md`, `eloquent.md`) and `tailwindcss-development`.
5. **Token Optimization (Caveman Protocol)**: Terse engineering signal, zero filler, immediate code/diff delivery.

## Complexity & Risk Routing
- **`SMALL` Fast-Path:** 1–2 files, no schema/auth/payment/API changes -> skip `.agent-work/` & `manage-state.php`; fix, test, run `npx create-agent-harness verify`.
- **`MEDIUM` / `LARGE`:** Follow `.agents/workflows/multiple-agent-workflow.md`. Auth, payments, migrations, tenancy, or cross-domain changes force `LARGE` (2 architecture options + trade-offs before Gate 1).

## Workflow Routing
| Task Type | Workflow | Command |
| :--- | :--- | :--- |
| Medium / Large feature or refactor | [multiple-agent-workflow.md](.agents/workflows/multiple-agent-workflow.md) | `/multiple-agent-workflow` |
| Live API / Postman audit & fix | [api-test-and-hotfix.md](.agents/workflows/api-test-and-hotfix.md) | `/api-test-and-hotfix` |
| Production bug / crash / security fix | [hotfix-workflow.md](.agents/workflows/hotfix-workflow.md) | `/hotfix-workflow` |

## Quick Commands
- Tests: `php artisan test` | Lint/Format: `./vendor/bin/pint --test` | Static Analysis: `./vendor/bin/phpstan analyse` | Assets: `npm run build`

## Golden Examples & Greenfield Day-0 Rule
- **Imitate Before Inventing (Existing Code Wins):** Check `.agents/examples/README.md` before writing new code. On existing repos, follow your real Blade views, controllers, and services referenced there. On greenfield repos, imitate `.agents/examples/`.
- **One-Command Verifier:** Run `npx create-agent-harness verify` after edits to execute Outside Judge checks in `.agents/config.json`.
