# Golden Examples — Existing Codebase References

> **Precedence Rule:** This repository has its **own existing standards**. AI agents MUST imitate the real canonical files referenced below — never invent new patterns or introduce conflicting conventions.
>
> **Action Required (Dev Review):** Please review and fill in the exact file paths below (or run `master-agent.md` to auto-discover them) and adjust any standards in `.agents/memory/conventions.md` to match your team.

## Canonical References (This Codebase)

| Layer / Concern | Canonical File Path in This Repo | Key Convention to Imitate |
| :--- | :--- | :--- |
| **How features / pages / endpoints are built** | `{{CANONICAL_FEATURE_FILE}}` | Structure, validation, auth & response shape |
| **How APIs are called / consumed** | `{{CANONICAL_API_FILE}}` | Fetch wrapper, auth headers, error envelope |
| **Business logic / Services / Actions** | `{{CANONICAL_SERVICE_FILE}}` | Transactions, domain boundaries, reuse |
| **Data models / Schemas** | `{{CANONICAL_MODEL_FILE}}` | Keys, relations, tenant scoping |
| **Tests (Unit / Integration / E2E)** | `{{CANONICAL_TEST_FILE}}` | Fixtures, assertions, Outside Judge seam |

## Rule for AI Agents
Before creating any new file, read the canonical reference file in the matching row above and mirror its naming, error handling, validation, and typing verbatim.
