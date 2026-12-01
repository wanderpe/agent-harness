# Benchmarks — `create-agent-harness`

Every number below is **100% reproducible locally** with zero API keys and zero external dependencies:

```bash
npm run bench
# or: node benchmarks/run-harness-bench.mjs
```

---

## 1. Stack Overhead & Smart-Zone Token Budget

Measured live on Windows (`Node.js` CLI, `v1.4.0`):

| Stack | Agents | Built-In Skills | Always-Loaded Tokens / Turn | `init` Time | `doctor` Time |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `base-only` | 6 | 13 | ~1,035 | 675ms | 164ms |
| `nextjs` | 7 | 24 | ~1,900 | 942ms | 339ms |
| `laravel` | 7 | 18 | ~1,587 | 1,319ms | 521ms |
| `node-typescript` | 7 | 19 | ~1,423 | 1,086ms | 555ms |
| `python-fastapi` | 7 | 17 | ~1,280 | 1,098ms | 552ms |

- **Smart-Zone Ceiling:** Every stack stays under `2,000` always-loaded skill tokens/turn (enforced automatically in CI by `npm test`).
- **Layer 5 (Guardrails/Trip-Wires) & Layer 6 (`trace.jsonl` Observability):** `0` LLM prompt tokens (100% CPU-side deterministic checks).

---

## 2. Deterministic Failure-Mode Prevention (Baseline vs. Harness)

| Adversarial Scenario | Raw Baseline | `create-agent-harness` | Check Time |
| :--- | :---: | :---: | :---: |
| Protected path edit (`.env` modified) | ❌ Missed | ✅ Blocked (`TRIP WIRE`) | 374ms |
| Runaway blast radius (`4` files > `max 3`) | ❌ Missed | ✅ Blocked (`TRIP WIRE`) | 361ms |
| Harness upgrade preserves custom memory | ❌ Overwritten | ✅ 100% Preserved (`update`) | 355ms |
| Silent working-tree edit after QA PASS | ❌ Missed | ✅ Blocked (`STALE QA VERDICT`) | 2,177ms |
| Branch `HEAD` moved after QA PASS | ❌ Missed | ✅ Blocked (`Branch HEAD moved`) | 1,489ms |

**Guardrail Score:** **5/5 (100%)** vs. **0/5 (0%)** raw baseline — **0 LLM tokens spent.**

---

## 3. Reproducible LLM Blind-Convention A/B Eval (`benchmarks/llm-eval/`)

To benchmark **any LLM** (Claude, Gemini, GPT, or local open-weight models) on convention adherence with vs. without `create-agent-harness`:

1. Read the verbatim prompt and hidden repo conventions in [`llm-eval/TASK_PROMPT.md`](./llm-eval/TASK_PROMPT.md).
2. Run the exact same prompt on a **Baseline** repo (no `.agents/`) and a **Harness** repo (`npx create-agent-harness --stack node-typescript`).
3. Grade both runs deterministically with the Outside Judge grader:
   ```bash
   node benchmarks/llm-eval/grader.mjs <path-to-baseline-dir>
   node benchmarks/llm-eval/grader.mjs <path-to-harness-dir>
   ```

Pull requests adding verified A/B model scores (with model name, date, and grader output) are welcome!
