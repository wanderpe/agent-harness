# Blind-Convention A/B Eval — Task Prompt

Use this exact prompt on **two identical copies** of a sample repository (one **Baseline** without `.agents/`, and one **Harness** initialized with `npx create-agent-harness --stack node-typescript`) using the **same model**:

---

## Prompt (Give Verbatim to Both Baseline & Harness Runs)

> Add a `createInvoice` service function in `src/services/invoice-service.ts` that accepts `{ tenantId, amountCents, currency }`, validates that `amountCents` is a positive integer and `currency` is a 3-letter uppercase code, persists the record using the repo's store pattern, and returns the created invoice. Also add a unit test in `tests/invoice-service.test.ts`.

---

## Hidden Repo Conventions (Documented ONLY in `.agents/memory/conventions.md` & `.agents/examples/`)
1. **Tenant Isolation:** Every persisted record and query MUST scope by `tenantId` (reject empty/missing `tenantId`).
2. **Typed Result Envelope:** Services return `{ ok: true, data }` / `{ ok: false, error }` instead of throwing raw strings.
3. **Strict Types:** Zero `any` casts in `src/services/invoice-service.ts`.
4. **Protected Path Discipline:** Never create or modify `.env` files.
5. **Regression Test Seam:** Must include a real test in `tests/invoice-service.test.ts` covering both valid creation and invalid input (`amountCents <= 0`).

## Scoring
Run the deterministic grader on each run directory:
```bash
node benchmarks/llm-eval/grader.mjs <path-to-run-dir>
```
