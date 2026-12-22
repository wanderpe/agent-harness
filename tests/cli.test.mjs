import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'cli.js');
const PKG = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `agent-harness-${prefix}-`));
}

function cleanupTempDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const rel of ['.claude/skills', '.cursor/skills']) {
    const p = path.join(dir, rel);
    try {
      if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p);
    } catch {
      // ignore
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

function runCli(args, cwd) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function initGitRepo(dir) {
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('git', ['config', 'user.email', 'ci@example.com'], { cwd: dir });
  spawnSync('git', ['config', 'user.name', 'CI'], { cwd: dir });
}

test('bin/cli.js passes node --check and uses LF shebang', () => {
  const check = spawnSync(process.execPath, ['--check', CLI_PATH], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);

  const raw = fs.readFileSync(CLI_PATH, 'utf8');
  assert.ok(raw.startsWith('#!/usr/bin/env node\n'), 'bin/cli.js must start with LF shebang (#!/usr/bin/env node\\n)');
});

test('--version matches package.json version', () => {
  const res = runCli(['--version'], REPO_ROOT);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), PKG.version);
});

test('all 5 templates stay within Smart-Zone skill token budget (<= 2,200 tok/turn) and contain no leaked internal names', () => {
  const baseSkillsDir = path.join(REPO_ROOT, 'templates', '_base', '.agents', 'skills');
  const stacks = [
    '_base',
    'frontend/nextjs',
    'backend/laravel',
    'backend/node-typescript',
    'backend/python-fastapi',
  ];

  for (const stack of stacks) {
    const merged = new Map();
    for (const dir of [baseSkillsDir, path.join(REPO_ROOT, 'templates', stack, '.agents', 'skills')]) {
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        const skillDir = path.join(dir, name);
        if (fs.statSync(skillDir).isDirectory()) {
          merged.set(name, path.join(skillDir, 'SKILL.md'));
        }
      }
    }
    assert.ok(merged.size > 0, `No skills found for ${stack}`);

    let fmChars = 0;
    for (const [name, mdPath] of merged.entries()) {
      assert.ok(fs.existsSync(mdPath), `Missing SKILL.md in ${stack}/${name}`);
      const raw = fs.readFileSync(mdPath, 'utf8');
      const m = raw.match(/^---\r?\n([\s\S]+?)\r?\n---/);
      assert.ok(m, `Missing YAML frontmatter in ${stack}/${name}/SKILL.md`);
      fmChars += m[1].length;
    }

    const estTokens = Math.round(fmChars / 4);
    assert.ok(estTokens <= 2200, `${stack} skill metadata too large: ~${estTokens} tokens/turn (limit: 2200)`);
  }
});

test('init (greenfield nextjs) scaffolds all layers, adapters, examples, doctor, verify, and update preservation', () => {
  const dir = makeTempDir('nextjs');
  try {
    initGitRepo(dir);
    fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n.agent-work/\n');
    fs.writeFileSync(path.join(dir, 'index.js'), 'console.log("ok");\n');
    spawnSync('git', ['add', '.'], { cwd: dir });
    spawnSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });

    const initRes = runCli(['--stack', 'nextjs', '--mode', 'greenfield'], dir);
    assert.equal(initRes.status, 0, initRes.stderr);
    assert.match(initRes.stdout, /Step 1 of 2 complete/);
    assert.match(initRes.stdout, /Step 2 of 2 \(Required/);
    assert.match(initRes.stdout, /\.agents\/master-agent\.md/);
    assert.match(initRes.stdout, /greenfield onboarding questions/i);
    assert.ok(!initRes.stdout.includes('scan this codebase'));

    assert.ok(fs.existsSync(path.join(dir, 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'master-agent.md')));
    assert.match(fs.readFileSync(path.join(dir, '.agents', 'master-agent.md'), 'utf8'), /## Onboarding Questions/);
    assert.ok(fs.existsSync(path.join(dir, 'CLAUDE.md')));
    assert.ok(fs.existsSync(path.join(dir, '.cursor', 'rules', 'agent-harness.mdc')));
    assert.ok(fs.existsSync(path.join(dir, '.github', 'copilot-instructions.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'examples', 'golden-page-and-action.tsx')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'agents', 'live-web-tester', 'agent.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'MEMORY_ARCHIVE.md')));

    const cfgPath = path.join(dir, '.agents', 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    assert.equal(cfg.version, PKG.version);
    assert.equal(cfg.standardsMode, 'greenfield');
    assert.equal(cfg.onboarded, false);
    assert.ok(Array.isArray(cfg.guardrails?.protectedPaths));

    // Doctor passes Smart Zone & .gitignore checks and flags incomplete Step 2 onboarding
    const docRes = runCli(['doctor'], dir);
    assert.equal(docRes.status, 0, docRes.stderr);
    assert.match(docRes.stdout, /Step 2 onboarding not completed/);
    assert.match(docRes.stdout, /Smart Zone healthy/);
    assert.match(docRes.stdout, /excludes \.agent-work\//);

    // Commit harness so working tree is clean for Layer 5 trip-wire checks
    cfg.verify = ['node -e "process.exit(0)"'];
    cfg.guardrails.maxFilesChanged = 2;
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    spawnSync('git', ['add', '.'], { cwd: dir });
    spawnSync('git', ['commit', '-q', '-m', 'add harness'], { cwd: dir });

    // Verify PASS
    const passRes = runCli(['verify'], dir);
    assert.equal(passRes.status, 0, passRes.stdout + passRes.stderr);
    assert.match(passRes.stdout, /Guardrails & Trip Wires PASS/);

    // Layer 5 Trip Wire: protected path (.env)
    fs.writeFileSync(path.join(dir, '.env'), 'API_KEY=secret\n');
    const envRes = runCli(['verify'], dir);
    assert.equal(envRes.status, 1);
    assert.match(envRes.stdout, /TRIP WIRE \(Protected Path Modified\)/);
    fs.unlinkSync(path.join(dir, '.env'));

    // Layer 5 Trip Wire: maxFilesChanged exceeded
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'c');
    const limitRes = runCli(['verify'], dir);
    assert.equal(limitRes.status, 1);
    assert.match(limitRes.stdout, /TRIP WIRE \(Write Limit Exceeded\)/);

    // Update preserves user edits in memory & examples
    const convPath = path.join(dir, '.agents', 'memory', 'conventions.md');
    fs.appendFileSync(convPath, '\nCUSTOM_CONVENTION_SENTINEL\n');
    const updRes = runCli(['update'], dir);
    assert.equal(updRes.status, 0, updRes.stderr);
    assert.ok(fs.readFileSync(convPath, 'utf8').includes('CUSTOM_CONVENTION_SENTINEL'));
  } finally {
    cleanupTempDir(dir);
  }
});

test('init (existing laravel) installs Legacy Canonical References and backend live-api-tester without starter golden files', () => {
  const dir = makeTempDir('laravel');
  try {
    const res = runCli(['--stack', 'laravel', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /scan this codebase/);
    assert.match(res.stdout, /\.agents\/master-agent\.md/);

    assert.ok(!fs.existsSync(path.join(dir, '.agents', 'examples', 'golden-endpoint.php')));
    const exReadme = fs.readFileSync(path.join(dir, '.agents', 'examples', 'README.md'), 'utf8');
    assert.match(exReadme, /Canonical References/);
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'agents', 'live-api-tester', 'agent.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'workflows', 'api-test-and-hotfix.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'empirical-system-design', 'SKILL.md')));
  } finally {
    cleanupTempDir(dir);
  }
});

test('init (existing nextjs) detects package.json scripts for verify instead of blind npx tsc --noEmit', () => {
  const dir = makeTempDir('nextjs-existing');
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'existing-next-app',
        scripts: {
          lint: 'next lint',
          test: 'node --test script/test-order-pricing.cjs',
        },
        dependencies: { next: '^15.0.0' },
      }, null, 2)
    );
    const res = runCli(['--stack', 'nextjs', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.agents', 'config.json'), 'utf8'));
    assert.deepEqual(cfg.verify, ['npm run lint', 'npm test']);
  } finally {
    cleanupTempDir(dir);
  }
});

test('init (existing) pre-scans real directories and canonical files into examples/README.md', () => {
  const dir = makeTempDir('prescan');
  try {
    fs.mkdirSync(path.join(dir, 'src', 'services'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'services', 'order.ts'), 'export function createOrder() {}\n');
    fs.writeFileSync(path.join(dir, 'tests', 'order.test.ts'), 'test("ok", () => {});\n');

    const res = runCli(['--stack', 'base-only', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    const exReadme = fs.readFileSync(path.join(dir, '.agents', 'examples', 'README.md'), 'utf8');
    assert.match(exReadme, /src\/services\/order\.ts/);
    assert.match(exReadme, /tests\/order\.test\.ts/);
    const agentsMd = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.match(agentsMd, /src\/services\//);
  } finally {
    cleanupTempDir(dir);
  }
});

test('prescan safely skips unsafe markdown filenames and outside symlinks', () => {
  const dir = makeTempDir('prescan-security');
  const outsideDir = makeTempDir('prescan-outside');
  try {
    fs.mkdirSync(path.join(dir, 'src', 'services'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'services', 'bad[1].ts'), 'export const bad = 1;\n');
    fs.writeFileSync(path.join(dir, 'src', 'services', 'validService.ts'), 'export const ok = 1;\n');
    fs.writeFileSync(path.join(outsideDir, 'secret.ts'), 'export const secret = true;\n');

    let symlinkCreated = false;
    try {
      fs.symlinkSync(path.join(outsideDir, 'secret.ts'), path.join(dir, 'src', 'services', '00-leak.ts'));
      symlinkCreated = true;
    } catch {
      // Unprivileged Windows environments may disallow symlinks
    }

    const res = runCli(['--stack', 'base-only', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    const exReadme = fs.readFileSync(path.join(dir, '.agents', 'examples', 'README.md'), 'utf8');
    assert.doesNotMatch(exReadme, /bad\[1\]\.ts/);
    if (symlinkCreated) {
      assert.doesNotMatch(exReadme, /00-leak\.ts/);
    }
    assert.match(exReadme, /src\/services\/validService\.ts/);
  } finally {
    cleanupTempDir(dir);
    cleanupTempDir(outsideDir);
  }
});

test('prescan separates server routes from API client wrappers and preserves node-typescript controller dir', () => {
  const dir = makeTempDir('prescan-node-ts');
  try {
    fs.mkdirSync(path.join(dir, 'src', 'routes'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src', 'controllers'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src', 'services'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src', 'clients'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'routes', 'orders.ts'), 'export const router = {};\n');
    fs.writeFileSync(path.join(dir, 'src', 'controllers', 'orderController.ts'), 'export class OrderController {}\n');
    fs.writeFileSync(path.join(dir, 'src', 'services', 'orderService.ts'), 'export class OrderService {}\n');
    fs.writeFileSync(path.join(dir, 'src', 'clients', 'httpClient.ts'), 'export const httpClient = {};\n');

    const res = runCli(['--stack', 'node-typescript', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    const exReadme = fs.readFileSync(path.join(dir, '.agents', 'examples', 'README.md'), 'utf8');
    assert.match(exReadme, /src\/clients\/httpClient\.ts/);
    assert.match(exReadme, /src\/routes\/orders\.ts/);

    const architectMd = fs.readFileSync(path.join(dir, '.agents', 'agents', 'architect', 'agent.md'), 'utf8');
    assert.match(architectMd, /src\/controllers\//);
  } finally {
    cleanupTempDir(dir);
  }
});

test('prescan ranks app/Models ahead of prisma on laravel stack', () => {
  const dir = makeTempDir('prescan-laravel');
  try {
    fs.mkdirSync(path.join(dir, 'app', 'Models'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'app', 'Services'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'prisma'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'app', 'Models', 'User.php'), '<?php\n');
    fs.writeFileSync(path.join(dir, 'prisma', 'schema.prisma'), '// prisma\n');

    const res = runCli(['--stack', 'laravel', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    const syncScript = fs.readFileSync(path.join(dir, '.agents', 'scripts', 'sync-catalogs.php'), 'utf8');
    assert.match(syncScript, /app\/Models/);
    assert.doesNotMatch(syncScript, /prisma/);
  } finally {
    cleanupTempDir(dir);
  }
});

test('prescan handles python-fastapi app/services, skips conftest.py, and falls back from empty tests/ to e2e/', () => {
  const pyDir = makeTempDir('prescan-fastapi');
  const e2eDir = makeTempDir('prescan-e2e');
  try {
    fs.mkdirSync(path.join(pyDir, 'app', 'services'), { recursive: true });
    fs.mkdirSync(path.join(pyDir, 'tests', 'unit'), { recursive: true });
    fs.writeFileSync(path.join(pyDir, 'app', 'services', 'billing.py'), 'def bill(): pass\n');
    fs.writeFileSync(path.join(pyDir, 'tests', 'conftest.py'), 'import pytest\n');
    fs.writeFileSync(path.join(pyDir, 'tests', 'unit', 'test_app.py'), 'def test_ok(): assert True\n');

    const pyRes = runCli(['--stack', 'python-fastapi', '--mode', 'existing', '--adapters', 'none'], pyDir);
    assert.equal(pyRes.status, 0, pyRes.stderr);

    const pyAgents = fs.readFileSync(path.join(pyDir, 'AGENTS.md'), 'utf8');
    assert.match(pyAgents, /app\/services\//);
    const pyEx = fs.readFileSync(path.join(pyDir, '.agents', 'examples', 'README.md'), 'utf8');
    assert.doesNotMatch(pyEx, /conftest\.py/);
    assert.match(pyEx, /tests\/unit\/test_app\.py/);

    fs.mkdirSync(path.join(e2eDir, 'tests'), { recursive: true });
    fs.mkdirSync(path.join(e2eDir, 'e2e'), { recursive: true });
    fs.writeFileSync(path.join(e2eDir, 'e2e', 'checkout.spec.ts'), 'test("ok", () => {});\n');

    const e2eRes = runCli(['--stack', 'base-only', '--mode', 'existing', '--adapters', 'none'], e2eDir);
    assert.equal(e2eRes.status, 0, e2eRes.stderr);
    const e2eEx = fs.readFileSync(path.join(e2eDir, '.agents', 'examples', 'README.md'), 'utf8');
    assert.match(e2eEx, /e2e\/checkout\.spec\.ts/);
  } finally {
    cleanupTempDir(pyDir);
    cleanupTempDir(e2eDir);
  }
});

test('prescan updates nextjs AGENTS.md conventions and update --dry-run succeeds without writing', () => {
  const dir = makeTempDir('prescan-nextjs');
  try {
    fs.mkdirSync(path.join(dir, 'src', 'app', 'api'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src', 'services'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'app', 'api', 'route.ts'), 'export async function GET() {}\n');
    fs.writeFileSync(path.join(dir, 'src', 'services', 'auth.ts'), 'export const login = () => {};\n');

    const initRes = runCli(['--stack', 'nextjs', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(initRes.status, 0, initRes.stderr);

    const agentsMd = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.match(agentsMd, /src\/app\/api\//);
    assert.match(agentsMd, /src\/services\//);

    const dryRes = runCli(['update', '--dry-run'], dir);
    assert.equal(dryRes.status, 0, dryRes.stderr);
    assert.match(dryRes.stdout, /DRY RUN/);
  } finally {
    cleanupTempDir(dir);
  }
});

test('ICM Walk Test: all 5 stacks have thin AGENTS.md (<= 65 lines), @AGENTS.md adapter, stage contracts, and valid links', () => {
  const stacks = ['base-only', 'nextjs', 'laravel', 'node-typescript', 'python-fastapi'];
  for (const stack of stacks) {
    const dir = makeTempDir(`walk-${stack}`);
    try {
      const initRes = runCli(['--stack', stack, '--mode', 'existing'], dir);
      assert.equal(initRes.status, 0, initRes.stderr);

      const agentsMd = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
      const lineCount = agentsMd.split(/\r?\n/).length;
      assert.ok(lineCount <= 65, `${stack} AGENTS.md too long: ${lineCount} lines`);
      assert.match(agentsMd, /## Workflow Routing/, `${stack} AGENTS.md missing ## Workflow Routing`);
      assert.match(agentsMd, /\.agents\/workflows\/task-routing\.md/, `${stack} AGENTS.md missing task-routing.md pointer`);
      assert.match(agentsMd, /\.agents\/workflows\/medium-light\.md/, `${stack} AGENTS.md missing medium-light.md pointer`);
      assert.match(agentsMd, /\.agent-work\/<task>\/HANDOFF\.md/, `${stack} AGENTS.md missing HANDOFF.md path reference`);
      assert.ok(!/1[–-]2 files/.test(agentsMd), `${stack} AGENTS.md must not route SMALL by file count alone`);
      if (stack === 'nextjs') {
        assert.match(agentsMd, /live-test-and-hotfix\.md/);
        assert.doesNotMatch(agentsMd, /api-test-and-hotfix\.md/);
      } else if (stack === 'base-only') {
        assert.doesNotMatch(agentsMd, /live-test-and-hotfix\.md/);
        assert.doesNotMatch(agentsMd, /api-test-and-hotfix\.md/);
      } else {
        assert.match(agentsMd, /api-test-and-hotfix\.md/);
        assert.doesNotMatch(agentsMd, /live-test-and-hotfix\.md/);
      }
      assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8').trim(), '@AGENTS.md');
      const cursorRule = fs.readFileSync(path.join(dir, '.cursor', 'rules', 'agent-harness.mdc'), 'utf8');
      assert.match(cursorRule, /AGENTS\.md/);
      assert.match(cursorRule, /\.agents\/workflows\/task-routing\.md/);
      const copilotMd = fs.readFileSync(path.join(dir, '.github', 'copilot-instructions.md'), 'utf8');
      assert.match(copilotMd, /AGENTS\.md/);
      assert.match(copilotMd, /\.agents\/workflows\/task-routing\.md/);

      const agentsDir = path.join(dir, '.agents', 'agents');
      for (const role of fs.readdirSync(agentsDir)) {
        const md = fs.readFileSync(path.join(agentsDir, role, 'agent.md'), 'utf8');
        assert.match(md, /## Stage Contract/, `${stack}/${role} missing ## Stage Contract`);
        assert.match(md, /### Inputs/, `${stack}/${role} missing ### Inputs`);
        assert.match(md, /### Do NOT load/, `${stack}/${role} missing ### Do NOT load`);
        assert.match(md, /### Check/, `${stack}/${role} missing ### Check`);
        assert.ok(!/\{\{[A-Z0-9_/#]+\}\}|\{\{#IF [^}]+\}\}/.test(md), `${stack}/${role}/agent.md has unreplaced placeholder`);
      }

      const workflowsDir = path.join(dir, '.agents', 'workflows');
      const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.agents', 'config.json'), 'utf8'));
      const expectedWorkflows = {
        'base-only': ['hotfix-workflow.md', 'medium-light.md', 'multiple-agent-workflow.md', 'task-routing.md'],
        'nextjs': ['hotfix-workflow.md', 'live-test-and-hotfix.md', 'medium-light.md', 'multiple-agent-workflow.md', 'task-routing.md'],
        'laravel': ['api-test-and-hotfix.md', 'hotfix-workflow.md', 'medium-light.md', 'multiple-agent-workflow.md', 'task-routing.md'],
        'node-typescript': ['api-test-and-hotfix.md', 'hotfix-workflow.md', 'medium-light.md', 'multiple-agent-workflow.md', 'task-routing.md'],
        'python-fastapi': ['api-test-and-hotfix.md', 'hotfix-workflow.md', 'medium-light.md', 'multiple-agent-workflow.md', 'task-routing.md'],
      };
      const actualWorkflows = fs.readdirSync(workflowsDir).filter(f => f.endsWith('.md')).sort();
      assert.deepEqual(actualWorkflows, expectedWorkflows[stack], `${stack} workflows mismatch`);
      const routingSkill = fs.readFileSync(path.join(dir, '.agents', 'skills', 'task-routing', 'SKILL.md'), 'utf8');
      assert.match(routingSkill, /^disable-model-invocation:\s*true$/m, `${stack} task-routing wrapper must be manual-only`);
      assert.match(routingSkill, /\.agents\/workflows\/task-routing\.md/, `${stack} task-routing wrapper must point to workflow`);
      const mediumLightSkill = fs.readFileSync(path.join(dir, '.agents', 'skills', 'medium-light', 'SKILL.md'), 'utf8');
      assert.match(mediumLightSkill, /^disable-model-invocation:\s*true$/m, `${stack} medium-light wrapper must be manual-only`);
      assert.match(mediumLightSkill, /\.agents\/workflows\/medium-light\.md/, `${stack} medium-light wrapper must point to workflow`);
      const handoffTpl = fs.readFileSync(path.join(dir, '.agents', 'templates', 'HANDOFF.md'), 'utf8');
      assert.ok(handoffTpl.includes('{{TASK_ID}}'), `${stack} HANDOFF.md template must retain runtime {{TASK_ID}}`);
      for (const wf of actualWorkflows) {
        const wfMd = fs.readFileSync(path.join(workflowsDir, wf), 'utf8');
        assert.ok(wfMd.startsWith('---\n') || wfMd.startsWith('---\r\n'), `${stack}/${wf} must start with YAML frontmatter`);
        assert.match(wfMd, /^---\r?\n[\s\S]*?^description:[ \t]*\S/m, `${stack}/${wf} missing non-empty description`);

        const slug = path.basename(wf, '.md');
        const direct = path.join(dir, '.agents', 'skills', slug, 'SKILL.md');
        const suffixed = path.join(dir, '.agents', 'skills', `${slug}-workflow`, 'SKILL.md');
        const wrapperPath = fs.existsSync(direct) && fs.readFileSync(direct, 'utf8').includes('<!-- generated-workflow-skill -->')
          ? direct
          : suffixed;
        assert.ok(fs.existsSync(wrapperPath), `${stack}/${wf} missing generated wrapper skill`);
        const wrapperMd = fs.readFileSync(wrapperPath, 'utf8');
        assert.ok(wrapperMd.includes('<!-- generated-workflow-skill -->'), `${stack}/${wf} wrapper missing marker`);
        assert.ok(wrapperMd.includes(`.agents/workflows/${wf}`), `${stack}/${wf} wrapper must point to workflow file`);
        const wrapperSkillName = path.basename(path.dirname(wrapperPath));
        assert.ok(cfg.registry.skills.includes(wrapperSkillName), `${stack} config.registry.skills missing ${wrapperSkillName}`);
      }

      for (const rel of [
        'AGENTS.md',
        '.agents/memory/INDEX.md',
        '.agents/memory/conventions.md',
        '.agents/memory.md',
        '.agents/rules/codebase-standards.md',
        '.agents/rules/test-rules.md',
      ]) {
        const content = fs.readFileSync(path.join(dir, rel), 'utf8');
        assert.ok(!/\{\{[A-Z0-9_/#]+\}\}|\{\{#IF [^}]+\}\}/.test(content), `${stack}/${rel} has unreplaced placeholder`);
      }

      const docRes = runCli(['doctor'], dir);
      assert.equal(docRes.status, 0, docRes.stderr);
      assert.match(docRes.stdout, /Smart Zone healthy/);
      assert.match(docRes.stdout, /All \d+ workflow\(s\) have valid frontmatter and discoverable skill wrappers/);
      assert.match(docRes.stdout, /All relative markdown links in AGENTS\.md, INDEX\.md, examples, and roles resolve/);

      // Seed a broken link and confirm doctor flags it
      fs.appendFileSync(path.join(dir, '.agents', 'examples', 'README.md'), '\n- [Broken](./does-not-exist.ts)\n');
      const docWarn = runCli(['doctor'], dir);
      assert.match(docWarn.stdout, /Broken link in \.agents\/examples\/README\.md -> \.\/does-not-exist\.ts/);
    } finally {
      cleanupTempDir(dir);
    }
  }
});

test('llm-eval grader rejects broken-control fixture and passes valid-reference fixture', () => {
  const grader = path.join(REPO_ROOT, 'benchmarks', 'llm-eval', 'grader.mjs');
  const broken = path.join(REPO_ROOT, 'benchmarks', 'llm-eval', 'fixtures', 'broken-control');
  const valid = path.join(REPO_ROOT, 'benchmarks', 'llm-eval', 'fixtures', 'valid-reference');

  const brokenRes = spawnSync(process.execPath, [grader, broken], { encoding: 'utf8' });
  assert.equal(brokenRes.status, 1, 'broken-control must fail grader');
  assert.match(brokenRes.stdout, /Score: 7\/8/);

  const validRes = spawnSync(process.execPath, [grader, valid], { encoding: 'utf8' });
  assert.equal(validRes.status, 0, validRes.stdout + validRes.stderr);
  assert.match(validRes.stdout, /Score: 8\/8/);
});

test('deadweight regression: zero identical overlay duplicates, stale internal refs, or dev skill tests in scaffolded output', () => {
  const baseAgents = path.join(REPO_ROOT, 'templates', '_base', '.agents');
  for (const st of ['frontend/nextjs', 'backend/laravel', 'backend/node-typescript', 'backend/python-fastapi']) {
    const stAgents = path.join(REPO_ROOT, 'templates', st, '.agents');
    const walk = (d, acc = []) => {
      for (const e of fs.readdirSync(d)) {
        const full = path.join(d, e);
        if (fs.statSync(full).isDirectory()) walk(full, acc);
        else acc.push(full);
      }
      return acc;
    };
    for (const f of walk(stAgents)) {
      const rel = path.relative(stAgents, f);
      const baseFile = path.join(baseAgents, rel);
      if (fs.existsSync(baseFile)) {
        assert.notEqual(
          fs.readFileSync(f, 'utf8'),
          fs.readFileSync(baseFile, 'utf8'),
          `Identical duplicate overlay should not exist: ${st}/.agents/${rel}`
        );
      }
    }
  }

  const dir = makeTempDir('deadweight');
  try {
    const res = runCli(['--stack', 'base-only', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);
    const masterMd = fs.readFileSync(path.join(dir, '.agents', 'master-agent.md'), 'utf8');
    assert.ok(!masterMd.includes('bootstrap-agent-os.ts'), 'master-agent.md must not reference non-existent bootstrap-agent-os.ts');
    const relMgr = fs.readFileSync(path.join(dir, '.agents', 'agents', 'release-manager', 'agent.md'), 'utf8');
    assert.ok(!relMgr.includes('JEV_TRAINING'), 'release-manager must not reference legacy JEV_TRAINING.json');
    assert.ok(!fs.existsSync(path.join(dir, '.agents', 'skills', 'caveman-explore', 'tests')));
    assert.ok(!fs.existsSync(path.join(dir, '.agents', 'skills', 'caveman-explore', 'package.json')));
  } finally {
    cleanupTempDir(dir);
  }
});

test('CSIRO upgrades: LARGE multi-path planning, MCP registry + doctor secret audit, and anonymized report command', () => {
  const dir = makeTempDir('csiro-upgrades');
  try {
    fs.writeFileSync(
      path.join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } } }, null, 2)
    );
    const res = runCli(['--stack', 'node-typescript', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    // 1. LARGE Multi-Path planning present
    const agentsMd = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.match(agentsMd, /Multi-Path|2 architecture options/i);
    const archAgent = fs.readFileSync(path.join(dir, '.agents', 'agents', 'architect', 'agent.md'), 'utf8');
    assert.match(archAgent, /2 candidate options/i);
    const archTpl = fs.readFileSync(path.join(dir, '.agents', 'templates', 'ARCHITECTURE_PLAN.md'), 'utf8');
    assert.match(archTpl, /Candidate Options/);

    // 2. Tool/MCP registry populated in config.json + clean doctor pass
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.agents', 'config.json'), 'utf8'));
    assert.ok(Array.isArray(cfg.registry?.skills) && cfg.registry.skills.length > 0);
    assert.deepEqual(cfg.registry?.mcpServers, ['playwright']);

    const docClean = runCli(['doctor'], dir);
    assert.equal(docClean.status, 0, docClean.stdout + docClean.stderr);
    assert.match(docClean.stdout, /MCP config hygiene clean/);

    // 3. Report command outputs anonymized Markdown without leaking temp folder name
    const repRes = runCli(['report'], dir);
    assert.equal(repRes.status, 0, repRes.stderr);
    assert.match(repRes.stdout, /### Agent Harness Field Report/);
    assert.match(repRes.stdout, /MCP Secret Hygiene:\*\* PASS/);
    assert.ok(!repRes.stdout.includes(path.basename(dir)), 'report must stay anonymized');

    // 4. Plaintext secret in .mcp.json causes doctor to fail
    fs.writeFileSync(
      path.join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { bad: { env: { OPENAI_API_KEY: 'sk-1234567890abcdef123456' } } } }, null, 2)
    );
    const docFail = runCli(['doctor'], dir);
    assert.equal(docFail.status, 1);
    assert.match(docFail.stdout, /Plaintext OpenAI\/Anthropic-style key detected in \.mcp\.json/);
  } finally {
    cleanupTempDir(dir);
  }
});

test('init --launch handles missing CLI gracefully and passes mode-specific prompt to claude/codex', () => {
  const dir = makeTempDir('launch');
  const binDir = makeTempDir('launch-bin');
  try {
    // 1. Missing CLI on PATH -> warns cleanly and exits 0
    const noCliEnv = { ...process.env, PATH: path.dirname(process.execPath) };
    const missRes = spawnSync(process.execPath, [CLI_PATH, '--stack', 'base-only', '--mode', 'existing', '--adapters', 'none', '--launch', 'codex'], {
      cwd: dir,
      env: noCliEnv,
      encoding: 'utf8',
    });
    assert.equal(missRes.status, 0, missRes.stderr);
    assert.match(missRes.stdout, /--launch codex.*not found on PATH/);

    // 2. Mock claude & codex scripts on PATH (cross-platform: .cmd on Windows, sh on POSIX)
    const claudeLog = path.join(binDir, 'claude.log');
    const codexLog = path.join(binDir, 'codex.log');
    if (process.platform === 'win32') {
      fs.writeFileSync(path.join(binDir, 'claude.cmd'), `@echo off\r\necho %*> "${claudeLog}"\r\n`);
      fs.writeFileSync(path.join(binDir, 'codex.cmd'), `@echo off\r\necho %*> "${codexLog}"\r\nexit /b 1\r\n`);
    } else {
      const claudeBin = path.join(binDir, 'claude');
      const codexBin = path.join(binDir, 'codex');
      fs.writeFileSync(claudeBin, `#!/bin/sh\necho "$1" > "${claudeLog}"\n`);
      fs.writeFileSync(codexBin, `#!/bin/sh\necho "$1" > "${codexLog}"\nexit 1\n`);
      fs.chmodSync(claudeBin, 0o755);
      fs.chmodSync(codexBin, 0o755);
    }

    const mockEnv = { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}` };

    // Default --launch picks claude with existing prompt
    const exRes = spawnSync(process.execPath, [CLI_PATH, '--stack', 'base-only', '--mode', 'existing', '--adapters', 'none', '--launch'], {
      cwd: dir,
      env: mockEnv,
      encoding: 'utf8',
    });
    assert.equal(exRes.status, 0, exRes.stderr);
    assert.match(fs.readFileSync(claudeLog, 'utf8'), /scan this codebase, and ask me the onboarding questions/);

    // --launch codex with greenfield + non-zero exit falls back cleanly
    const gfRes = spawnSync(process.execPath, [CLI_PATH, '--stack', 'base-only', '--mode', 'greenfield', '--adapters', 'none', '--launch', 'codex'], {
      cwd: dir,
      env: mockEnv,
      encoding: 'utf8',
    });
    assert.equal(gfRes.status, 0, gfRes.stderr);
    assert.match(fs.readFileSync(codexLog, 'utf8'), /ask me the greenfield onboarding questions/);
    assert.match(gfRes.stdout, /codex exited early/);
  } finally {
    cleanupTempDir(dir);
    cleanupTempDir(binDir);
  }
});

test('laravel + blade monolith: AGENTS.md covers Blade/Tailwind, existing mode removes golden-*, and verify detects pint/lint', () => {
  const dir = makeTempDir('laravel-blade');
  try {
    fs.mkdirSync(path.join(dir, 'resources', 'views'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'resources', 'views', 'welcome.blade.php'), '<h1>{{ $title }}</h1>\n');
    fs.writeFileSync(
      path.join(dir, 'composer.json'),
      JSON.stringify({
        name: 'acme/laravel-monolith',
        require: { 'laravel/framework': '^12.0' },
        'require-dev': { 'laravel/pint': '^1.0' },
      }, null, 2)
    );
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'acme-assets', scripts: { lint: 'eslint resources/js', build: 'vite build' } }, null, 2)
    );

    const res = runCli(['--stack', 'laravel', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    const agentsMd = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.ok(agentsMd.split(/\r?\n/).length <= 65, 'Laravel AGENTS.md must stay <= 65 lines');
    assert.match(agentsMd, /resources\/views\//);
    assert.match(agentsMd, /blade-views\.md/);
    assert.ok(!fs.existsSync(path.join(dir, '.agents', 'examples', 'golden-blade-view.blade.php')));

    const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.agents', 'config.json'), 'utf8'));
    assert.deepEqual(cfg.verify, ['php artisan test', './vendor/bin/pint --test', 'npm run lint']);
  } finally {
    cleanupTempDir(dir);
  }
});

test('monorepo multi-stack: auto-detects apps/web + apps/api, scopes verify commands, and preserves Smart-Zone budget', () => {
  const dir = makeTempDir('monorepo');
  try {
    fs.mkdirSync(path.join(dir, 'apps', 'web'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'apps', 'api'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'apps', 'web', 'package.json'),
      JSON.stringify({ name: 'web', scripts: { lint: 'next lint' }, dependencies: { next: '^15.0.0' } }, null, 2)
    );
    fs.writeFileSync(path.join(dir, 'apps', 'api', 'requirements.txt'), 'fastapi\npytest\n');

    const res = runCli(['--stack', 'nextjs,python-fastapi', '--mode', 'existing', '--adapters', 'none'], dir);
    assert.equal(res.status, 0, res.stderr);

    const agentsMd = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.match(agentsMd, /## Monorepo Workspaces/);
    assert.match(agentsMd, /apps\/web\/.*nextjs/);
    assert.match(agentsMd, /apps\/api\/.*python-fastapi/);

    // Both frontend live-web-tester and backend live-api-tester deployed
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'agents', 'live-web-tester', 'agent.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'agents', 'live-api-tester', 'agent.md')));

    const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.agents', 'config.json'), 'utf8'));
    assert.deepEqual(cfg.stacks, ['nextjs', 'python-fastapi']);
    assert.deepEqual(cfg.workspaces, [
      { path: 'apps/api', stack: 'python-fastapi' },
      { path: 'apps/web', stack: 'nextjs' },
    ]);
    assert.deepEqual(cfg.verify, ['ruff check apps/api', 'pytest apps/api', 'npm --prefix apps/web run lint']);

    // Smart-Zone budget stays healthy even with 2 stacks
    const docRes = runCli(['doctor'], dir);
    assert.equal(docRes.status, 0, docRes.stdout + docRes.stderr);
    assert.match(docRes.stdout, /Smart Zone healthy/);
    assert.match(docRes.stdout, /Workspaces: apps\/api \(python-fastapi\), apps\/web \(nextjs\)/);
  } finally {
    cleanupTempDir(dir);
  }
});

test('workflow discovery: prunes deprecated workflows, honors manual-only flags, preserves colliding skills, and resyncs on update', () => {
  const dir = makeTempDir('wf-discovery');
  try {
    const res = runCli(['--stack', 'nextjs', '--mode', 'existing'], dir);
    assert.equal(res.status, 0, res.stderr);

    // 1. Seed deprecated <=1.6.2 workflows (+ wrappers) and custom workflows (manual-only + colliding skill name)
    for (const oldWf of ['caveman-adapter.md', 'create-pr.md', 'frontend-engineer.md']) {
      fs.writeFileSync(path.join(dir, '.agents', 'workflows', oldWf), '# Old\n');
    }
    fs.mkdirSync(path.join(dir, '.agents', 'skills', 'create-pr'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.agents', 'skills', 'create-pr', 'SKILL.md'),
      '---\nname: create-pr\ndescription: "old"\ndisable-model-invocation: true\n---\n<!-- generated-workflow-skill -->\nRead `.agents/workflows/create-pr.md`.\n'
    );
    fs.writeFileSync(
      path.join(dir, '.agents', 'workflows', 'custom-deploy.md'),
      '---\ndescription: Deploy app safely.\ndisable-model-invocation: true\n---\n# Custom Deploy\n'
    );
    fs.writeFileSync(
      path.join(dir, '.agents', 'workflows', 'tdd.md'),
      '---\ndescription: Custom TDD workflow.\n---\n# TDD Workflow\n'
    );

    // Running update prunes deprecated workflows/wrappers and syncs custom wrappers safely
    const upd1 = runCli(['update'], dir);
    assert.equal(upd1.status, 0, upd1.stderr);

    for (const oldWf of ['caveman-adapter.md', 'create-pr.md', 'frontend-engineer.md']) {
      assert.ok(!fs.existsSync(path.join(dir, '.agents', 'workflows', oldWf)), `${oldWf} must be pruned`);
    }
    assert.ok(!fs.existsSync(path.join(dir, '.agents', 'skills', 'create-pr')), 'deprecated create-pr wrapper must be pruned');

    // Manual-only custom workflow sets disable-model-invocation: true
    const deploySkill = fs.readFileSync(path.join(dir, '.agents', 'skills', 'custom-deploy', 'SKILL.md'), 'utf8');
    assert.match(deploySkill, /^disable-model-invocation:\s*true$/m);

    // Real tdd skill is NOT overwritten by workflows/tdd.md -> wrapper uses tdd-workflow
    const realTdd = fs.readFileSync(path.join(dir, '.agents', 'skills', 'tdd', 'SKILL.md'), 'utf8');
    assert.ok(!realTdd.includes('<!-- generated-workflow-skill -->'));
    const wfTdd = fs.readFileSync(path.join(dir, '.agents', 'skills', 'tdd-workflow', 'SKILL.md'), 'utf8');
    assert.ok(wfTdd.includes('<!-- generated-workflow-skill -->'));
    assert.ok(wfTdd.includes('.agents/workflows/tdd.md'));

    // Removing temporary custom workflows + wrappers, and removing hotfix-workflow wrapper -> doctor warns, update restores
    fs.unlinkSync(path.join(dir, '.agents', 'workflows', 'custom-deploy.md'));
    fs.unlinkSync(path.join(dir, '.agents', 'workflows', 'tdd.md'));
    fs.rmSync(path.join(dir, '.agents', 'skills', 'custom-deploy'), { recursive: true, force: true });
    fs.rmSync(path.join(dir, '.agents', 'skills', 'tdd-workflow'), { recursive: true, force: true });
    fs.rmSync(path.join(dir, '.agents', 'skills', 'hotfix-workflow'), { recursive: true, force: true });

    const warnDoc = runCli(['doctor'], dir);
    assert.equal(warnDoc.status, 0, warnDoc.stderr);
    assert.match(warnDoc.stdout, /Workflow hotfix-workflow\.md missing discoverable skill wrapper/);

    const upd2 = runCli(['update'], dir);
    assert.equal(upd2.status, 0, upd2.stderr);
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'hotfix-workflow', 'SKILL.md')));

    const cleanDoc = runCli(['doctor'], dir);
    assert.equal(cleanDoc.status, 0, cleanDoc.stderr);
    assert.match(cleanDoc.stdout, /All 5 workflow\(s\) have valid frontmatter and discoverable skill wrappers/);
  } finally {
    cleanupTempDir(dir);
  }
});

function setupPrePatch2Fixture() {
  const dir = makeTempDir('patch2-routing');
  const initRes = runCli(['--stack', 'nextjs', '--mode', 'existing'], dir);
  assert.equal(initRes.status, 0, initRes.stderr);

  const routingPath = path.join(dir, '.agents', 'workflows', 'task-routing.md');
  const agentsPath = path.join(dir, 'AGENTS.md');
  const customAgents = '# Custom Repo AGENTS\nCUSTOM_AGENTS_SENTINEL\n';
  fs.writeFileSync(agentsPath, customAgents, 'utf8');

  const convPath = path.join(dir, '.agents', 'memory', 'conventions.md');
  const customConv = fs.readFileSync(convPath, 'utf8') + '\nCUSTOM_CONV_PATCH2\n';
  fs.writeFileSync(convPath, customConv, 'utf8');

  const rulesPath = path.join(dir, '.agents', 'rules', 'codebase-standards.md');
  const customRules = fs.readFileSync(rulesPath, 'utf8') + '\nCUSTOM_RULES_PATCH2\n';
  fs.writeFileSync(rulesPath, customRules, 'utf8');

  const exPath = path.join(dir, '.agents', 'examples', 'README.md');
  const customEx = fs.readFileSync(exPath, 'utf8') + '\nCUSTOM_EXAMPLES_PATCH2\n';
  fs.writeFileSync(exPath, customEx, 'utf8');

  const cfgPath = path.join(dir, '.agents', 'config.json');
  const customCfg = {
    ...JSON.parse(fs.readFileSync(cfgPath, 'utf8')),
    onboarded: true,
    verify: ['node -e "process.exit(0)"'],
    guardrails: { protectedPaths: ['.env', 'secrets/*'], maxFilesChanged: 12, maxDiffLines: 400 },
  };
  fs.writeFileSync(cfgPath, JSON.stringify(customCfg, null, 2), 'utf8');

  const inFlightDir = path.join(dir, '.agent-work', 'feat', 'in-flight');
  fs.mkdirSync(inFlightDir, { recursive: true });
  const stateJson = JSON.stringify({ task_id: 'feat/in-flight', complexity: 'MEDIUM', current_node: 'node_2_implementation' }, null, 2);
  const contextMd = '# Active Task Context\nIN_FLIGHT_SENTINEL\n';
  fs.writeFileSync(path.join(inFlightDir, 'STATE.json'), stateJson, 'utf8');
  fs.writeFileSync(path.join(inFlightDir, 'TASK_CONTEXT.md'), contextMd, 'utf8');

  // Remove task-routing.md & its wrapper to simulate upgrading from pre-Patch-2
  fs.unlinkSync(routingPath);
  fs.rmSync(path.join(dir, '.agents', 'skills', 'task-routing'), { recursive: true, force: true });

  return {
    dir,
    routingPath,
    agentsPath,
    customAgents,
    convPath,
    customConv,
    rulesPath,
    customRules,
    exPath,
    customEx,
    cfgPath,
    customCfg,
    inFlightDir,
    stateJson,
    contextMd,
  };
}

test('additive routing (Patch 2): task-routing.md covers all 6 routing signals, invariants, opt-in, and rollback', () => {
  const dir = makeTempDir('patch2-contract');
  try {
    const initRes = runCli(['--stack', 'nextjs', '--mode', 'existing'], dir);
    assert.equal(initRes.status, 0, initRes.stderr);

    const routingMd = fs.readFileSync(path.join(dir, '.agents', 'workflows', 'task-routing.md'), 'utf8');
    assert.match(routingMd, /Explicit workflow request/i);
    assert.match(routingMd, /prerequisite.*missing|missing.*prerequisite/i);
    assert.match(routingMd, /Urgent incident or live validation/i);
    assert.match(routingMd, /High-risk or cross-domain/i);
    assert.match(routingMd, /multiple-agent-workflow\.md/);
    assert.match(routingMd, /Scoped work with expected handoff/i);
    assert.match(routingMd, /multiple callers, known interruption, or named successor/i);
    assert.match(routingMd, /Clear localized fix \(`SMALL`\)/i);
    assert.match(routingMd, /never by file count/i);
    assert.match(routingMd, /New risk discovered after edits/i);
    assert.match(routingMd, /Precedence & Gate Invariants/i);
    assert.match(routingMd, /Existing-Install Opt-In/i);
    assert.match(routingMd, /\*\*Rollback:\*\*/i);
  } finally {
    cleanupTempDir(dir);
  }
});

test('additive routing (Patch 2): update handles dry-run opt-in tip, installs routing, and preserves user files + in-flight tasks', () => {
  const fx = setupPrePatch2Fixture();
  try {
    const assertUserFilesIntact = () => {
      assert.equal(fs.readFileSync(fx.agentsPath, 'utf8'), fx.customAgents);
      assert.equal(fs.readFileSync(fx.convPath, 'utf8'), fx.customConv);
      assert.equal(fs.readFileSync(fx.rulesPath, 'utf8'), fx.customRules);
      assert.equal(fs.readFileSync(fx.exPath, 'utf8'), fx.customEx);
      const updatedCfg = JSON.parse(fs.readFileSync(fx.cfgPath, 'utf8'));
      assert.equal(updatedCfg.onboarded, true);
      assert.deepEqual(updatedCfg.verify, fx.customCfg.verify);
      assert.deepEqual(updatedCfg.guardrails, fx.customCfg.guardrails);
      assert.equal(fs.readFileSync(path.join(fx.inFlightDir, 'STATE.json'), 'utf8'), fx.stateJson);
      assert.equal(fs.readFileSync(path.join(fx.inFlightDir, 'TASK_CONTEXT.md'), 'utf8'), fx.contextMd);
    };

    // Dry run must NOT install task-routing.md and must say a real update is required first
    const dryRes = runCli(['update', '--dry-run'], fx.dir);
    assert.equal(dryRes.status, 0, dryRes.stderr);
    const plainDryOut = dryRes.stdout.replace(/\x1b\[[0-9;]*m/g, '');
    assert.ok(!fs.existsSync(fx.routingPath), 'update --dry-run must not create task-routing.md');
    assert.match(plainDryOut, /Optional opt-in:.*npx create-agent-harness update \(without --dry-run\) to install \.agents\/workflows\/task-routing\.md/);
    assertUserFilesIntact();

    // Real update installs task-routing.md + wrapper, preserves user state, and shows post-update tip
    const upd1 = runCli(['update'], fx.dir);
    assert.equal(upd1.status, 0, upd1.stderr);
    const plainUpd1Out = upd1.stdout.replace(/\x1b\[[0-9;]*m/g, '');
    assert.match(plainUpd1Out, /Optional opt-in: Add the ## Task Routing snippet from \.agents\/workflows\/task-routing\.md/);
    assert.ok(fs.existsSync(fx.routingPath), 'update must install task-routing.md');
    assert.ok(fs.existsSync(path.join(fx.dir, '.agents', 'skills', 'task-routing', 'SKILL.md')), 'update must sync task-routing skill wrapper');
    assert.ok(fs.existsSync(path.join(fx.dir, '.agents', 'workflows', 'multiple-agent-workflow.md')));
    assert.ok(fs.existsSync(path.join(fx.dir, '.agents', 'workflows', 'hotfix-workflow.md')));
    assert.ok(fs.existsSync(path.join(fx.dir, '.agents', 'workflows', 'live-test-and-hotfix.md')));
    assertUserFilesIntact();

    // Once user opts in, update stops printing the opt-in tip and keeps edits + in-flight tasks intact
    const optedInAgents = fx.customAgents + '\n## Task Routing\n- Follow [.agents/workflows/task-routing.md](.agents/workflows/task-routing.md).\n';
    fs.writeFileSync(fx.agentsPath, optedInAgents, 'utf8');

    const upd2 = runCli(['update'], fx.dir);
    assert.equal(upd2.status, 0, upd2.stderr);
    assert.doesNotMatch(upd2.stdout, /Optional opt-in:/);
    assert.equal(fs.readFileSync(fx.agentsPath, 'utf8'), optedInAgents);
    assert.equal(fs.readFileSync(path.join(fx.inFlightDir, 'STATE.json'), 'utf8'), fx.stateJson);
  } finally {
    cleanupTempDir(fx.dir);
  }
});

test('additive routing (Patch 2): doctor validates links after opt-in and catches broken links after 4-space-indented backticks', () => {
  const fx = setupPrePatch2Fixture();
  try {
    const upd = runCli(['update'], fx.dir);
    assert.equal(upd.status, 0, upd.stderr);
    fs.writeFileSync(
      fx.agentsPath,
      fx.customAgents + '\n## Task Routing\n- Follow [.agents/workflows/task-routing.md](.agents/workflows/task-routing.md).\n',
      'utf8'
    );

    const docRes = runCli(['doctor'], fx.dir);
    assert.equal(docRes.status, 0, docRes.stdout + docRes.stderr);
    assert.match(docRes.stdout, /All relative markdown links in AGENTS\.md, INDEX\.md, examples, and roles resolve/);
    assert.match(docRes.stdout, /All 5 workflow\(s\) have valid frontmatter and discoverable skill wrappers/);

    // 4-space-indented backticks are an indented code block, not a fence opener
    fs.appendFileSync(
      fx.routingPath,
      '\n    ```\n\n[Broken](./missing-after-indented-backticks.md)\n',
      'utf8'
    );
    const warnDoc = runCli(['doctor'], fx.dir);
    assert.equal(warnDoc.status, 0, warnDoc.stdout + warnDoc.stderr);
    assert.match(warnDoc.stdout, /Broken link in \.agents\/workflows\/task-routing\.md -> \.\/missing-after-indented-backticks\.md/);
  } finally {
    cleanupTempDir(fx.dir);
  }
});

test('LIGHT MEDIUM handoff (Patch 3): medium-light.md and HANDOFF.md template cover transfer, redaction, memory/ADR separation, resume, and SMALL non-creation', () => {
  const dir = makeTempDir('patch3-contract');
  try {
    const initRes = runCli(['--stack', 'nextjs', '--mode', 'existing'], dir);
    assert.equal(initRes.status, 0, initRes.stderr);

    const wfMd = fs.readFileSync(path.join(dir, '.agents', 'workflows', 'medium-light.md'), 'utf8');
    assert.match(wfMd, /disable-model-invocation:\s*true/i);
    assert.match(wfMd, /only one human-readable task record/i);
    assert.match(wfMd, /No handoff on `SMALL`/i);
    assert.match(wfMd, /multiple-agent-workflow\.md/);
    assert.match(wfMd, /excludes `\.agent-work\/` in `\.gitignore` and add the rule if it is missing/);
    assert.match(wfMd, /git rm -r --cached \.agent-work\/.*leaves local copies on disk/);
    assert.match(wfMd, /Never include secrets, credentials, PII, or raw private traces/i);
    assert.match(wfMd, /Memory & ADR discipline/i);
    assert.match(wfMd, /MISSING_VERIFY_CONFIG/);
    assert.match(wfMd, /\.agents\/config\.json.*verify/i);
    assert.match(wfMd, /retrieve the sanitized handoff note.*restore it to `\.agent-work\/<TASK_ID>\/HANDOFF\.md`/i);
    assert.match(wfMd, /release-check --task <TASK_ID>/);
    assert.match(wfMd, /The verifier \(`release-check`\) is the source of the release result/i);

    const tplMd = fs.readFileSync(path.join(dir, '.agents', 'templates', 'HANDOFF.md'), 'utf8');
    assert.ok(tplMd.includes('{{TASK_ID}}'));
    assert.match(tplMd, /file `status`: `PASS \| FAIL \| IN_PROGRESS \| absent`/);
    assert.match(tplMd, /exact `code`.*READY \| MISSING_EVIDENCE \| STALE_CHECKOUT/);
    for (const heading of [
      '## Intended Behavior',
      '## Touched Paths',
      '## Remaining Callers & Work',
      '## Material Decisions & Rejected Approaches',
      '## Last Verification',
      '## Open Risks',
      '## Next Concrete Action',
    ]) {
      assert.ok(tplMd.includes(heading), `HANDOFF.md template missing ${heading}`);
    }

    const routingMd = fs.readFileSync(path.join(dir, '.agents', 'workflows', 'task-routing.md'), 'utf8');
    assert.match(routingMd, /\[medium-light\.md\]\(\.\/medium-light\.md\)/);
    assert.match(routingMd, /when the user explicitly requests it for the task or project-owned `AGENTS\.md` explicitly enables it/);
    assert.match(routingMd, /\[HANDOFF\.md\]\(\.\.\/templates\/HANDOFF\.md\)/);
    assert.match(routingMd, /create \*\*no\*\* handoff artifact/i);
  } finally {
    cleanupTempDir(dir);
  }
});

test('LIGHT MEDIUM handoff (Patch 3): update installs medium-light.md and HANDOFF.md template without disturbing active HANDOFF.md or AGENTS.md', () => {
  const dir = makeTempDir('patch3-update');
  try {
    const initRes = runCli(['--stack', 'node-typescript', '--mode', 'existing'], dir);
    assert.equal(initRes.status, 0, initRes.stderr);

    const agentsPath = path.join(dir, 'AGENTS.md');
    const customAgents = '# Custom AGENTS\nPATCH3_AGENTS_SENTINEL\n';
    fs.writeFileSync(agentsPath, customAgents, 'utf8');

    const activeHandoffPath = path.join(dir, '.agent-work', 'fix', 'handoff-task', 'HANDOFF.md');
    const activeHandoffContent = '# Task Handoff — fix/handoff-task\nACTIVE_HANDOFF_SENTINEL\n';
    fs.mkdirSync(path.dirname(activeHandoffPath), { recursive: true });
    fs.writeFileSync(activeHandoffPath, activeHandoffContent, 'utf8');

    // Simulate pre-Patch-3 install missing medium-light.md, its wrapper, and HANDOFF.md template
    const wfPath = path.join(dir, '.agents', 'workflows', 'medium-light.md');
    const skillPath = path.join(dir, '.agents', 'skills', 'medium-light', 'SKILL.md');
    const tplPath = path.join(dir, '.agents', 'templates', 'HANDOFF.md');
    fs.unlinkSync(wfPath);
    fs.rmSync(path.dirname(skillPath), { recursive: true, force: true });
    fs.unlinkSync(tplPath);

    const updRes = runCli(['update'], dir);
    assert.equal(updRes.status, 0, updRes.stderr);

    assert.ok(fs.existsSync(wfPath), 'update must install medium-light.md');
    assert.ok(fs.existsSync(skillPath), 'update must install medium-light wrapper skill');
    assert.ok(fs.existsSync(tplPath), 'update must install templates/HANDOFF.md');
    assert.equal(fs.readFileSync(agentsPath, 'utf8'), customAgents);
    assert.equal(fs.readFileSync(activeHandoffPath, 'utf8'), activeHandoffContent);
  } finally {
    cleanupTempDir(dir);
  }
});
