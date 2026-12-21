'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const QA_EVIDENCE_SCHEMA_VERSION = 1;
const EVIDENCE_FILENAME = 'QA_EVIDENCE.json';
const LOCK_FILENAME = '.qa-evidence.lock';
const DEFAULT_LOCK_STALE_MS = 30 * 60 * 1000;
const DEFAULT_CORRUPT_LOCK_GRACE_MS = 5 * 1000;
const DEFAULT_RECLAIM_LOCK_STALE_MS = 10 * 1000;
const DEFAULT_OUTPUT_TAIL_BYTES = 8 * 1024;
const GIT_MAX_BUFFER = 50 * 1024 * 1024;
const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function asciiCompare(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function sleepSync(ms) {
  if (ms <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // Fallback busy wait if SharedArrayBuffer is unavailable
    }
  }
}

function matchesPattern(filePath, pattern) {
  const norm = filePath.replace(/\\/g, '/');
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`(^|/)${escaped}$`).test(norm) || new RegExp(`^${escaped}$`).test(norm);
}

function runGit(args, cwd, options = {}) {
  const { encoding = 'utf8', env, input } = options;
  const res = spawnSync('git', ['--no-optional-locks', ...args], {
    cwd,
    encoding,
    env,
    input,
    shell: false,
    maxBuffer: GIT_MAX_BUFFER,
  });
  return res;
}

function parseNulBuffer(buf) {
  if (!buf || buf.length === 0) return [];
  const items = [];
  let start = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0) {
      if (i > start) {
        items.push(buf.subarray(start, i).toString('utf8'));
      }
      start = i + 1;
    }
  }
  if (start < buf.length) {
    items.push(buf.subarray(start).toString('utf8'));
  }
  return items;
}

function isExcludedPath(relPosix, excludedPrefix) {
  if (!excludedPrefix || excludedPrefix === '.' || excludedPrefix.startsWith('..')) {
    return false;
  }
  return relPosix === excludedPrefix || relPosix.startsWith(`${excludedPrefix}/`);
}

function getExcludedPrefix(repoRoot, targetDir) {
  const rel = path.relative(repoRoot, path.join(targetDir, '.agent-work')).replace(/\\/g, '/');
  if (!rel || rel === '.' || rel.startsWith('..') || path.isAbsolute(rel)) {
    return '.agent-work';
  }
  return rel.replace(/\/+$/, '');
}

function resolveTaskPaths(targetDir, rawTaskId) {
  if (typeof rawTaskId !== 'string' || rawTaskId.length === 0) {
    return { ok: false, code: 'INVALID_TASK_ID', message: 'Task ID must be a non-empty string.' };
  }
  if (rawTaskId !== rawTaskId.trim()) {
    return { ok: false, code: 'INVALID_TASK_ID', message: 'Task ID must not have leading or trailing whitespace.' };
  }
  if (rawTaskId.includes('\\') || rawTaskId.includes('\0')) {
    return { ok: false, code: 'INVALID_TASK_ID', message: 'Task ID must not contain backslashes or null bytes.' };
  }
  if (rawTaskId.startsWith('/') || rawTaskId.endsWith('/')) {
    return { ok: false, code: 'INVALID_TASK_ID', message: 'Task ID must not start or end with "/".' };
  }

  const segments = rawTaskId.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      return { ok: false, code: 'INVALID_TASK_ID', message: `Invalid task ID segment "${seg}".` };
    }
    if (!SAFE_SEGMENT_RE.test(seg) || seg.endsWith('.')) {
      return { ok: false, code: 'INVALID_TASK_ID', message: `Task ID segment "${seg}" contains unsupported characters.` };
    }
    if (WINDOWS_RESERVED_NAME_RE.test(seg)) {
      return { ok: false, code: 'INVALID_TASK_ID', message: `Task ID segment "${seg}" uses a reserved device name.` };
    }
  }

  const rootResolved = path.resolve(targetDir);
  const agentWorkRoot = path.resolve(rootResolved, '.agent-work');
  const taskDir = path.resolve(agentWorkRoot, ...segments);
  const rel = path.relative(agentWorkRoot, taskDir);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, code: 'INVALID_TASK_ID', message: 'Task ID resolves outside .agent-work/.' };
  }

  // Read-only symlink safety check on existing path prefixes beneath targetDir
  let cur = agentWorkRoot;
  const prefixes = [agentWorkRoot];
  for (const seg of segments) {
    cur = path.join(cur, seg);
    prefixes.push(cur);
  }
  for (const prefix of prefixes) {
    try {
      const st = fs.lstatSync(prefix);
      if (st.isSymbolicLink()) {
        return {
          ok: false,
          code: 'INVALID_TASK_ID',
          message: `Task path component "${path.relative(rootResolved, prefix)}" must not be a symlink.`,
        };
      }
      if (!st.isDirectory()) {
        return {
          ok: false,
          code: 'INVALID_TASK_ID',
          message: `Task path component "${path.relative(rootResolved, prefix)}" is not a directory.`,
        };
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        break;
      }
      return {
        ok: false,
        code: 'INVALID_TASK_ID',
        message: `Unable to inspect task path "${path.relative(rootResolved, prefix)}": ${err.message}`,
      };
    }
  }

  return {
    ok: true,
    taskId: segments.join('/'),
    agentWorkRoot,
    taskDir,
    evidencePath: path.join(taskDir, EVIDENCE_FILENAME),
    lockPath: path.join(taskDir, LOCK_FILENAME),
  };
}

function loadVerifyConfig(targetDir) {
  const configPath = path.join(targetDir, '.agents', 'config.json');
  if (!fs.existsSync(configPath)) {
    return {
      ok: false,
      code: 'MISSING_CONFIG',
      configPath,
      message: 'No .agents/config.json found. Run npx create-agent-harness first.',
    };
  }

  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      code: 'INVALID_CONFIG',
      configPath,
      message: `Invalid JSON in .agents/config.json: ${err.message}`,
    };
  }

  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return {
      ok: false,
      code: 'INVALID_CONFIG',
      configPath,
      message: '.agents/config.json must contain a JSON object.',
    };
  }

  const requiredChecks = Array.isArray(config.verify)
    ? config.verify.filter(item => typeof item === 'string' && item.trim().length > 0)
    : [];

  const rawGuardrails = (config.guardrails && typeof config.guardrails === 'object' && !Array.isArray(config.guardrails))
    ? config.guardrails
    : {};

  const guardrails = {
    protectedPaths: Array.isArray(rawGuardrails.protectedPaths)
      ? rawGuardrails.protectedPaths.filter(p => typeof p === 'string').sort(asciiCompare)
      : [],
    maxFilesChanged: (typeof rawGuardrails.maxFilesChanged === 'number' && Number.isFinite(rawGuardrails.maxFilesChanged))
      ? rawGuardrails.maxFilesChanged
      : null,
    maxDiffLines: (typeof rawGuardrails.maxDiffLines === 'number' && Number.isFinite(rawGuardrails.maxDiffLines))
      ? rawGuardrails.maxDiffLines
      : null,
  };

  const verifyTimeoutMs = (typeof config.verifyTimeoutMs === 'number' && Number.isFinite(config.verifyTimeoutMs) && config.verifyTimeoutMs > 0)
    ? config.verifyTimeoutMs
    : null;

  const configDigest = sha256(JSON.stringify({ requiredChecks, guardrails, verifyTimeoutMs }));

  return {
    ok: true,
    configPath,
    config,
    requiredChecks,
    guardrails,
    verifyTimeoutMs,
    configDigest,
  };
}

function captureCheckoutSnapshot(targetDir) {
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], targetDir);
  if (inside.error || inside.status !== 0 || (inside.stdout || '').trim() !== 'true') {
    return { ok: false, code: 'GIT_UNAVAILABLE', message: 'Not inside a Git work tree.' };
  }

  const top = runGit(['rev-parse', '--show-toplevel'], targetDir);
  if (top.error || top.status !== 0) {
    return { ok: false, code: 'GIT_ERROR', message: `Failed to resolve Git repo root: ${(top.stderr || '').trim() || top.error?.message || 'unknown error'}` };
  }
  const repoRoot = top.stdout.trim();

  const headRes = runGit(['rev-parse', '--verify', 'HEAD'], repoRoot);
  if (headRes.error || headRes.status !== 0) {
    return { ok: false, code: 'UNBORN_HEAD', message: 'Repository has no commits (unborn HEAD).' };
  }
  const head = headRes.stdout.trim();

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot);
  const branch = (!branchRes.error && branchRes.status === 0) ? branchRes.stdout.trim() : null;

  const excludedPrefix = getExcludedPrefix(repoRoot, targetDir);

  // 1. Staged entries (index vs HEAD)
  const stagedRes = runGit(['diff-index', '--cached', '--raw', '--no-renames', '-z', 'HEAD', '--'], repoRoot, { encoding: 'buffer' });
  if (stagedRes.error || stagedRes.status !== 0) {
    return { ok: false, code: 'GIT_ERROR', message: `Failed to inspect staged Git state: ${(stagedRes.stderr || '').toString('utf8').trim() || stagedRes.error?.message || 'unknown error'}` };
  }
  const stagedTokens = parseNulBuffer(stagedRes.stdout);
  const stagedEntries = [];
  for (let i = 0; i + 1 < stagedTokens.length; i += 2) {
    const meta = stagedTokens[i];
    const relPath = stagedTokens[i + 1];
    if (!meta.startsWith(':')) {
      return { ok: false, code: 'GIT_ERROR', message: `Unexpected git diff-index output token: ${meta}` };
    }
    if (isExcludedPath(relPath, excludedPrefix)) continue;
    const parts = meta.slice(1).trim().split(/\s+/);
    stagedEntries.push({
      path: relPath,
      status: parts[4] || '',
      mode: parts[1] || '',
      blob: parts[3] || '',
    });
  }
  stagedEntries.sort((a, b) => asciiCompare(a.path, b.path));

  // 2. Unstaged tracked diffs (working tree vs index)
  const unstagedRes = runGit(['diff', '--name-only', '-z'], repoRoot, { encoding: 'buffer' });
  if (unstagedRes.error || unstagedRes.status !== 0) {
    return { ok: false, code: 'GIT_ERROR', message: `Failed to inspect unstaged Git changes: ${(unstagedRes.stderr || '').toString('utf8').trim() || unstagedRes.error?.message || 'unknown error'}` };
  }
  const unstagedPaths = parseNulBuffer(unstagedRes.stdout);

  // 3. Untracked non-ignored files (including new tests)
  const untrackedRes = runGit(['ls-files', '--others', '--exclude-standard', '-z'], repoRoot, { encoding: 'buffer' });
  if (untrackedRes.error || untrackedRes.status !== 0) {
    return { ok: false, code: 'GIT_ERROR', message: `Failed to list untracked files: ${(untrackedRes.stderr || '').toString('utf8').trim() || untrackedRes.error?.message || 'unknown error'}` };
  }
  const untrackedPaths = parseNulBuffer(untrackedRes.stdout);

  const pathSet = new Set();
  for (const entry of stagedEntries) pathSet.add(entry.path);
  for (const p of unstagedPaths) {
    if (!isExcludedPath(p, excludedPrefix)) pathSet.add(p);
  }
  for (const p of untrackedPaths) {
    if (!isExcludedPath(p, excludedPrefix)) pathSet.add(p);
  }

  // 4. Flagged tracked index entries (assume-unchanged lowercase tags, skip-worktree 'S'/'s', unmerged, etc.)
  const lsFilesRes = runGit(['ls-files', '-v', '-z'], repoRoot, { encoding: 'buffer' });
  if (lsFilesRes.error || lsFilesRes.status !== 0) {
    return {
      ok: false,
      code: 'GIT_ERROR',
      message: `Failed to inspect Git index flags: ${(lsFilesRes.stderr || '').toString('utf8').trim() || lsFilesRes.error?.message || 'unknown error'}`,
    };
  }
  const flaggedMap = new Map();
  for (const token of parseNulBuffer(lsFilesRes.stdout)) {
    if (token.length < 2 || token[1] !== ' ') continue;
    const tag = token[0];
    if (tag === 'H') continue;
    const relPath = token.slice(2);
    if (isExcludedPath(relPath, excludedPrefix)) continue;
    const key = `${relPath}\0${tag}`;
    if (!flaggedMap.has(key)) {
      flaggedMap.set(key, { path: relPath, tag });
    }
    pathSet.add(relPath);
  }
  const flaggedIndexEntries = [...flaggedMap.values()].sort((a, b) => asciiCompare(a.path, b.path) || asciiCompare(a.tag, b.tag));

  const sortedPaths = [...pathSet].sort(asciiCompare);

  const worktreeEntries = [];
  for (const relPath of sortedPaths) {
    const fullPath = path.join(repoRoot, relPath);
    try {
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        worktreeEntries.push({
          path: relPath,
          state: 'symlink',
          target: fs.readlinkSync(fullPath),
        });
      } else if (stat.isFile()) {
        worktreeEntries.push({
          path: relPath,
          state: 'file',
          sha256: sha256(fs.readFileSync(fullPath)),
          exec: process.platform === 'win32' ? null : (stat.mode & 0o111) !== 0,
        });
      } else if (stat.isDirectory()) {
        worktreeEntries.push({
          path: relPath,
          state: 'dir',
        });
      } else {
        worktreeEntries.push({
          path: relPath,
          state: 'other',
        });
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        worktreeEntries.push({ path: relPath, state: 'deleted' });
      } else {
        return {
          ok: false,
          code: 'GIT_ERROR',
          message: `Failed to read checkout file "${relPath}": ${err.message}`,
        };
      }
    }
  }

  const checkoutFingerprint = sha256(JSON.stringify({
    v: 1,
    head,
    worktreeEntries,
    stagedEntries,
    flaggedIndexEntries,
  }));

  return {
    ok: true,
    repoRoot,
    head,
    branch,
    checkoutFingerprint,
    changedPathCount: worktreeEntries.length,
    stagedPathCount: stagedEntries.length,
    worktreeEntries,
    stagedEntries,
  };
}

function captureCheckoutPatch(targetDir) {
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], targetDir);
  if (inside.error || inside.status !== 0 || (inside.stdout || '').trim() !== 'true') {
    return { ok: false, code: 'GIT_UNAVAILABLE', message: 'Not inside a Git work tree.' };
  }

  const top = runGit(['rev-parse', '--show-toplevel'], targetDir);
  if (top.error || top.status !== 0) {
    return { ok: false, code: 'GIT_ERROR', message: 'Failed to resolve Git repo root.' };
  }
  const repoRoot = top.stdout.trim();

  const gitDirRes = runGit(['rev-parse', '--absolute-git-dir'], repoRoot);
  if (gitDirRes.error || gitDirRes.status !== 0) {
    return { ok: false, code: 'GIT_ERROR', message: 'Failed to resolve Git directory.' };
  }
  const gitDir = gitDirRes.stdout.trim();

  const excludedPrefix = getExcludedPrefix(repoRoot, targetDir);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-harness-patch-'));
  const tmpIndex = path.join(tmpDir, 'index');

  try {
    const liveIndex = path.join(gitDir, 'index');
    if (fs.existsSync(liveIndex)) {
      fs.copyFileSync(liveIndex, tmpIndex);
    }

    const env = { ...process.env, GIT_INDEX_FILE: tmpIndex };
    const untrackedRes = runGit(['ls-files', '--others', '--exclude-standard', '-z'], repoRoot, { encoding: 'buffer', env });
    if (untrackedRes.error || untrackedRes.status !== 0) {
      return { ok: false, code: 'GIT_ERROR', message: 'Failed to list untracked files for patch capture.' };
    }
    const untracked = parseNulBuffer(untrackedRes.stdout)
      .filter(p => !isExcludedPath(p, excludedPrefix))
      .sort(asciiCompare);

    if (untracked.length > 0) {
      const addRes = spawnSync(
        'git',
        ['add', '-N', '--pathspec-from-file=-', '--pathspec-file-nul'],
        {
          cwd: repoRoot,
          env,
          input: Buffer.from(untracked.join('\0') + '\0', 'utf8'),
          encoding: 'utf8',
          shell: false,
          maxBuffer: GIT_MAX_BUFFER,
        }
      );
      if (addRes.error || addRes.status !== 0) {
        return {
          ok: false,
          code: 'GIT_ERROR',
          message: `Failed to stage untracked files into isolated index: ${(addRes.stderr || '').trim() || addRes.error?.message || 'unknown error'}`,
        };
      }
    }

    const diffRes = runGit(
      ['diff', '--binary', 'HEAD', '--', '.', `:(exclude)${excludedPrefix}`],
      repoRoot,
      { env, encoding: 'utf8' }
    );
    if (diffRes.error || diffRes.status !== 0) {
      return {
        ok: false,
        code: 'GIT_ERROR',
        message: `Failed to compute isolated diff: ${(diffRes.stderr || '').trim() || diffRes.error?.message || 'unknown error'}`,
      };
    }

    return {
      ok: true,
      patch: diffRes.stdout || '',
      untrackedIncluded: untracked,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function writeJsonAtomic(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const payload = JSON.stringify(obj, null, 2) + '\n';
  let fd;
  try {
    fd = fs.openSync(tmpPath, 'w');
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    let lastErr;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath);
        return;
      } catch (err) {
        lastErr = err;
        if (err && (err.code === 'EPERM' || err.code === 'EBUSY') && attempt < 4) {
          sleepSync(25 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  } catch (err) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function writeTempFileFsync(dir, prefix, payload) {
  const tmpPath = path.join(dir, `${prefix}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  let fd;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    return tmpPath;
  } catch (err) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

function publishFileExclusive(tmpPath, destPath, payload) {
  try {
    fs.linkSync(tmpPath, destPath);
    return { ok: true, exists: false };
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      return { ok: false, exists: true };
    }
    if (err && (err.code === 'ENOSYS' || err.code === 'EXDEV' || err.code === 'EPERM' || err.code === 'ENOTSUP')) {
      let fd;
      try {
        fd = fs.openSync(destPath, 'wx');
        fs.writeFileSync(fd, payload, 'utf8');
        fs.fsyncSync(fd);
        fs.closeSync(fd);
        return { ok: true, exists: false };
      } catch (fbErr) {
        if (fd !== undefined) {
          try { fs.closeSync(fd); } catch {}
        }
        if (fbErr && fbErr.code === 'EEXIST') {
          return { ok: false, exists: true };
        }
        throw fbErr;
      }
    }
    throw err;
  }
}

function replaceFileAtomic(srcPath, destPath) {
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(srcPath, destPath);
      return;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY') && attempt < 4) {
        sleepSync(25 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function isSameLockIdentity(a, b) {
  if (!a || !b) return false;
  return (
    a.dev === b.dev
    && a.ino === b.ino
    && a.mtimeMs === b.mtimeMs
    && a.size === b.size
    && a.attemptId === b.attemptId
    && a.pid === b.pid
  );
}

function inspectTaskLock(lockPath, staleMs = DEFAULT_LOCK_STALE_MS, options = {}) {
  const corruptGraceMs = typeof options.corruptGraceMs === 'number'
    ? options.corruptGraceMs
    : DEFAULT_CORRUPT_LOCK_GRACE_MS;

  let st;
  try {
    st = fs.statSync(lockPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, state: 'NONE', lock: null, identity: null };
    }
    return { exists: true, state: 'ACTIVE', lock: { unreadable: true }, identity: null };
  }

  const identity = {
    dev: st.dev,
    ino: st.ino,
    mtimeMs: st.mtimeMs,
    size: st.size,
    attemptId: null,
    pid: null,
  };

  let raw;
  try {
    raw = fs.readFileSync(lockPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, state: 'NONE', lock: null, identity: null };
    }
    const fileAgeMs = Math.max(0, Date.now() - st.mtimeMs);
    if (fileAgeMs < corruptGraceMs) {
      return { exists: true, state: 'ACTIVE', lock: { initializing: true }, identity };
    }
    return { exists: true, state: 'ABANDONED', lock: { corrupt: true }, identity };
  }

  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    const fileAgeMs = Math.max(0, Date.now() - st.mtimeMs);
    if (fileAgeMs < corruptGraceMs) {
      return { exists: true, state: 'ACTIVE', lock: { initializing: true }, identity };
    }
    return { exists: true, state: 'ABANDONED', lock: { corrupt: true }, identity };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const fileAgeMs = Math.max(0, Date.now() - st.mtimeMs);
    if (fileAgeMs < corruptGraceMs) {
      return { exists: true, state: 'ACTIVE', lock: { initializing: true }, identity };
    }
    return { exists: true, state: 'ABANDONED', lock: { corrupt: true }, identity };
  }

  identity.attemptId = data.attemptId ?? null;
  identity.pid = data.pid ?? null;

  const startedMs = data.startedAt ? Date.parse(data.startedAt) : NaN;
  let ageMs = Number.isFinite(startedMs) ? (Date.now() - startedMs) : NaN;
  if (!Number.isFinite(ageMs)) {
    ageMs = Math.max(0, Date.now() - st.mtimeMs);
  }

  const sameHost = !data.host || data.host === os.hostname();
  if (sameHost) {
    if (isPidAlive(data.pid)) {
      return { exists: true, state: 'ACTIVE', lock: data, identity };
    }
    return { exists: true, state: 'ABANDONED', lock: data, identity };
  }

  if (ageMs > staleMs) {
    return { exists: true, state: 'ABANDONED', lock: data, identity };
  }
  return { exists: true, state: 'ACTIVE', lock: data, identity };
}

function tryAcquireReclaimLock(reclaimPath, corruptGraceMs) {
  const reclaimAttemptId = crypto.randomBytes(8).toString('hex');
  const reclaimPayload = JSON.stringify({
    pid: process.pid,
    host: os.hostname(),
    attemptId: reclaimAttemptId,
    startedAt: new Date().toISOString(),
  }, null, 2) + '\n';
  const dir = path.dirname(reclaimPath);
  const reclaimTmp = writeTempFileFsync(dir, '.qa-reclaim', reclaimPayload);
  try {
    let pub = publishFileExclusive(reclaimTmp, reclaimPath, reclaimPayload);
    if (pub.ok) {
      return { ok: true, attemptId: reclaimAttemptId };
    }
    const reclaimInfo = inspectTaskLock(reclaimPath, DEFAULT_RECLAIM_LOCK_STALE_MS, { corruptGraceMs });
    if (reclaimInfo.state === 'ABANDONED' && reclaimInfo.identity) {
      try {
        const curStat = fs.statSync(reclaimPath);
        if (
          curStat.dev === reclaimInfo.identity.dev
          && curStat.ino === reclaimInfo.identity.ino
          && curStat.mtimeMs === reclaimInfo.identity.mtimeMs
          && curStat.size === reclaimInfo.identity.size
        ) {
          fs.unlinkSync(reclaimPath);
        }
      } catch {}
      pub = publishFileExclusive(reclaimTmp, reclaimPath, reclaimPayload);
      if (pub.ok) {
        return { ok: true, attemptId: reclaimAttemptId };
      }
    }
    return { ok: false, attemptId: null };
  } finally {
    try {
      if (fs.existsSync(reclaimTmp)) fs.unlinkSync(reclaimTmp);
    } catch {}
  }
}

function acquireTaskLock(lockPath, metadata, options = {}) {
  const waitMs = typeof options.lockWaitMs === 'number' ? options.lockWaitMs : 250;
  const staleMs = typeof options.lockStaleMs === 'number' ? options.lockStaleMs : DEFAULT_LOCK_STALE_MS;
  const corruptGraceMs = typeof options.corruptGraceMs === 'number'
    ? options.corruptGraceMs
    : DEFAULT_CORRUPT_LOCK_GRACE_MS;
  const lockDir = path.dirname(lockPath);
  fs.mkdirSync(lockDir, { recursive: true });

  const payload = JSON.stringify({
    pid: process.pid,
    host: os.hostname(),
    ...metadata,
  }, null, 2) + '\n';

  let tmpPath;
  try {
    tmpPath = writeTempFileFsync(lockDir, '.qa-lock', payload);
  } catch (err) {
    return {
      ok: false,
      code: 'LOCK_ERROR',
      message: `Failed to acquire task verification lock: ${err.message}`,
    };
  }

  let tmpMoved = false;
  const reclaimPath = `${lockPath}.reclaim`;
  const deadline = Date.now() + Math.max(0, waitMs);
  try {
    while (true) {
      let pub;
      try {
        pub = publishFileExclusive(tmpPath, lockPath, payload);
      } catch (err) {
        return {
          ok: false,
          code: 'LOCK_ERROR',
          message: `Failed to acquire task verification lock: ${err.message}`,
        };
      }
      if (pub.ok) {
        return { ok: true };
      }

      const info = inspectTaskLock(lockPath, staleMs, { corruptGraceMs });
      if (info.state === 'NONE') {
        continue;
      }

      if (info.state === 'ABANDONED') {
        let reclaim;
        try {
          reclaim = tryAcquireReclaimLock(reclaimPath, corruptGraceMs);
        } catch (err) {
          return {
            ok: false,
            code: 'LOCK_ERROR',
            message: `Failed to acquire task verification reclaim lock: ${err.message}`,
          };
        }

        if (!reclaim.ok) {
          if (Date.now() < deadline) {
            sleepSync(25);
            continue;
          }
          return {
            ok: false,
            code: 'VERIFICATION_IN_PROGRESS',
            lock: info.lock,
            message: `Another verification attempt is already running for this task (pid ${info.lock?.pid ?? 'unknown'}).`,
          };
        }

        try {
          const recheck = inspectTaskLock(lockPath, staleMs, { corruptGraceMs });
          if (recheck.state === 'NONE') {
            const retryPub = publishFileExclusive(tmpPath, lockPath, payload);
            if (retryPub.ok) {
              return { ok: true };
            }
          } else if (recheck.state === 'ABANDONED' && isSameLockIdentity(info.identity, recheck.identity)) {
            replaceFileAtomic(tmpPath, lockPath);
            tmpMoved = true;
            return { ok: true };
          }
        } catch (err) {
          return {
            ok: false,
            code: 'LOCK_ERROR',
            message: `Failed to reclaim abandoned verification lock: ${err.message}`,
          };
        } finally {
          releaseTaskLock(reclaimPath, reclaim.attemptId);
        }
      }

      if (Date.now() < deadline) {
        sleepSync(50);
        continue;
      }

      return {
        ok: false,
        code: 'VERIFICATION_IN_PROGRESS',
        lock: info.lock,
        message: `Another verification attempt is already running for this task (pid ${info.lock?.pid ?? 'unknown'}).`,
      };
    }
  } finally {
    if (!tmpMoved) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
    }
  }
}

function releaseTaskLock(lockPath, attemptId) {
  try {
    if (!fs.existsSync(lockPath)) return;
    const data = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (data && data.attemptId === attemptId) {
      fs.unlinkSync(lockPath);
    }
  } catch {
    // Do not throw from finally or remove another process's lock
  }
}

function evaluateGuardrails(targetDir, guardrails, allowLargeDiff) {
  const gitCheck = runGit(['rev-parse', '--is-inside-work-tree'], targetDir);
  if (gitCheck.error || gitCheck.status !== 0) {
    return {
      ok: true,
      inGitRepo: false,
      status: 'SKIPPED',
      code: 'SKIPPED',
      reason: null,
      changedFilesCount: 0,
      violatedPaths: [],
      totalLines: 0,
      maxFiles: null,
      maxLines: null,
    };
  }

  const statusRes = runGit(['status', '--porcelain', '--', '.', ':(exclude).agent-work'], targetDir);
  if (statusRes.error || statusRes.status !== 0) {
    return {
      ok: false,
      inGitRepo: true,
      status: 'FAIL',
      code: 'GIT_ERROR',
      reason: `Failed to read git status: ${(statusRes.stderr || '').trim() || statusRes.error?.message || 'unknown error'}`,
      changedFilesCount: 0,
      violatedPaths: [],
      totalLines: 0,
      maxFiles: guardrails.maxFilesChanged ?? null,
      maxLines: guardrails.maxDiffLines ?? null,
    };
  }

  const lines = (statusRes.stdout || '').split(/\r?\n/).filter(Boolean);
  const changedFiles = [];
  const protectedCheckFiles = [];
  for (const line of lines) {
    const xy = line.slice(0, 2);
    const body = line.slice(3).trim();
    if ((xy.includes('R') || xy.includes('C')) && body.includes(' -> ')) {
      const [fromRaw, toRaw] = body.split(' -> ');
      const fromFile = fromRaw.trim().replace(/^"(.*)"$/, '$1');
      const toFile = toRaw.trim().replace(/^"(.*)"$/, '$1');
      changedFiles.push(toFile);
      protectedCheckFiles.push(fromFile, toFile);
    } else {
      const file = body.replace(/^"(.*)"$/, '$1');
      changedFiles.push(file);
      protectedCheckFiles.push(file);
    }
  }

  const protectedPaths = Array.isArray(guardrails.protectedPaths) ? guardrails.protectedPaths : [];
  const violatedSet = new Set();
  for (const f of protectedCheckFiles) {
    if (protectedPaths.some(p => matchesPattern(f, p))) {
      violatedSet.add(f);
    }
  }
  const violatedPaths = [...violatedSet];
  if (violatedPaths.length > 0) {
    return {
      ok: false,
      inGitRepo: true,
      status: 'FAIL',
      code: 'PROTECTED_PATH_MODIFIED',
      reason: violatedPaths.join(', '),
      changedFilesCount: changedFiles.length,
      violatedPaths,
      totalLines: 0,
      maxFiles: guardrails.maxFilesChanged ?? null,
      maxLines: guardrails.maxDiffLines ?? null,
    };
  }

  const maxFiles = typeof guardrails.maxFilesChanged === 'number' ? guardrails.maxFilesChanged : null;
  if (!allowLargeDiff && maxFiles !== null && changedFiles.length > maxFiles) {
    return {
      ok: false,
      inGitRepo: true,
      status: 'FAIL',
      code: 'MAX_FILES_EXCEEDED',
      reason: `${changedFiles.length} files changed (max: ${maxFiles}).`,
      changedFilesCount: changedFiles.length,
      violatedPaths: [],
      totalLines: 0,
      maxFiles,
      maxLines: guardrails.maxDiffLines ?? null,
    };
  }

  const maxLines = typeof guardrails.maxDiffLines === 'number' ? guardrails.maxDiffLines : null;
  let totalLines = 0;
  if (!allowLargeDiff && maxLines !== null) {
    const numstat = runGit(['diff', 'HEAD', '--numstat', '--', '.', ':(exclude).agent-work'], targetDir);
    if (numstat.error || numstat.status !== 0) {
      return {
        ok: false,
        inGitRepo: true,
        status: 'FAIL',
        code: 'GIT_ERROR',
        reason: `Failed to read git diff numstat: ${(numstat.stderr || '').trim() || numstat.error?.message || 'unknown error'}`,
        changedFilesCount: changedFiles.length,
        violatedPaths: [],
        totalLines: 0,
        maxFiles,
        maxLines,
      };
    }
    (numstat.stdout || '').split(/\r?\n/).filter(Boolean).forEach(line => {
      const [add, del] = line.split('\t');
      totalLines += (parseInt(add, 10) || 0) + (parseInt(del, 10) || 0);
    });
    if (totalLines > maxLines) {
      return {
        ok: false,
        inGitRepo: true,
        status: 'FAIL',
        code: 'MAX_DIFF_LINES_EXCEEDED',
        reason: `${totalLines} lines changed (max: ${maxLines}).`,
        changedFilesCount: changedFiles.length,
        violatedPaths: [],
        totalLines,
        maxFiles,
        maxLines,
      };
    }
  }

  return {
    ok: true,
    inGitRepo: true,
    status: 'PASS',
    code: 'PASS',
    reason: null,
    changedFilesCount: changedFiles.length,
    violatedPaths: [],
    totalLines,
    maxFiles,
    maxLines,
  };
}

function evaluateCommandOutcome(res) {
  const timedOut = Boolean(res && res.error && res.error.code === 'ETIMEDOUT');
  const signal = res && res.signal ? res.signal : null;
  const exitCode = (res && typeof res.status === 'number') ? res.status : null;
  const errorCode = (res && res.error && res.error.code) ? res.error.code : null;
  const passed = Boolean(res && !res.error && !signal && exitCode === 0);
  const status = passed ? 'PASS' : (timedOut ? 'TIMEOUT' : 'FAIL');
  return { passed, status, exitCode, signal, timedOut, errorCode };
}

function normalizeProcessExitCode(code) {
  if (typeof code === 'number' && Number.isInteger(code) && code > 0 && code <= 255) {
    return code;
  }
  return 1;
}

function readFileTail(filePath, maxBytes = DEFAULT_OUTPUT_TAIL_BYTES) {
  let fd;
  try {
    const st = fs.statSync(filePath);
    const totalBytes = st.size;
    if (totalBytes === 0 || maxBytes <= 0) {
      return { text: '', truncated: totalBytes > 0, totalBytes };
    }
    const readBytes = Math.min(totalBytes, maxBytes);
    const startPos = Math.max(0, totalBytes - readBytes);
    const buf = Buffer.alloc(readBytes);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, readBytes, startPos);
    const truncated = startPos > 0;
    let text = buf.subarray(0, bytesRead).toString('utf8');
    if (truncated) {
      text = text.replace(/^\uFFFD+/, '');
    }
    return { text, truncated, totalBytes };
  } catch {
    return { text: '', truncated: false, totalBytes: 0 };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function runVerification(options = {}) {
  const {
    targetDir,
    pkgVersion,
    allowLargeDiff = false,
    recordQa = false,
    taskId = null,
    timeoutMs = null,
    jsonMode = false,
    outputTailBytes = DEFAULT_OUTPUT_TAIL_BYTES,
    lockWaitMs,
    lockStaleMs,
    onEvent,
  } = options;

  const emit = (type, payload) => {
    if (typeof onEvent === 'function') onEvent(type, payload);
  };

  const loaded = loadVerifyConfig(targetDir);
  if (!loaded.ok) {
    return {
      ok: false,
      code: loaded.code,
      reason: loaded.message,
      exitCode: 1,
      checks: [],
      guardrails: null,
      evidencePath: null,
      evidence: null,
    };
  }

  const { config, requiredChecks, guardrails, configDigest } = loaded;
  let taskPaths = null;
  let beforeSnapshot = null;
  let attemptId = null;
  let startedAt = null;
  let lockAcquired = false;

  if (recordQa) {
    taskPaths = resolveTaskPaths(targetDir, taskId);
    if (!taskPaths.ok) {
      return {
        ok: false,
        code: taskPaths.code,
        reason: taskPaths.message,
        exitCode: 1,
        checks: [],
        guardrails: null,
        evidencePath: null,
        evidence: null,
      };
    }

    if (requiredChecks.length === 0) {
      return {
        ok: false,
        code: 'MISSING_VERIFY_CONFIG',
        reason: 'Recording QA evidence requires at least one check in .agents/config.json "verify".',
        exitCode: 1,
        checks: [],
        guardrails: null,
        evidencePath: taskPaths.evidencePath,
        evidence: null,
      };
    }

    beforeSnapshot = captureCheckoutSnapshot(targetDir);
    if (!beforeSnapshot.ok) {
      return {
        ok: false,
        code: beforeSnapshot.code,
        reason: beforeSnapshot.message,
        exitCode: 1,
        checks: [],
        guardrails: null,
        evidencePath: taskPaths.evidencePath,
        evidence: null,
      };
    }

    attemptId = crypto.randomBytes(12).toString('hex');
    startedAt = new Date().toISOString();
    const lockRes = acquireTaskLock(
      taskPaths.lockPath,
      { taskId: taskPaths.taskId, attemptId, startedAt },
      { lockWaitMs, lockStaleMs }
    );
    if (!lockRes.ok) {
      return {
        ok: false,
        code: lockRes.code,
        reason: lockRes.message,
        exitCode: 1,
        checks: [],
        guardrails: null,
        evidencePath: taskPaths.evidencePath,
        evidence: null,
      };
    }
    lockAcquired = true;
  }

  const writeEvidence = (record) => {
    if (!recordQa || !taskPaths) return;
    writeJsonAtomic(taskPaths.evidencePath, record);
  };

  const makeBaseEvidence = () => ({
    schemaVersion: QA_EVIDENCE_SCHEMA_VERSION,
    taskId: taskPaths.taskId,
    attemptId,
    verifierVersion: pkgVersion,
    startedAt,
    completedAt: null,
    status: 'IN_PROGRESS',
    failureCode: null,
    failureReason: null,
    allowLargeDiff: Boolean(allowLargeDiff),
    git: {
      head: beforeSnapshot.head,
      branch: beforeSnapshot.branch,
      checkoutFingerprint: beforeSnapshot.checkoutFingerprint,
      changedPathCount: beforeSnapshot.changedPathCount,
      stagedPathCount: beforeSnapshot.stagedPathCount,
    },
    configDigest,
    requiredChecks: [...requiredChecks],
    guardrails: null,
    checks: [],
  });

  try {
    if (recordQa) {
      writeEvidence(makeBaseEvidence());
    }

    const guardRes = evaluateGuardrails(targetDir, guardrails, allowLargeDiff);
    if (!guardRes.ok) {
      emit('guardrails_fail', { guardrails: guardRes });
      let failEvidence = null;
      if (recordQa) {
        failEvidence = {
          ...makeBaseEvidence(),
          completedAt: new Date().toISOString(),
          status: 'FAIL',
          failureCode: guardRes.code,
          failureReason: guardRes.reason,
          guardrails: {
            status: guardRes.status,
            code: guardRes.code,
            reason: guardRes.reason,
            changedFilesCount: guardRes.changedFilesCount,
            violatedPaths: guardRes.violatedPaths,
            totalLines: guardRes.totalLines,
          },
        };
        writeEvidence(failEvidence);
      }
      return {
        ok: false,
        code: guardRes.code,
        reason: guardRes.reason,
        exitCode: 1,
        checks: [],
        guardrails: guardRes,
        evidencePath: taskPaths ? taskPaths.evidencePath : null,
        evidence: failEvidence,
        config,
      };
    }

    if (guardRes.inGitRepo) {
      emit('guardrails_pass', { guardrails: guardRes });
    }

    if (!recordQa && requiredChecks.length === 0) {
      emit('no_verify_commands', {});
      return {
        ok: true,
        code: 'NO_VERIFY_COMMANDS',
        reason: null,
        exitCode: 0,
        checks: [],
        guardrails: guardRes,
        evidencePath: null,
        evidence: null,
        config,
      };
    }

    emit('checks_start', { total: requiredChecks.length });
    const checks = [];
    const effectiveTimeout = timeoutMs || loaded.verifyTimeoutMs || undefined;
    const outputTempDir = jsonMode
      ? fs.mkdtempSync(path.join(os.tmpdir(), 'agent-harness-verify-out-'))
      : null;

    try {
      for (let i = 0; i < requiredChecks.length; i++) {
        const cmd = requiredChecks[i];
        emit('check_start', { index: i + 1, total: requiredChecks.length, command: cmd });
        const t0 = Date.now();
        let res;
        let outPath = null;
        let errPath = null;

        if (jsonMode && outputTempDir) {
          outPath = path.join(outputTempDir, `check-${i + 1}.stdout.log`);
          errPath = path.join(outputTempDir, `check-${i + 1}.stderr.log`);
          let outFd;
          let errFd;
          try {
            outFd = fs.openSync(outPath, 'w');
            errFd = fs.openSync(errPath, 'w');
            res = spawnSync(cmd, {
              cwd: targetDir,
              stdio: ['ignore', outFd, errFd],
              shell: true,
              timeout: effectiveTimeout,
            });
          } finally {
            if (outFd !== undefined) {
              try { fs.closeSync(outFd); } catch {}
            }
            if (errFd !== undefined) {
              try { fs.closeSync(errFd); } catch {}
            }
          }
        } else {
          res = spawnSync(cmd, {
            cwd: targetDir,
            stdio: 'inherit',
            shell: true,
            timeout: effectiveTimeout,
          });
        }

        const durationMs = Date.now() - t0;
        const outcome = evaluateCommandOutcome(res);
        const entry = {
          index: i + 1,
          command: cmd,
          status: outcome.status,
          exitCode: outcome.exitCode,
          signal: outcome.signal,
          timedOut: outcome.timedOut,
          durationMs,
        };

        if (!outcome.passed && jsonMode && outPath && errPath) {
          const stdoutTail = readFileTail(outPath, outputTailBytes);
          const stderrTail = readFileTail(errPath, outputTailBytes);
          entry.stdout = stdoutTail.text;
          entry.stderr = stderrTail.text;
          entry.stdoutTruncated = stdoutTail.truncated;
          entry.stderrTruncated = stderrTail.truncated;
        }

        checks.push(entry);

        if (!outcome.passed) {
          const failureCode = outcome.timedOut ? 'CHECK_TIMEOUT' : 'CHECK_FAILED';
          const detail = outcome.signal
            ? `signal ${outcome.signal}`
            : (outcome.errorCode ? `error ${outcome.errorCode}` : `exit code ${outcome.exitCode ?? 1}`);
          const failureReason = outcome.timedOut
            ? `Check timed out after ${effectiveTimeout}ms: ${cmd}`
            : `Check failed (${detail}): ${cmd}`;
          emit('check_fail', { entry, total: requiredChecks.length, standardsMode: config.standardsMode });
          let failEvidence = null;
          if (recordQa) {
            failEvidence = {
              ...makeBaseEvidence(),
              completedAt: new Date().toISOString(),
              status: 'FAIL',
              failureCode,
              failureReason,
              guardrails: {
                status: guardRes.status,
                code: guardRes.code,
                reason: guardRes.reason,
                changedFilesCount: guardRes.changedFilesCount,
                violatedPaths: guardRes.violatedPaths,
                totalLines: guardRes.totalLines,
              },
              checks,
            };
            writeEvidence(failEvidence);
          }
          return {
            ok: false,
            code: failureCode,
            reason: failureReason,
            exitCode: normalizeProcessExitCode(outcome.exitCode),
            checks,
            guardrails: guardRes,
            evidencePath: taskPaths ? taskPaths.evidencePath : null,
            evidence: failEvidence,
            config,
          };
        }

        emit('check_pass', { entry, total: requiredChecks.length });
      }
    } finally {
      if (outputTempDir) {
        fs.rmSync(outputTempDir, { recursive: true, force: true });
      }
    }

    let finalEvidence = null;
    if (recordQa) {
      const afterSnapshot = captureCheckoutSnapshot(targetDir);
      const afterConfig = loadVerifyConfig(targetDir);
      let mutationReason = null;
      if (!afterSnapshot.ok) {
        mutationReason = `Unable to re-snapshot checkout after verification: ${afterSnapshot.message}`;
      } else if (!afterConfig.ok) {
        mutationReason = `Unable to re-read config after verification: ${afterConfig.message}`;
      } else if (afterSnapshot.head !== beforeSnapshot.head) {
        mutationReason = `Git HEAD moved during verification (${beforeSnapshot.head.slice(0, 7)} -> ${afterSnapshot.head.slice(0, 7)}).`;
      } else if (afterSnapshot.checkoutFingerprint !== beforeSnapshot.checkoutFingerprint) {
        mutationReason = 'Checkout contents or index changed during verification.';
      } else if (afterConfig.configDigest !== configDigest) {
        mutationReason = 'Verification configuration changed during verification.';
      }

      if (mutationReason) {
        finalEvidence = {
          ...makeBaseEvidence(),
          completedAt: new Date().toISOString(),
          status: 'FAIL',
          failureCode: 'CHECKOUT_MUTATED_DURING_VERIFY',
          failureReason: mutationReason,
          guardrails: {
            status: guardRes.status,
            code: guardRes.code,
            reason: guardRes.reason,
            changedFilesCount: guardRes.changedFilesCount,
            violatedPaths: guardRes.violatedPaths,
            totalLines: guardRes.totalLines,
          },
          checks,
        };
        writeEvidence(finalEvidence);
        emit('checkout_mutated', { reason: mutationReason });
        return {
          ok: false,
          code: 'CHECKOUT_MUTATED_DURING_VERIFY',
          reason: mutationReason,
          exitCode: 1,
          checks,
          guardrails: guardRes,
          evidencePath: taskPaths.evidencePath,
          evidence: finalEvidence,
          config,
        };
      }

      finalEvidence = {
        ...makeBaseEvidence(),
        completedAt: new Date().toISOString(),
        status: 'PASS',
        failureCode: null,
        failureReason: null,
        git: {
          head: afterSnapshot.head,
          branch: afterSnapshot.branch,
          checkoutFingerprint: afterSnapshot.checkoutFingerprint,
          changedPathCount: afterSnapshot.changedPathCount,
          stagedPathCount: afterSnapshot.stagedPathCount,
        },
        guardrails: {
          status: guardRes.status,
          code: guardRes.code,
          reason: guardRes.reason,
          changedFilesCount: guardRes.changedFilesCount,
          violatedPaths: guardRes.violatedPaths,
          totalLines: guardRes.totalLines,
        },
        checks,
      };
      writeEvidence(finalEvidence);
    }

    emit('all_pass', { total: requiredChecks.length, evidencePath: taskPaths ? taskPaths.evidencePath : null, taskId: taskPaths ? taskPaths.taskId : null });
    return {
      ok: true,
      code: 'PASS',
      reason: null,
      exitCode: 0,
      checks,
      guardrails: guardRes,
      evidencePath: taskPaths ? taskPaths.evidencePath : null,
      evidence: finalEvidence,
      config,
    };
  } catch (err) {
    if (recordQa && taskPaths) {
      try {
        writeEvidence({
          ...makeBaseEvidence(),
          completedAt: new Date().toISOString(),
          status: 'FAIL',
          failureCode: 'INTERNAL_ERROR',
          failureReason: err.message,
        });
      } catch {}
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      reason: err.message,
      exitCode: 1,
      checks: [],
      guardrails: null,
      evidencePath: taskPaths ? taskPaths.evidencePath : null,
      evidence: null,
      config,
    };
  } finally {
    if (lockAcquired && taskPaths && attemptId) {
      releaseTaskLock(taskPaths.lockPath, attemptId);
    }
  }
}

function checkReleaseReadiness(options = {}) {
  const { targetDir, taskId, lockStaleMs } = options;

  const taskPaths = resolveTaskPaths(targetDir, taskId);
  if (!taskPaths.ok) {
    return { ready: false, code: taskPaths.code, reason: taskPaths.message, taskId: taskId || null };
  }

  const loaded = loadVerifyConfig(targetDir);
  if (!loaded.ok) {
    return { ready: false, code: loaded.code, reason: loaded.message, taskId: taskPaths.taskId };
  }

  if (loaded.requiredChecks.length === 0) {
    return {
      ready: false,
      code: 'MISSING_VERIFY_CONFIG',
      reason: 'No required verify commands configured in .agents/config.json.',
      taskId: taskPaths.taskId,
    };
  }

  const currentSnapshot = captureCheckoutSnapshot(targetDir);
  if (!currentSnapshot.ok) {
    return { ready: false, code: currentSnapshot.code, reason: currentSnapshot.message, taskId: taskPaths.taskId };
  }

  const lockInfo = inspectTaskLock(taskPaths.lockPath, lockStaleMs);
  if (lockInfo.state === 'ACTIVE') {
    return {
      ready: false,
      code: 'VERIFICATION_IN_PROGRESS',
      reason: `Verification is currently running for task "${taskPaths.taskId}" (pid ${lockInfo.lock?.pid ?? 'unknown'}).`,
      taskId: taskPaths.taskId,
    };
  }
  if (lockInfo.state === 'ABANDONED') {
    return {
      ready: false,
      code: 'VERIFICATION_INTERRUPTED',
      reason: `Previous verification attempt for task "${taskPaths.taskId}" was interrupted (abandoned lock). Re-run verify --record-qa.`,
      taskId: taskPaths.taskId,
    };
  }

  if (!fs.existsSync(taskPaths.evidencePath)) {
    return {
      ready: false,
      code: 'MISSING_EVIDENCE',
      reason: `No QA evidence found at .agent-work/${taskPaths.taskId}/${EVIDENCE_FILENAME}.`,
      taskId: taskPaths.taskId,
    };
  }

  let evidence;
  try {
    evidence = JSON.parse(fs.readFileSync(taskPaths.evidencePath, 'utf8'));
  } catch (err) {
    return {
      ready: false,
      code: 'MALFORMED_EVIDENCE',
      reason: `QA evidence file is invalid JSON: ${err.message}`,
      taskId: taskPaths.taskId,
    };
  }

  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return {
      ready: false,
      code: 'MALFORMED_EVIDENCE',
      reason: 'QA evidence file must contain a JSON object.',
      taskId: taskPaths.taskId,
    };
  }

  if (evidence.schemaVersion !== QA_EVIDENCE_SCHEMA_VERSION) {
    return {
      ready: false,
      code: 'UNSUPPORTED_SCHEMA',
      reason: `Unsupported QA evidence schemaVersion (${String(evidence.schemaVersion)}); expected ${QA_EVIDENCE_SCHEMA_VERSION}. Re-run verify --record-qa.`,
      taskId: taskPaths.taskId,
    };
  }

  if (evidence.taskId !== taskPaths.taskId) {
    return {
      ready: false,
      code: 'TASK_MISMATCH',
      reason: `QA evidence belongs to task "${String(evidence.taskId)}", not "${taskPaths.taskId}".`,
      taskId: taskPaths.taskId,
    };
  }

  if (evidence.status === 'IN_PROGRESS') {
    return {
      ready: false,
      code: 'VERIFICATION_INTERRUPTED',
      reason: 'QA evidence is still marked IN_PROGRESS (previous run did not complete). Re-run verify --record-qa.',
      taskId: taskPaths.taskId,
    };
  }

  if (evidence.status !== 'PASS') {
    const detail = evidence.failureReason || evidence.failureCode || `status=${String(evidence.status)}`;
    return {
      ready: false,
      code: 'VERIFICATION_FAILED',
      reason: `Latest QA run did not pass (${detail}).`,
      failureCode: evidence.failureCode || null,
      taskId: taskPaths.taskId,
    };
  }

  if (!evidence.guardrails || evidence.guardrails.status !== 'PASS') {
    return {
      ready: false,
      code: 'GUARDRAILS_FAILED',
      reason: 'QA evidence does not record passing guardrails.',
      taskId: taskPaths.taskId,
    };
  }

  const reqMatch = Array.isArray(evidence.requiredChecks)
    && evidence.requiredChecks.length === loaded.requiredChecks.length
    && evidence.requiredChecks.every((cmd, i) => cmd === loaded.requiredChecks[i]);

  if (evidence.configDigest !== loaded.configDigest || !reqMatch) {
    return {
      ready: false,
      code: 'CONFIG_CHANGED',
      reason: 'Verification configuration or required checks changed since QA evidence was recorded.',
      taskId: taskPaths.taskId,
    };
  }

  const checksValid = Array.isArray(evidence.checks)
    && evidence.checks.length === loaded.requiredChecks.length
    && evidence.checks.every((chk, i) => (
      chk
      && typeof chk === 'object'
      && chk.command === loaded.requiredChecks[i]
      && chk.status === 'PASS'
      && chk.exitCode === 0
      && !chk.timedOut
      && !chk.signal
    ));

  if (!checksValid) {
    return {
      ready: false,
      code: 'INCOMPLETE_CHECKS',
      reason: 'QA evidence is missing passing results for one or more required checks.',
      taskId: taskPaths.taskId,
    };
  }

  if (!evidence.git || evidence.git.head !== currentSnapshot.head) {
    const pinnedHead = evidence.git && typeof evidence.git.head === 'string' ? evidence.git.head.slice(0, 7) : 'unknown';
    return {
      ready: false,
      code: 'STALE_HEAD',
      reason: `Git HEAD moved since QA passed (evidence ${pinnedHead} !== current ${currentSnapshot.head.slice(0, 7)}).`,
      taskId: taskPaths.taskId,
    };
  }

  if (evidence.git.checkoutFingerprint !== currentSnapshot.checkoutFingerprint) {
    return {
      ready: false,
      code: 'STALE_CHECKOUT',
      reason: 'Checkout contents, untracked files, or staged changes differ from the candidate that passed QA.',
      taskId: taskPaths.taskId,
    };
  }

  return {
    ready: true,
    code: 'READY',
    reason: null,
    taskId: taskPaths.taskId,
    head: currentSnapshot.head,
    branch: currentSnapshot.branch,
    checkoutFingerprint: currentSnapshot.checkoutFingerprint,
    checksCount: evidence.checks.length,
    completedAt: evidence.completedAt,
    evidencePath: taskPaths.evidencePath,
  };
}

module.exports = {
  QA_EVIDENCE_SCHEMA_VERSION,
  EVIDENCE_FILENAME,
  LOCK_FILENAME,
  DEFAULT_LOCK_STALE_MS,
  DEFAULT_CORRUPT_LOCK_GRACE_MS,
  DEFAULT_OUTPUT_TAIL_BYTES,
  matchesPattern,
  resolveTaskPaths,
  loadVerifyConfig,
  captureCheckoutSnapshot,
  captureCheckoutPatch,
  writeJsonAtomic,
  inspectTaskLock,
  acquireTaskLock,
  releaseTaskLock,
  evaluateGuardrails,
  evaluateCommandOutcome,
  normalizeProcessExitCode,
  runVerification,
  checkReleaseReadiness,
};
