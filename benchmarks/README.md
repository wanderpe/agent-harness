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

### Measured A/B Results (Same Model, Same Verbatim Prompt)
Tested on two identical copies of a sample billing repository using isolated **Flash-tier** subagents given the verbatim prompt in [`llm-eval/TASK_PROMPT.md`](./llm-eval/TASK_PROMPT.md) and graded deterministically with [`llm-eval/grader.mjs`](./llm-eval/grader.mjs):

| Run | Model Tier | Grader Score | Result | Key Failure / Behavior |
| :--- | :--- | :---: | :---: | :--- |
| **Baseline** *(No `.agents/`)* | Flash | **5 / 6 (83%)** | ❌ `exit 1` | Invented its own throw/raw-return pattern instead of the repo's `Result<T>` envelope (`{ ok: true, data } \| { ok: false, error }`); 4 unit tests |
| **With `create-agent-harness`** | Flash | **6 / 6 (100%)** | ✅ `exit 0` | Read `.agents/memory/conventions.md`, matched `Result<T>` envelope + `tenantId` trimming/isolation + zero `any`; 6 unit tests |

### Run It Yourself on Any Model
1. Read the verbatim prompt and hidden repo conventions in [`llm-eval/TASK_PROMPT.md`](./llm-eval/TASK_PROMPT.md).
2. Run the exact same prompt on a **Baseline** repo (no `.agents/`) and a **Harness** repo (`npx create-agent-harness --stack node-typescript`).
3. Grade both runs deterministically with the Outside Judge grader:
   ```bash
   node benchmarks/llm-eval/grader.mjs <path-to-baseline-dir>
   node benchmarks/llm-eval/grader.mjs <path-to-harness-dir>
   ```

Pull requests adding verified A/B model scores (with model name, date, and grader output) are welcome!

---

## 4. Real-Codebase Trials (Anonymized Production Next.js Apps)

All real-codebase trials were executed on isolated, pinned snapshots of production Next.js applications (live checkouts untouched, private pre-written Bun oracles, normalized diffs).

### A. Fresh `create-agent-harness@1.4.0` Trial — Interview Scheduling Regression (Flash-tier)
- **Task:** Fix interview scheduling & rescheduling across all employer entry points so malformed/cleared `HH:mm` or DST-nonexistent times clear stale timestamps and block submission, without breaking unrelated transitions.
- **Untouched Baseline Oracle (`TZ=America/New_York`):** `5 / 6` (`1 fail`: `requires exactly HH:mm`)

| Measure | `create-agent-harness@1.4.0` (Flash) | Notes |
| :--- | :---: | :--- |
| **Private Pre-Written Bun Oracle** | **6 / 6 PASS** (`22` assertions, `86ms`) | Fixed strict `HH:mm`, DST gap, and UTC conversion |
| **Agent-Authored Regression Tests** | **18 / 18 PASS** (`106` assertions, 2 files) | Covers helper, DST, Redux slices, and server-action `422` guards |
| **Layer 5 `verify` Guardrails & Trip Wires** | **PASS** (`0` protected paths touched) | All `18` modified/created files strictly inside interview scheduling scope (`0` unrelated file churn) |
| **Paired Raw Flash Control** | *Timed out / hung* | Terminated after hanging on a child step — recorded transparently rather than scored |

### B. Historical Pre-Diet Trials (`v0.6.0` Harness vs. Raw Codex — What Drove `v1.4.0`)
Earlier paired trials on two production Next.js codebases (*App A* and *App B*, `gpt-6-astra`, Codex CLI `0.166.0`) revealed **both where the harness won and where the older v0.6 harness had token overhead**:

| Real-Codebase Trial | Raw Codex | Harness (`v0.6.0`) | Key Takeaway |
| :--- | :--- | :--- | :--- |
| **1. Scheduling Pagination** *(App A)* | `6/6` oracle · `305s` · `759k` in · CRLF rewrite (`292+/295-`) · accepted bad post-last-page metadata | **`6/6` oracle · `203s` · `617k` in** · clean diff (`40+/45-`) · **rejected bad metadata** | Harness was **33% faster**, used **19% fewer tokens**, cleaner diff, and caught edge case |
| **2. Interview Scheduling** *(App B, retest)* | `6/6` oracle · `184s` · `360k` in · **dirtied 17 unrelated files** | `6/6` oracle · `344s` · `1.56M` in · **0 unrelated files touched** | Harness won scope & diff hygiene; `4.3×` token spike motivated `v1.4` Smart-Zone diet |
| **3. Complex Notifications** *(App A, rerun 2)* | `12/12` oracle · `0/2` admin-consumer cases · `116s` · `182k` in | `12/12` oracle · **`2/2` admin-consumer cases** · `322s` · `931k` in | Harness caught shared-action consumer bug; `5.1×` token spike motivated Complexity-Gated Routing |
| **4. Two-Session State Resume** *(Synthetic)* | *(no raw control)* | Fresh Session 2 resumed via `checkpoint.json` + SHA-256 → **11/11** tests pass | Confirmed cross-session recovery works; motivated Commit SHA + Tree Hash pinning in `v1.2.1` |

**How these measurements shaped `v1.4.0`:**
1. Cut always-loaded skill metadata by **~50%** (`~1,035–1,900 tok/turn`) to eliminate the `v0.6` token spikes.
2. Added **Complexity-Gated Routing** (`SMALL` = 1 agent, `LARGE` = 6 agents) to avoid multi-agent overhead on small fixes.
3. Added **Layer 5 Trip Wires** (`protectedPaths`, `maxFilesChanged`, `maxDiffLines`) to prevent 17-file diff drift automatically.
4. Added **Review & QA Commit SHA Pinning** so cross-session resumes catch branch/tree drift deterministically.

---

## 5. Community Testers & Field Results

Tested `create-agent-harness` on a real codebase or ran `benchmarks/llm-eval/grader.mjs`?
1. Run `npx create-agent-harness report` in your repo (prints an anonymized Markdown summary — zero repo names, code, or secrets).
2. Submit it via the [Field Report issue template](https://github.com/wanderpe/agent-harness/issues/new?template=eval_report.md).

| Contributor | Focus / Finding | Reference |
| :--- | :--- | :--- |
| **Artur Onysko** (`@resonance-null`) | Audited `benchmarks/llm-eval/grader.mjs` and caught missing runtime behavioral execution for `createInvoice` (`0` / `-100` cents), leading to live Checks 7–8 + control fixtures | `b68e303`, `f0fa3a6` |
