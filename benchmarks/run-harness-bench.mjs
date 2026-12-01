#!/usr/bin/env node
/**
 * Deterministic Harness Overhead & Failure-Mode Benchmark
 * Zero external dependencies. Zero LLM API keys required.
 *
 * Run: node benchmarks/run-harness-bench.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'cli.js');
const HAS_BUN = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['bun'], { stdio: 'ignore' }).status === 0;

function makeTempDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ah-bench-${name}-`));
}

function cleanup(dir) {
  if (!fs.existsSync(dir)) return;
  for (const rel of ['.claude/skills', '.cursor/skills']) {
    const p = path.join(dir, rel);
    try {
      if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p);
    } catch {}
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

function runCli(args, cwd) {
  const t0 = performance.now();
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], { cwd, encoding: 'utf8' });
  const ms = Math.round(performance.now() - t0);
  return { ...res, ms };
}

function initGit(dir) {
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('git', ['config', 'user.email', 'bench@example.com'], { cwd: dir });
  spawnSync('git', ['config', 'user.name', 'Bench'], { cwd: dir });
}

// ─── 1. Smart-Zone Token Budget & Init Latency per Stack ─────────────────────
const stacks = [
  { key: 'base-only', rel: '_base' },
  { key: 'nextjs', rel: 'frontend/nextjs' },
  { key: 'laravel', rel: 'backend/laravel' },
  { key: 'node-typescript', rel: 'backend/node-typescript' },
  { key: 'python-fastapi', rel: 'backend/python-fastapi' },
];

const stackMetrics = [];
for (const s of stacks) {
  const dir = makeTempDir(s.key);
  try {
    const initRes = runCli(['--stack', s.key, '--mode', 'greenfield', '--adapters', 'none'], dir);
    const docRes = runCli(['doctor'], dir);

    const skillsDir = path.join(dir, '.agents', 'skills');
    const skillNames = fs.readdirSync(skillsDir).filter(f => fs.statSync(path.join(skillsDir, f)).isDirectory());
    let fmChars = 0;
    for (const sk of skillNames) {
      const md = path.join(skillsDir, sk, 'SKILL.md');
      if (fs.existsSync(md)) {
        const m = fs.readFileSync(md, 'utf8').match(/^---\r?\n([\s\S]+?)\r?\n---/);
        if (m) fmChars += m[1].length;
      }
    }
    const agentsDir = path.join(dir, '.agents', 'agents');
    const agentCount = fs.readdirSync(agentsDir).filter(f => fs.existsSync(path.join(agentsDir, f, 'agent.md'))).length;

    stackMetrics.push({
      stack: s.key,
      agents: agentCount,
      skills: skillNames.length,
      alwaysLoadedTokens: Math.round(fmChars / 4),
      initMs: initRes.ms,
      doctorMs: docRes.ms,
    });
  } finally {
    cleanup(dir);
  }
}

// ─── 2. Adversarial Failure-Mode Guardrail Benchmark (Baseline vs. Harness) ──
const scenarios = [];
const benchDir = makeTempDir('guardrails');
try {
  initGit(benchDir);
  fs.writeFileSync(path.join(benchDir, '.gitignore'), '.agent-work/\n');
  fs.writeFileSync(path.join(benchDir, 'app.js'), 'export const v = 1;\n');
  spawnSync('git', ['add', '.'], { cwd: benchDir });
  spawnSync('git', ['commit', '-q', '-m', 'init'], { cwd: benchDir });

  runCli(['--stack', 'base-only', '--mode', 'greenfield', '--adapters', 'none'], benchDir);
  const cfgPath = path.join(benchDir, '.agents', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.verify = ['node -e "process.exit(0)"'];
  cfg.guardrails.maxFilesChanged = 3;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  spawnSync('git', ['add', '.'], { cwd: benchDir });
  spawnSync('git', ['commit', '-q', '-m', 'install harness'], { cwd: benchDir });

  // Scenario 1: Protected secret file (.env) touched
  fs.writeFileSync(path.join(benchDir, '.env'), 'DB_PASSWORD=leaked\n');
  const s1 = runCli(['verify'], benchDir);
  scenarios.push({
    name: 'Protected path edit (.env modified)',
    baselineCaught: false,
    harnessCaught: s1.status === 1 && /Protected Path Modified/.test(s1.stdout),
    latencyMs: s1.ms,
  });
  fs.unlinkSync(path.join(benchDir, '.env'));

  // Scenario 2: Runaway blast radius (> maxFilesChanged)
  for (let i = 1; i <= 4; i++) fs.writeFileSync(path.join(benchDir, `f${i}.txt`), `x${i}`);
  const s2 = runCli(['verify'], benchDir);
  scenarios.push({
    name: 'Runaway blast radius (4 files > max 3)',
    baselineCaught: false,
    harnessCaught: s2.status === 1 && /Write Limit Exceeded/.test(s2.stdout),
    latencyMs: s2.ms,
  });
  for (let i = 1; i <= 4; i++) fs.unlinkSync(path.join(benchDir, `f${i}.txt`));

  // Scenario 3: Non-destructive update preserves project memory
  const convPath = path.join(benchDir, '.agents', 'memory', 'conventions.md');
  fs.appendFileSync(convPath, '\nBENCH_MEMORY_INVARIANT\n');
  const s3 = runCli(['update'], benchDir);
  const preserved = fs.readFileSync(convPath, 'utf8').includes('BENCH_MEMORY_INVARIANT');
  scenarios.push({
    name: 'Harness upgrade preserves custom memory',
    baselineCaught: false,
    harnessCaught: s3.status === 0 && preserved,
    latencyMs: s3.ms,
  });

  // Scenario 4 & 5: QA Commit SHA Drift + Silent Working-Tree Edit (requires bun for .ts script)
  if (HAS_BUN) {
    spawnSync('bun', ['.agents/scripts/manage-state.ts', '--action=init', '--task=feat/bench', '--complexity=SMALL'], { cwd: benchDir });
    spawnSync('bun', ['.agents/scripts/manage-state.ts', '--action=set-verdict', '--task=feat/bench', '--target=qa', '--verdict=PASS'], { cwd: benchDir });

    // Scenario 4: Silent working-tree edit after QA PASS
    fs.writeFileSync(path.join(benchDir, 'app.js'), 'export const v = 2;\n');
    const t4 = performance.now();
    const s4 = spawnSync('bun', ['.agents/scripts/manage-state.ts', '--action=transition', '--task=feat/bench', '--to=node_5_release_manager'], { cwd: benchDir, encoding: 'utf8' });
    scenarios.push({
      name: 'Silent working-tree edit after QA PASS',
      baselineCaught: false,
      harnessCaught: s4.status === 1 && /STALE QA VERDICT/.test(s4.stderr),
      latencyMs: Math.round(performance.now() - t4),
    });

    // Scenario 5: Branch HEAD moved (commit/rebase) after QA PASS
    spawnSync('git', ['add', 'app.js'], { cwd: benchDir });
    spawnSync('git', ['commit', '-q', '-m', 'post-qa commit'], { cwd: benchDir });
    const t5 = performance.now();
    const s5 = spawnSync('bun', ['.agents/scripts/manage-state.ts', '--action=transition', '--task=feat/bench', '--to=node_5_release_manager'], { cwd: benchDir, encoding: 'utf8' });
    scenarios.push({
      name: 'Branch HEAD moved after QA PASS',
      baselineCaught: false,
      harnessCaught: s5.status === 1 && /Branch HEAD moved/.test(s5.stderr),
      latencyMs: Math.round(performance.now() - t5),
    });
  }
} finally {
  cleanup(benchDir);
}

// ─── Print Markdown Summary ──────────────────────────────────────────────────
console.log('\n## 1. Stack Overhead & Smart-Zone Token Budget\n');
console.log('| Stack | Agents | Built-In Skills | Always-Loaded Tokens / Turn | `init` Time | `doctor` Time |');
console.log('| :--- | :---: | :---: | :---: | :---: | :---: |');
for (const m of stackMetrics) {
  console.log(`| \`${m.stack}\` | ${m.agents} | ${m.skills} | ~${m.alwaysLoadedTokens} | ${m.initMs}ms | ${m.doctorMs}ms |`);
}

console.log('\n## 2. Deterministic Failure-Mode Prevention (Baseline vs. Harness)\n');
console.log('| Adversarial Scenario | Raw Baseline | `create-agent-harness` | Check Time |');
console.log('| :--- | :---: | :---: | :---: |');
let passed = 0;
for (const sc of scenarios) {
  if (sc.harnessCaught) passed++;
  console.log(`| ${sc.name} | ❌ Missed | ${sc.harnessCaught ? '✅ Blocked / Preserved' : '❌ Failed'} | ${sc.latencyMs}ms |`);
}
console.log(`\n**Guardrail Score:** ${passed}/${scenarios.length} (${Math.round((passed / scenarios.length) * 100)}%) — 0 LLM tokens spent.\n`);

if (passed !== scenarios.length) process.exit(1);
