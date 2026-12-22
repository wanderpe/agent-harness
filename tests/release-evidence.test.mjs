import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'cli.js');
const isWindows = process.platform === 'win32';
const releaseEvidence = require('../bin/lib/release-evidence.js');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `agent-harness-re-${prefix}-`));
}

function cleanupTempDir(dir) {
  if (!dir || !fs.existsSync(dir)) return;
  for (const rel of ['.claude/skills', '.cursor/skills', '.agent-work']) {
    const p = path.join(dir, rel);
    try {
      if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p);
    } catch {
      // ignore
    }
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
}

function git(args, cwd) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
  return res.stdout;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function runCli(args, cwd, cliPath = CLI_PATH) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function parseJsonStdout(res) {
  try {
    return JSON.parse(res.stdout);
  } catch (err) {
    assert.fail(`Expected JSON stdout, got error ${err.message}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
  }
}

function setupRepo(options = {}) {
  const {
    verify = ['node -e "process.exit(0)"'],
    guardrails = { protectedPaths: ['.env', '*.pem', '*.key'], maxFilesChanged: 25, maxDiffLines: 1000 },
    commit = true,
  } = options;

  const dir = makeTempDir('fixture');
  git(['init', '-q'], dir);
  git(['config', 'user.email', 'ci@example.com'], dir);
  git(['config', 'user.name', 'CI'], dir);

  fs.writeFileSync(path.join(dir, '.gitignore'), '.agent-work/\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'src.js'), 'export const value = 1;\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'helper.js'), 'export const helper = () => 1;\n', 'utf8');
  fs.mkdirSync(path.join(dir, '.agents'), { recursive: true });
  writeConfig(dir, { verify, guardrails });

  if (commit) {
    git(['add', '.'], dir);
    git(['commit', '-q', '-m', 'initial'], dir);
  }
  return dir;
}

function writeConfig(dir, overrides = {}) {
  const configPath = path.join(dir, '.agents', 'config.json');
  const existing = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {
    version: '1.6.3',
    stack: 'node-typescript',
    standardsMode: 'existing',
    onboarded: true,
    adapters: [],
  };
  const next = { ...existing, ...overrides };
  fs.writeFileSync(configPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

function readEvidence(dir, taskId) {
  return JSON.parse(
    fs.readFileSync(path.join(dir, '.agent-work', ...taskId.split('/'), releaseEvidence.EVIDENCE_FILENAME), 'utf8')
  );
}

function writeEvidence(dir, taskId, obj) {
  const p = path.join(dir, '.agent-work', ...taskId.split('/'), releaseEvidence.EVIDENCE_FILENAME);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) + '\n', 'utf8');
  return p;
}

function snapshotTree(dir) {
  const entries = {};
  const walk = (cur) => {
    for (const name of fs.readdirSync(cur).sort()) {
      const full = path.join(cur, name);
      const rel = path.relative(dir, full).replace(/\\/g, '/');
      if (rel === '.git' || rel.startsWith('.git/objects/')) continue;
      const st = fs.lstatSync(full);
      if (st.isDirectory()) {
        entries[rel] = { type: 'dir' };
        walk(full);
      } else if (st.isFile()) {
        entries[rel] = { type: 'file', sha256: sha256File(full) };
      } else if (st.isSymbolicLink()) {
        entries[rel] = { type: 'symlink', target: fs.readlinkSync(full) };
      }
    }
  };
  walk(dir);
  return entries;
}

function getDeadPid() {
  const child = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8' });
  assert.ok(Number.isInteger(child.pid) && child.pid > 0);
  // Confirm process no longer exists
  try {
    process.kill(child.pid, 0);
    return 99999999;
  } catch (err) {
    if (err && err.code === 'ESRCH') return child.pid;
    return 99999999;
  }
}

test('fresh verify --record-qa passes release-check (text and --json) without mutating repo or .git/index', () => {
  const dir = setupRepo();
  try {
    // Plain verify still works as before
    const plainVerify = runCli(['verify'], dir);
    assert.equal(plainVerify.status, 0, plainVerify.stdout + plainVerify.stderr);
    assert.match(plainVerify.stdout, /ALL 1 VERIFICATION CHECKS PASSED/);
    assert.equal(fs.existsSync(path.join(dir, '.agent-work')), false);

    // Record QA using --task <id>
    const rec = runCli(['verify', '--record-qa', '--task', 'fix/my-bug'], dir);
    assert.equal(rec.status, 0, rec.stdout + rec.stderr);
    const plainRecStdout = rec.stdout.replace(/\x1b\[[0-9;]*m/g, '');
    assert.match(plainRecStdout, /Recorded QA evidence: \.agent-work\/fix\/my-bug\/QA_EVIDENCE\.json/);

    const evidence = readEvidence(dir, 'fix/my-bug');
    assert.equal(evidence.schemaVersion, 1);
    assert.equal(evidence.taskId, 'fix/my-bug');
    assert.equal(evidence.status, 'PASS');
    assert.equal(evidence.guardrails.status, 'PASS');
    assert.equal(evidence.checks.length, 1);
    assert.equal(evidence.checks[0].status, 'PASS');
    assert.equal(evidence.checks[0].exitCode, 0);

    // Lock must be cleaned up after completion
    const lockPath = path.join(dir, '.agent-work', 'fix', 'my-bug', releaseEvidence.LOCK_FILENAME);
    assert.equal(fs.existsSync(lockPath), false);

    // Capture full tree + .git/index bytes before release-check
    const indexPath = path.join(dir, '.git', 'index');
    const indexHashBefore = sha256File(indexPath);
    const treeBefore = snapshotTree(dir);

    const checkText = runCli(['release-check', '--task', 'fix/my-bug'], dir);
    assert.equal(checkText.status, 0, checkText.stdout + checkText.stderr);
    assert.match(checkText.stdout, /RELEASE READY/);

    const checkJsonRes = runCli(['release-check', '--task=fix/my-bug', '--json'], dir);
    assert.equal(checkJsonRes.status, 0, checkJsonRes.stdout + checkJsonRes.stderr);
    const checkJson = parseJsonStdout(checkJsonRes);
    assert.equal(checkJson.ready, true);
    assert.equal(checkJson.code, 'READY');
    assert.equal(checkJson.taskId, 'fix/my-bug');
    assert.equal(checkJson.checksCount, 1);

    assert.equal(sha256File(indexPath), indexHashBefore);
    assert.deepEqual(snapshotTree(dir), treeBefore);
  } finally {
    cleanupTempDir(dir);
  }
});

test('missing evidence, malformed JSON, unsupported schema, task mismatch, unsafe IDs, and bad CLI flags are blocked', () => {
  const dir = setupRepo();
  try {
    // Missing evidence must NOT create .agent-work/
    const missingRes = runCli(['release-check', '--task', 'fix/missing', '--json'], dir);
    assert.equal(missingRes.status, 1);
    const missing = parseJsonStdout(missingRes);
    assert.equal(missing.ready, false);
    assert.equal(missing.code, 'MISSING_EVIDENCE');
    assert.equal(fs.existsSync(path.join(dir, '.agent-work')), false);

    // Invalid CLI flags
    const noTask = runCli(['verify', '--record-qa', '--json'], dir);
    assert.equal(noTask.status, 1);
    assert.equal(parseJsonStdout(noTask).code, 'INVALID_ARGS');

    const taskWithoutRecord = runCli(['verify', '--task', 'fix/a', '--json'], dir);
    assert.equal(taskWithoutRecord.status, 1);
    assert.equal(parseJsonStdout(taskWithoutRecord).code, 'INVALID_ARGS');

    const badTimeout = runCli(['verify', '--timeout', '0', '--json'], dir);
    assert.equal(badTimeout.status, 1);
    assert.equal(parseJsonStdout(badTimeout).code, 'INVALID_ARGS');

    const badTimeoutStr = runCli(['verify', '--timeout', 'abc', '--json'], dir);
    assert.equal(badTimeoutStr.status, 1);
    assert.equal(parseJsonStdout(badTimeoutStr).code, 'INVALID_ARGS');

    const missingReleaseTask = runCli(['release-check', '--json'], dir);
    assert.equal(missingReleaseTask.status, 1);
    assert.equal(parseJsonStdout(missingReleaseTask).code, 'INVALID_ARGS');

    // Unsafe task IDs
    for (const badId of ['../escape', 'a\\b', 'CON', 'aux.txt', '/abs', 'trail/', 'seg.', 'a..b/../../x', 'has space']) {
      const res = runCli(['release-check', '--task', badId, '--json'], dir);
      assert.equal(res.status, 1, `Expected ${badId} to fail`);
      const body = parseJsonStdout(res);
      assert.equal(body.ready, false);
      assert.equal(body.code, 'INVALID_TASK_ID', `Unexpected code for ${badId}: ${body.code}`);
    }

    // Record valid evidence once, then mutate it for schema/mismatch/malformed checks
    const rec = runCli(['verify', '--record-qa', '--task=fix/base', '--json'], dir);
    assert.equal(rec.status, 0, rec.stdout);
    const valid = readEvidence(dir, 'fix/base');

    writeEvidence(dir, 'fix/malformed', '{not valid json');
    const malformed = parseJsonStdout(runCli(['release-check', '--task', 'fix/malformed', '--json'], dir));
    assert.equal(malformed.ready, false);
    assert.equal(malformed.code, 'MALFORMED_EVIDENCE');

    writeEvidence(dir, 'fix/bad-schema', { ...valid, taskId: 'fix/bad-schema', schemaVersion: 99 });
    const badSchema = parseJsonStdout(runCli(['release-check', '--task', 'fix/bad-schema', '--json'], dir));
    assert.equal(badSchema.ready, false);
    assert.equal(badSchema.code, 'UNSUPPORTED_SCHEMA');

    writeEvidence(dir, 'fix/wrong-task', { ...valid, taskId: 'fix/other-task' });
    const mismatch = parseJsonStdout(runCli(['release-check', '--task', 'fix/wrong-task', '--json'], dir));
    assert.equal(mismatch.ready, false);
    assert.equal(mismatch.code, 'TASK_MISMATCH');

    // Linked .agent-work/ must be rejected, including Windows junctions.
    const symlinkTarget = makeTempDir('outside');
    const agentWorkPath = path.join(dir, '.agent-work');
    const backupPath = path.join(dir, '.agent-work-backup');
    try {
      fs.renameSync(agentWorkPath, backupPath);
      try {
        fs.symlinkSync(symlinkTarget, agentWorkPath, isWindows ? 'junction' : 'dir');
        const symCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/base', '--json'], dir));
        assert.equal(symCheck.ready, false);
        assert.equal(symCheck.code, 'INVALID_TASK_ID');
      } finally {
        fs.rmSync(agentWorkPath, { force: true });
        fs.renameSync(backupPath, agentWorkPath);
      }
    } finally {
      cleanupTempDir(symlinkTarget);
    }
  } finally {
    cleanupTempDir(dir);
  }
});

test('staleness detection covers worktree, untracked, delete, rename, staged, HEAD, and config changes; HANDOFF.md is ignored', () => {
  const dir = setupRepo();
  try {
    const taskId = 'fix/stale';
    const record = () => {
      const r = runCli(['verify', '--record-qa', '--task', taskId, '--json'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
    };
    const check = () => {
      const r = runCli(['release-check', '--task', taskId, '--json'], dir);
      return { status: r.status, body: parseJsonStdout(r) };
    };

    // 1. Fresh pass + HANDOFF.md edits do NOT invalidate
    record();
    const handoffPath = path.join(dir, '.agent-work', 'fix', 'stale', 'HANDOFF.md');
    fs.writeFileSync(handoffPath, '# Handoff\nEverything passed.\n', 'utf8');
    let c = check();
    assert.equal(c.status, 0);
    assert.equal(c.body.code, 'READY');

    // 2. Unstaged source edit
    fs.writeFileSync(path.join(dir, 'src.js'), 'export const value = 2;\n', 'utf8');
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');

    // Re-verify, then add untracked test file
    record();
    fs.writeFileSync(path.join(dir, 'new.test.js'), 'export const t = true;\n', 'utf8');
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');

    // Re-verify, then delete a tracked file
    record();
    fs.unlinkSync(path.join(dir, 'helper.js'));
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');

    // Restore helper, re-verify, then git mv rename
    git(['checkout', '--', 'helper.js'], dir);
    record();
    git(['mv', 'helper.js', 'helper-renamed.js'], dir);
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');

    // Re-verify, then stage an edit (git add)
    record();
    fs.writeFileSync(path.join(dir, 'src.js'), 'export const value = 3;\n', 'utf8');
    record();
    git(['add', 'src.js'], dir);
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');

    // Re-verify, then git rm --cached
    record();
    git(['rm', '--cached', '-q', 'src.js'], dir);
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');

    // Re-stage & commit (HEAD advance)
    git(['add', 'src.js'], dir);
    record();
    git(['commit', '-q', '-m', 'advance head'], dir);
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_HEAD');

    // Config verify change
    record();
    writeConfig(dir, { verify: ['node -e "process.exit(0)"', 'node -e "1"'] });
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'CONFIG_CHANGED');

    // Config guardrails change
    record();
    writeConfig(dir, {
      verify: ['node -e "process.exit(0)"', 'node -e "1"'],
      guardrails: { protectedPaths: ['.env', '*.key', '*.pem', 'secrets/*'], maxFilesChanged: 25, maxDiffLines: 1000 },
    });
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'CONFIG_CHANGED');

    // HANDOFF.md cannot promote missing QA
    const noQaTask = 'fix/handoff-only';
    const noQaHandoff = path.join(dir, '.agent-work', 'fix', 'handoff-only', 'HANDOFF.md');
    fs.mkdirSync(path.dirname(noQaHandoff), { recursive: true });
    fs.writeFileSync(noQaHandoff, '# QA PASS\nTrust me.\n', 'utf8');
    const missingCheck = parseJsonStdout(runCli(['release-check', '--task', noQaTask, '--json'], dir));
    assert.equal(missingCheck.ready, false);
    assert.equal(missingCheck.code, 'MISSING_EVIDENCE');
  } finally {
    cleanupTempDir(dir);
  }
});

test('captureCheckoutPatch includes untracked files without mutating .git/index or invalidating fresh QA', () => {
  const dir = setupRepo();
  try {
    const newTestRel = 'regression.test.js';
    const newTestContent = 'export const added = "captured";\n';
    fs.writeFileSync(path.join(dir, newTestRel), newTestContent, 'utf8');

    const rec = runCli(['verify', '--record-qa', '--task', 'fix/patch-capture', '--json'], dir);
    assert.equal(rec.status, 0, rec.stdout + rec.stderr);

    const indexPath = path.join(dir, '.git', 'index');
    const indexBytesBefore = fs.readFileSync(indexPath);
    const indexMtimeBefore = fs.statSync(indexPath).mtimeMs;

    const patchRes = releaseEvidence.captureCheckoutPatch(dir);
    assert.equal(patchRes.ok, true, patchRes.message);
    assert.ok(patchRes.untrackedIncluded.includes(newTestRel), 'Expected untracked file in untrackedIncluded');
    assert.match(patchRes.patch, /regression\.test\.js/);
    assert.match(patchRes.patch, /\+export const added = "captured";/);
    assert.doesNotMatch(patchRes.patch, /\.agent-work\//);

    const indexBytesAfter = fs.readFileSync(indexPath);
    const indexMtimeAfter = fs.statSync(indexPath).mtimeMs;
    assert.equal(Buffer.compare(indexBytesBefore, indexBytesAfter), 0, '.git/index bytes must not change');
    assert.equal(indexMtimeAfter, indexMtimeBefore, '.git/index mtime must not change');

    const checkRes = runCli(['release-check', '--task', 'fix/patch-capture', '--json'], dir);
    assert.equal(checkRes.status, 0, checkRes.stdout + checkRes.stderr);
    const body = parseJsonStdout(checkRes);
    assert.equal(body.ready, true);
    assert.equal(body.code, 'READY');
  } finally {
    cleanupTempDir(dir);
  }
});

test('failure and negative control cases block release-check with specific codes', () => {
  const dir = setupRepo();
  try {
    // 1. Empty config.verify: plain verify allows it (exit 0), --record-qa blocks (MISSING_VERIFY_CONFIG)
    writeConfig(dir, { verify: [] });
    const plainEmpty = runCli(['verify'], dir);
    assert.equal(plainEmpty.status, 0, plainEmpty.stdout + plainEmpty.stderr);
    assert.match(plainEmpty.stdout, /No verify commands configured/);

    const recEmpty = runCli(['verify', '--record-qa', '--task', 'fix/empty', '--json'], dir);
    assert.equal(recEmpty.status, 1);
    assert.equal(parseJsonStdout(recEmpty).code, 'MISSING_VERIFY_CONFIG');

    // 2. Passing run followed by failing run overwrites PASS with FAIL
    writeConfig(dir, { verify: ['node -e "process.exit(0)"'] });
    const passFirst = runCli(['verify', '--record-qa', '--task', 'fix/overwrite', '--json'], dir);
    assert.equal(passFirst.status, 0, passFirst.stdout);
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', 'fix/overwrite', '--json'], dir)).ready, true);

    writeConfig(dir, { verify: ['node -e "process.exit(3)"'] });
    const failSecond = runCli(['verify', '--record-qa', '--task', 'fix/overwrite', '--json'], dir);
    assert.equal(failSecond.status, 3);
    const failJson = parseJsonStdout(failSecond);
    assert.equal(failJson.ok, false);
    assert.equal(failJson.code, 'CHECK_FAILED');

    const afterFail = parseJsonStdout(runCli(['release-check', '--task', 'fix/overwrite', '--json'], dir));
    assert.equal(afterFail.ready, false);
    assert.equal(afterFail.code, 'VERIFICATION_FAILED');
    assert.equal(afterFail.failureCode, 'CHECK_FAILED');

    // 3. Guardrail failure (protected path modified) records FAIL and blocks
    writeConfig(dir, { verify: ['node -e "process.exit(0)"'] });
    fs.writeFileSync(path.join(dir, '.env'), 'SECRET=1\n', 'utf8');
    const guardFail = runCli(['verify', '--record-qa', '--task', 'fix/guard', '--json'], dir);
    assert.equal(guardFail.status, 1);
    assert.equal(parseJsonStdout(guardFail).code, 'PROTECTED_PATH_MODIFIED');

    const guardCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/guard', '--json'], dir));
    assert.equal(guardCheck.ready, false);
    assert.equal(guardCheck.code, 'VERIFICATION_FAILED');
    assert.equal(guardCheck.failureCode, 'PROTECTED_PATH_MODIFIED');
    fs.unlinkSync(path.join(dir, '.env'));

    // Protected path rename check (from protected file to non-protected name)
    fs.writeFileSync(path.join(dir, 'app.key'), 'key\n', 'utf8');
    git(['add', 'app.key'], dir);
    git(['commit', '-q', '-m', 'add key'], dir);
    git(['mv', 'app.key', 'app.txt'], dir);
    const guardRename = runCli(['verify', '--record-qa', '--task', 'fix/guard-rename', '--json'], dir);
    assert.equal(guardRename.status, 1);
    assert.equal(parseJsonStdout(guardRename).code, 'PROTECTED_PATH_MODIFIED');
    git(['mv', 'app.txt', 'app.key'], dir);

    // 4. Unit checks for evaluateCommandOutcome (negative exit codes, signals, ETIMEDOUT)
    assert.equal(releaseEvidence.evaluateCommandOutcome({ status: -1, signal: null, error: null }).passed, false);
    assert.equal(releaseEvidence.evaluateCommandOutcome({ status: -1073741510, signal: null, error: null }).passed, false);
    assert.equal(releaseEvidence.evaluateCommandOutcome({ status: 0, signal: 'SIGTERM', error: null }).passed, false);
    const timedOutOutcome = releaseEvidence.evaluateCommandOutcome({
      status: null,
      signal: 'SIGTERM',
      error: Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }),
    });
    assert.equal(timedOutOutcome.passed, false);
    assert.equal(timedOutOutcome.timedOut, true);
    assert.equal(timedOutOutcome.status, 'TIMEOUT');
    assert.equal(releaseEvidence.normalizeProcessExitCode(-1), 1);
    assert.equal(releaseEvidence.normalizeProcessExitCode(-1073741510), 1);
    assert.equal(releaseEvidence.normalizeProcessExitCode(0), 1);
    assert.equal(releaseEvidence.normalizeProcessExitCode(2), 2);

    // Use a shell built-in so a timed-out shell cannot leave a child holding the fixture open.
    const slowCheck = isWindows ? 'for /L %i in (1,1,2147483647) do @rem' : 'while :; do :; done';
    writeConfig(dir, { verify: [slowCheck] });
    const timeoutRes = runCli(['verify', '--record-qa', '--task', 'fix/timeout', '--timeout', '150', '--json'], dir);
    assert.equal(timeoutRes.status, 1);
    const timeoutJson = parseJsonStdout(timeoutRes);
    assert.equal(timeoutJson.ok, false);
    assert.equal(timeoutJson.code, 'CHECK_TIMEOUT');
    assert.equal(timeoutJson.checks[0].timedOut, true);

    const timeoutCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/timeout', '--json'], dir));
    assert.equal(timeoutCheck.ready, false);
    assert.equal(timeoutCheck.code, 'VERIFICATION_FAILED');
    assert.equal(timeoutCheck.failureCode, 'CHECK_TIMEOUT');

    // 6. Verify command mutating a repo file fails with CHECKOUT_MUTATED_DURING_VERIFY
    writeConfig(dir, {
      verify: [`node -e "require('fs').writeFileSync('src.js', 'mutated\\n')"`],
    });
    const mutateRes = runCli(['verify', '--record-qa', '--task', 'fix/mutate', '--json'], dir);
    assert.equal(mutateRes.status, 1);
    assert.equal(parseJsonStdout(mutateRes).code, 'CHECKOUT_MUTATED_DURING_VERIFY');

    const mutateCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/mutate', '--json'], dir));
    assert.equal(mutateCheck.ready, false);
    assert.equal(mutateCheck.code, 'VERIFICATION_FAILED');
    assert.equal(mutateCheck.failureCode, 'CHECKOUT_MUTATED_DURING_VERIFY');
  } finally {
    cleanupTempDir(dir);
  }
});

test('concurrency locks and interrupted IN_PROGRESS evidence fail closed and recover safely', () => {
  const dir = setupRepo();
  try {
    // 1. Live PID lock blocks both verify --record-qa and release-check without deleting the lock
    const activeTask = 'fix/active-lock';
    const activeLockPath = path.join(dir, '.agent-work', 'fix', 'active-lock', releaseEvidence.LOCK_FILENAME);
    fs.mkdirSync(path.dirname(activeLockPath), { recursive: true });
    fs.writeFileSync(activeLockPath, JSON.stringify({
      pid: process.pid,
      host: os.hostname(),
      taskId: activeTask,
      attemptId: 'live-attempt',
      startedAt: new Date().toISOString(),
    }) + '\n', 'utf8');

    const blockedVerify = runCli(['verify', '--record-qa', '--task', activeTask, '--json'], dir);
    assert.equal(blockedVerify.status, 1);
    assert.equal(parseJsonStdout(blockedVerify).code, 'VERIFICATION_IN_PROGRESS');
    assert.equal(fs.existsSync(activeLockPath), true, 'Active lock must remain intact');

    const blockedCheck = runCli(['release-check', '--task', activeTask, '--json'], dir);
    assert.equal(blockedCheck.status, 1);
    assert.equal(parseJsonStdout(blockedCheck).code, 'VERIFICATION_IN_PROGRESS');
    assert.equal(fs.existsSync(activeLockPath), true, 'release-check must not delete active lock');

    // 2. Dead PID abandoned lock blocks release-check without deleting it; verify recovers and succeeds
    const deadTask = 'fix/dead-lock';
    const deadLockPath = path.join(dir, '.agent-work', 'fix', 'dead-lock', releaseEvidence.LOCK_FILENAME);
    fs.mkdirSync(path.dirname(deadLockPath), { recursive: true });
    fs.writeFileSync(deadLockPath, JSON.stringify({
      pid: getDeadPid(),
      host: os.hostname(),
      taskId: deadTask,
      attemptId: 'dead-attempt',
      startedAt: new Date().toISOString(),
    }) + '\n', 'utf8');

    const abandonedCheck = runCli(['release-check', '--task', deadTask, '--json'], dir);
    assert.equal(abandonedCheck.status, 1);
    assert.equal(parseJsonStdout(abandonedCheck).code, 'VERIFICATION_INTERRUPTED');
    assert.equal(fs.existsSync(deadLockPath), true, 'release-check must remain read-only and keep abandoned lock');

    const recoveredVerify = runCli(['verify', '--record-qa', '--task', deadTask, '--json'], dir);
    assert.equal(recoveredVerify.status, 0, recoveredVerify.stdout + recoveredVerify.stderr);
    assert.equal(fs.existsSync(deadLockPath), false, 'verify should clean up recovered lock');

    const recoveredCheck = parseJsonStdout(runCli(['release-check', '--task', deadTask, '--json'], dir));
    assert.equal(recoveredCheck.ready, true);
    assert.equal(recoveredCheck.code, 'READY');

    // 3. Evidence stuck in status: IN_PROGRESS blocks release-check
    const stuckTask = 'fix/stuck';
    writeEvidence(dir, stuckTask, {
      schemaVersion: 1,
      taskId: stuckTask,
      attemptId: 'stuck-attempt',
      verifierVersion: '1.6.3',
      startedAt: new Date().toISOString(),
      completedAt: null,
      status: 'IN_PROGRESS',
    });
    const stuckCheck = parseJsonStdout(runCli(['release-check', '--task', stuckTask, '--json'], dir));
    assert.equal(stuckCheck.ready, false);
    assert.equal(stuckCheck.code, 'VERIFICATION_INTERRUPTED');
  } finally {
    cleanupTempDir(dir);
  }
});

test('git and config error conditions return explicit error codes', () => {
  const nonGitDir = makeTempDir('nongit');
  const unbornDir = setupRepo({ commit: false });
  const badCfgDir = setupRepo();
  const missingCfgDir = makeTempDir('nocfg');

  try {
    // Missing config
    const noCfg = parseJsonStdout(runCli(['release-check', '--task', 'fix/a', '--json'], missingCfgDir));
    assert.equal(noCfg.ready, false);
    assert.equal(noCfg.code, 'MISSING_CONFIG');

    // Non-Git directory
    fs.mkdirSync(path.join(nonGitDir, '.agents'), { recursive: true });
    writeConfig(nonGitDir, { verify: ['node -e "process.exit(0)"'] });
    const nonGitCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/a', '--json'], nonGitDir));
    assert.equal(nonGitCheck.ready, false);
    assert.equal(nonGitCheck.code, 'GIT_UNAVAILABLE');
    const nonGitVerify = parseJsonStdout(runCli(['verify', '--record-qa', '--task', 'fix/a', '--json'], nonGitDir));
    assert.equal(nonGitVerify.ok, false);
    assert.equal(nonGitVerify.code, 'GIT_UNAVAILABLE');

    // Unborn HEAD (git init, zero commits)
    const unbornCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/a', '--json'], unbornDir));
    assert.equal(unbornCheck.ready, false);
    assert.equal(unbornCheck.code, 'UNBORN_HEAD');
    const unbornVerify = parseJsonStdout(runCli(['verify', '--record-qa', '--task', 'fix/a', '--json'], unbornDir));
    assert.equal(unbornVerify.ok, false);
    assert.equal(unbornVerify.code, 'UNBORN_HEAD');

    // Invalid JSON config
    fs.writeFileSync(path.join(badCfgDir, '.agents', 'config.json'), '{bad json', 'utf8');
    const badCfgCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/a', '--json'], badCfgDir));
    assert.equal(badCfgCheck.ready, false);
    assert.equal(badCfgCheck.code, 'INVALID_CONFIG');
  } finally {
    cleanupTempDir(nonGitDir);
    cleanupTempDir(unbornDir);
    cleanupTempDir(badCfgDir);
    cleanupTempDir(missingCfgDir);
  }
});

test('packed npm tarball includes bin/lib/release-evidence.js and runs init -> verify --record-qa -> release-check end-to-end', () => {
  const packDir = makeTempDir('pack');
  const extractDir = makeTempDir('extract');
  const fixtureDir = makeTempDir('tar-fixture');

  try {
    // Windows launches npm through its command shim. Pass the destination
    // via an environment variable so cmd handles spaces in the temp path.
    const packOptions = { cwd: REPO_ROOT, encoding: 'utf8' };
    const packRes = isWindows
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm pack --pack-destination "%HARNESS_TEST_PACK_DIR%"'], {
          ...packOptions,
          env: { ...process.env, HARNESS_TEST_PACK_DIR: packDir },
          windowsVerbatimArguments: true,
        })
      : spawnSync('npm', ['pack', '--pack-destination', packDir], packOptions);
    assert.equal(packRes.status, 0, packRes.error?.message || packRes.stderr || packRes.stdout);
    const tgzName = packRes.stdout.trim().split(/\r?\n/).filter(Boolean).pop();
    assert.ok(tgzName && tgzName.endsWith('.tgz'), `Unexpected npm pack output: ${packRes.stdout}`);
    const tgzPath = path.join(packDir, tgzName);

    const tarRes = spawnSync('tar', ['-xzf', tgzPath, '-C', extractDir], { encoding: 'utf8' });
    assert.equal(tarRes.status, 0, tarRes.stderr || tarRes.stdout);

    const unpackedCli = path.join(extractDir, 'package', 'bin', 'cli.js');
    const unpackedEngine = path.join(extractDir, 'package', 'bin', 'lib', 'release-evidence.js');
    assert.equal(fs.existsSync(unpackedCli), true);
    assert.equal(fs.existsSync(unpackedEngine), true);

    // Initialize fixture git repo and run packed CLI
    git(['init', '-q'], fixtureDir);
    git(['config', 'user.email', 'ci@example.com'], fixtureDir);
    git(['config', 'user.name', 'CI'], fixtureDir);
    fs.writeFileSync(path.join(fixtureDir, '.gitignore'), '.agent-work/\n', 'utf8');
    fs.writeFileSync(path.join(fixtureDir, 'index.js'), 'export const ok = true;\n', 'utf8');

    const initRes = runCli(['init', '--stack', 'base-only', '--mode', 'existing', '--adapters', 'none'], fixtureDir, unpackedCli);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);

    writeConfig(fixtureDir, { verify: ['node -e "process.exit(0)"'] });
    git(['add', '.'], fixtureDir);
    git(['commit', '-q', '-m', 'init harness'], fixtureDir);

    const v1 = runCli(['verify', '--record-qa', '--task', 'fix/tar-smoke', '--json'], fixtureDir, unpackedCli);
    assert.equal(v1.status, 0, v1.stdout + v1.stderr);
    const c1 = parseJsonStdout(runCli(['release-check', '--task', 'fix/tar-smoke', '--json'], fixtureDir, unpackedCli));
    assert.equal(c1.ready, true);
    assert.equal(c1.code, 'READY');

    // Edit source -> stale block
    fs.writeFileSync(path.join(fixtureDir, 'index.js'), 'export const ok = false;\n', 'utf8');
    const c2 = parseJsonStdout(runCli(['release-check', '--task', 'fix/tar-smoke', '--json'], fixtureDir, unpackedCli));
    assert.equal(c2.ready, false);
    assert.equal(c2.code, 'STALE_CHECKOUT');

    // Re-verify -> pass again
    const v2 = runCli(['verify', '--record-qa', '--task', 'fix/tar-smoke', '--json'], fixtureDir, unpackedCli);
    assert.equal(v2.status, 0, v2.stdout + v2.stderr);
    const c3 = parseJsonStdout(runCli(['release-check', '--task', 'fix/tar-smoke', '--json'], fixtureDir, unpackedCli));
    assert.equal(c3.ready, true);
    assert.equal(c3.code, 'READY');
  } finally {
    cleanupTempDir(packDir);
    cleanupTempDir(extractDir);
    cleanupTempDir(fixtureDir);
  }
});

function runCliAsync(args, cwd, cliPath = CLI_PATH) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
  });
}

test('assume-unchanged and skip-worktree edits invalidate release-check and detect mutation during verify', () => {
  const dir = setupRepo();
  try {
    const taskId = 'fix/index-flags';
    const record = () => {
      const r = runCli(['verify', '--record-qa', '--task', taskId, '--json'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
    };
    const check = () => {
      const r = runCli(['release-check', '--task', taskId, '--json'], dir);
      return { status: r.status, body: parseJsonStdout(r) };
    };

    // assume-unchanged
    git(['update-index', '--assume-unchanged', 'src.js'], dir);
    record();
    fs.writeFileSync(path.join(dir, 'src.js'), 'export const value = 99;\n', 'utf8');
    let c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');
    record();
    c = check();
    assert.equal(c.status, 0);
    assert.equal(c.body.code, 'READY');

    // Editing an assume-unchanged file during verify must fail closed
    writeConfig(dir, {
      verify: [`node -e "require('fs').writeFileSync('src.js', 'export const value = 100;\\n')"`],
    });
    const mutateRes = runCli(['verify', '--record-qa', '--task', 'fix/flag-mutate', '--json'], dir);
    assert.equal(mutateRes.status, 1);
    assert.equal(parseJsonStdout(mutateRes).code, 'CHECKOUT_MUTATED_DURING_VERIFY');
    writeConfig(dir, { verify: ['node -e "process.exit(0)"'] });

    // skip-worktree
    git(['update-index', '--skip-worktree', 'helper.js'], dir);
    record();
    fs.writeFileSync(path.join(dir, 'helper.js'), 'export const helper = () => 99;\n', 'utf8');
    c = check();
    assert.equal(c.status, 1);
    assert.equal(c.body.code, 'STALE_CHECKOUT');
    record();
    c = check();
    assert.equal(c.status, 0);
    assert.equal(c.body.code, 'READY');
  } finally {
    cleanupTempDir(dir);
  }
});

test('concurrent starts and abandoned lock reclamation allow exactly one winner, and fresh unreadable locks are preserved', async () => {
  const dir = setupRepo({
    verify: ['node -e "setTimeout(() => process.exit(0), 450)"'],
  });
  try {
    // 1. 4 concurrent starts against no existing lock
    const liveTask = 'fix/race-live';
    const liveResults = await Promise.all(
      Array.from({ length: 4 }, () => runCliAsync(['verify', '--record-qa', '--task', liveTask, '--json'], dir))
    );
    const liveWinners = liveResults.filter(r => r.status === 0);
    const liveLosers = liveResults.filter(r => r.status !== 0);
    assert.equal(liveWinners.length, 1, `Expected 1 winner, got ${liveWinners.length}: ${liveResults.map(r => r.stdout).join('\n')}`);
    assert.equal(liveLosers.length, 3);
    for (const loser of liveLosers) {
      assert.equal(parseJsonStdout(loser).code, 'VERIFICATION_IN_PROGRESS');
    }
    const liveLock = path.join(dir, '.agent-work', 'fix', 'race-live', releaseEvidence.LOCK_FILENAME);
    assert.equal(fs.existsSync(liveLock), false);
    assert.equal(fs.existsSync(`${liveLock}.reclaim`), false);
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', liveTask, '--json'], dir)).code, 'READY');

    // 2. 4 concurrent starts reclaiming an abandoned dead-PID lock
    const reclaimTask = 'fix/race-reclaim';
    const reclaimLock = path.join(dir, '.agent-work', 'fix', 'race-reclaim', releaseEvidence.LOCK_FILENAME);
    fs.mkdirSync(path.dirname(reclaimLock), { recursive: true });
    fs.writeFileSync(reclaimLock, JSON.stringify({
      pid: getDeadPid(),
      host: os.hostname(),
      taskId: reclaimTask,
      attemptId: 'stale-attempt',
      startedAt: new Date(Date.now() - 60000).toISOString(),
    }) + '\n', 'utf8');

    const reclaimResults = await Promise.all(
      Array.from({ length: 4 }, () => runCliAsync(['verify', '--record-qa', '--task', reclaimTask, '--json'], dir))
    );
    const reclaimWinners = reclaimResults.filter(r => r.status === 0);
    const reclaimLosers = reclaimResults.filter(r => r.status !== 0);
    assert.equal(reclaimWinners.length, 1, `Expected 1 winner, got ${reclaimWinners.length}: ${reclaimResults.map(r => r.stdout).join('\n')}`);
    assert.equal(reclaimLosers.length, 3);
    for (const loser of reclaimLosers) {
      assert.equal(parseJsonStdout(loser).code, 'VERIFICATION_IN_PROGRESS');
    }
    assert.equal(fs.existsSync(reclaimLock), false);
    assert.equal(fs.existsSync(`${reclaimLock}.reclaim`), false);
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', reclaimTask, '--json'], dir)).code, 'READY');

    // 3. Fresh 0-byte unreadable lock is treated as ACTIVE during grace window, then ABANDONED once old
    writeConfig(dir, { verify: ['node -e "process.exit(0)"'] });
    const emptyTask = 'fix/empty-lock';
    const emptyLock = path.join(dir, '.agent-work', 'fix', 'empty-lock', releaseEvidence.LOCK_FILENAME);
    fs.mkdirSync(path.dirname(emptyLock), { recursive: true });
    fs.writeFileSync(emptyLock, '', 'utf8');

    const freshEmptyVerify = parseJsonStdout(runCli(['verify', '--record-qa', '--task', emptyTask, '--json'], dir));
    assert.equal(freshEmptyVerify.ok, false);
    assert.equal(freshEmptyVerify.code, 'VERIFICATION_IN_PROGRESS');
    assert.equal(fs.existsSync(emptyLock), true);

    const freshEmptyCheck = parseJsonStdout(runCli(['release-check', '--task', emptyTask, '--json'], dir));
    assert.equal(freshEmptyCheck.ready, false);
    assert.equal(freshEmptyCheck.code, 'VERIFICATION_IN_PROGRESS');
    assert.equal(fs.existsSync(emptyLock), true);

    const oldTime = new Date(Date.now() - 10 * 1000);
    fs.utimesSync(emptyLock, oldTime, oldTime);

    const oldEmptyCheck = parseJsonStdout(runCli(['release-check', '--task', emptyTask, '--json'], dir));
    assert.equal(oldEmptyCheck.ready, false);
    assert.equal(oldEmptyCheck.code, 'VERIFICATION_INTERRUPTED');
    assert.equal(fs.existsSync(emptyLock), true, 'release-check must remain read-only');

    const recoveredEmptyVerify = runCli(['verify', '--record-qa', '--task', emptyTask, '--json'], dir);
    assert.equal(recoveredEmptyVerify.status, 0, recoveredEmptyVerify.stdout + recoveredEmptyVerify.stderr);
    assert.equal(fs.existsSync(emptyLock), false);
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', emptyTask, '--json'], dir)).code, 'READY');
  } finally {
    cleanupTempDir(dir);
  }
});

test('POSIX literal backslash filenames are tracked faithfully across freshness and isolated patch capture', {
  skip: process.platform === 'win32',
}, () => {
  const dir = setupRepo();
  try {
    const trackedName = 'foo\\bar.txt';
    fs.writeFileSync(path.join(dir, trackedName), 'v1\n', 'utf8');
    git(['add', trackedName], dir);
    git(['commit', '-q', '-m', 'add backslash file'], dir);

    const rec1 = runCli(['verify', '--record-qa', '--task', 'fix/bs-tracked', '--json'], dir);
    assert.equal(rec1.status, 0, rec1.stdout + rec1.stderr);

    fs.writeFileSync(path.join(dir, trackedName), 'v2\n', 'utf8');
    const staleCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/bs-tracked', '--json'], dir));
    assert.equal(staleCheck.ready, false);
    assert.equal(staleCheck.code, 'STALE_CHECKOUT');

    const rec2 = runCli(['verify', '--record-qa', '--task', 'fix/bs-tracked', '--json'], dir);
    assert.equal(rec2.status, 0, rec2.stdout + rec2.stderr);
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', 'fix/bs-tracked', '--json'], dir)).code, 'READY');

    // Untracked backslash-named file through isolated patch capture
    const untrackedName = 'new\\case.test.js';
    fs.writeFileSync(path.join(dir, untrackedName), 'export const bs = true;\n', 'utf8');
    const rec3 = runCli(['verify', '--record-qa', '--task', 'fix/bs-untracked', '--json'], dir);
    assert.equal(rec3.status, 0, rec3.stdout + rec3.stderr);

    const indexPath = path.join(dir, '.git', 'index');
    const indexBytesBefore = fs.readFileSync(indexPath);

    const patchRes = releaseEvidence.captureCheckoutPatch(dir);
    assert.equal(patchRes.ok, true, patchRes.message);
    assert.ok(patchRes.untrackedIncluded.includes(untrackedName), `Expected ${untrackedName} in ${JSON.stringify(patchRes.untrackedIncluded)}`);
    assert.match(patchRes.patch, /\+export const bs = true;/);
    assert.equal(Buffer.compare(fs.readFileSync(indexPath), indexBytesBefore), 0);

    const afterPatchCheck = parseJsonStdout(runCli(['release-check', '--task', 'fix/bs-untracked', '--json'], dir));
    assert.equal(afterPatchCheck.ready, true);
    assert.equal(afterPatchCheck.code, 'READY');
  } finally {
    cleanupTempDir(dir);
  }
});

test('verbose passing check (>2 MiB stdout + >512 KiB stderr) succeeds in --json mode', () => {
  const dir = setupRepo({
    verify: [
      `node -e "process.stdout.write('x'.repeat(2 * 1024 * 1024 + 4096)); process.stderr.write('e'.repeat(512 * 1024 + 4096));"`,
    ],
  });
  try {
    const res = runCli(['verify', '--record-qa', '--task', 'fix/verbose', '--json'], dir);
    assert.equal(res.status, 0, res.stderr);
    const body = parseJsonStdout(res);
    assert.equal(body.ok, true);
    assert.equal(body.checks[0].status, 'PASS');
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', 'fix/verbose', '--json'], dir)).code, 'READY');
  } finally {
    cleanupTempDir(dir);
  }
});

test('failed checks in --json mode return bounded stdout/stderr diagnostics without polluting stdout JSON', () => {
  const dir = setupRepo({
    verify: [
      `node -e "console.log('EXPECTED_STDOUT_MARKER'); console.error('EXPECTED_STDERR_ASSERTION_FAILURE'); process.exit(1);"`,
    ],
  });
  try {
    const failRes = runCli(['verify', '--record-qa', '--task', 'fix/json-fail', '--json'], dir);
    assert.equal(failRes.status, 1);
    const failBody = parseJsonStdout(failRes);
    assert.equal(failBody.ok, false);
    assert.equal(failBody.code, 'CHECK_FAILED');
    assert.match(failBody.checks[0].stdout, /EXPECTED_STDOUT_MARKER/);
    assert.match(failBody.checks[0].stderr, /EXPECTED_STDERR_ASSERTION_FAILURE/);
    assert.equal(failBody.checks[0].stdoutTruncated, false);
    assert.equal(failBody.checks[0].stderrTruncated, false);

    // Truncated stderr (>12 KiB) keeps the trailing failure line within DEFAULT_OUTPUT_TAIL_BYTES
    writeConfig(dir, {
      verify: [
        `node -e "process.stderr.write('A'.repeat(12 * 1024) + '\\nFINAL_FAILURE_LINE\\n'); process.exit(1);"`,
      ],
    });
    const truncRes = runCli(['verify', '--record-qa', '--task', 'fix/json-trunc', '--json'], dir);
    assert.equal(truncRes.status, 1);
    const truncBody = parseJsonStdout(truncRes);
    assert.equal(truncBody.checks[0].stderrTruncated, true);
    assert.ok(truncBody.checks[0].stderr.includes('FINAL_FAILURE_LINE'));
    assert.ok(Buffer.byteLength(truncBody.checks[0].stderr, 'utf8') <= releaseEvidence.DEFAULT_OUTPUT_TAIL_BYTES);
  } finally {
    cleanupTempDir(dir);
  }
});

test('LIGHT MEDIUM resume lifecycle: fresh session distinguishes current vs stale QA across HANDOFF.md transfer and SMALL creates no handoff', () => {
  const dir = setupRepo();
  try {
    // 1. SMALL no-handoff task passes release-check without creating HANDOFF.md
    const smallRec = runCli(['verify', '--record-qa', '--task', 'fix/small-only', '--json'], dir);
    assert.equal(smallRec.status, 0, smallRec.stdout + smallRec.stderr);
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', 'fix/small-only', '--json'], dir)).code, 'READY');
    assert.equal(fs.existsSync(path.join(dir, '.agent-work', 'fix', 'small-only', 'HANDOFF.md')), false);

    // 2. Predecessor edits src.js, records QA, writes one HANDOFF.md note -> still READY
    const taskId = 'fix/handoff-flow';
    const handoffPath = path.join(dir, '.agent-work', 'fix', 'handoff-flow', 'HANDOFF.md');
    fs.writeFileSync(path.join(dir, 'src.js'), 'export const value = 2;\n', 'utf8');
    const predRec = runCli(['verify', '--record-qa', '--task', taskId, '--json'], dir);
    assert.equal(predRec.status, 0, predRec.stdout + predRec.stderr);
    fs.writeFileSync(
      handoffPath,
      '# Task Handoff — fix/handoff-flow\n\n## Remaining Callers & Work\n- helper.js\n',
      'utf8'
    );
    assert.equal(parseJsonStdout(runCli(['release-check', '--task', taskId, '--json'], dir)).code, 'READY');

    // 3. Successor resumes and edits remaining caller helper.js -> QA is STALE despite HANDOFF.md
    fs.writeFileSync(path.join(dir, 'helper.js'), 'export const helper = () => 2;\n', 'utf8');
    const staleCheck = parseJsonStdout(runCli(['release-check', '--task', taskId, '--json'], dir));
    assert.equal(staleCheck.ready, false);
    assert.equal(staleCheck.code, 'STALE_CHECKOUT');

    // 4. Successor re-verifies, refreshes HANDOFF.md, and release-check returns READY
    const succRec = runCli(['verify', '--record-qa', '--task', taskId, '--json'], dir);
    assert.equal(succRec.status, 0, succRec.stdout + succRec.stderr);
    fs.appendFileSync(handoffPath, '\n## Last Verification\n- READY after updating helper.js\n', 'utf8');
    const finalCheck = parseJsonStdout(runCli(['release-check', '--task', taskId, '--json'], dir));
    assert.equal(finalCheck.ready, true);
    assert.equal(finalCheck.code, 'READY');
  } finally {
    cleanupTempDir(dir);
  }
});
