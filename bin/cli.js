#!/usr/bin/env node

/**
 * agent-harness CLI
 * Production-grade agentic harness scaffolding tool.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');
const releaseEvidence = require('./lib/release-evidence');

// ANSI Color Helpers
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  gray: '\x1b[90m',
  red: '\x1b[31m',
};

const PKG_ROOT = path.resolve(__dirname, '..');
const PKG_VERSION = require(path.join(PKG_ROOT, 'package.json')).version;
const TEMPLATES_ROOT = path.join(PKG_ROOT, 'templates');
const SKILLS_ROOT = path.join(PKG_ROOT, 'skills');

const STACKS = {
  'nextjs': {
    name: 'Next.js (App Router, React, Tailwind, shadcn/ui)',
    category: 'frontend',
    path: path.join(TEMPLATES_ROOT, 'frontend', 'nextjs'),
    verify: ['npx tsc --noEmit', 'npm run lint'],
  },
  'laravel': {
    name: 'Laravel 12 / PHP 8.3 (Full-Stack API & Blade/Tailwind)',
    category: 'backend',
    path: path.join(TEMPLATES_ROOT, 'backend', 'laravel'),
    verify: ['php artisan test'],
  },
  'node-typescript': {
    name: 'Node.js & TypeScript (Clean Architecture, Express/Nest/Fastify, Zod)',
    category: 'backend',
    path: path.join(TEMPLATES_ROOT, 'backend', 'node-typescript'),
    verify: ['npx tsc --noEmit', 'npm test'],
  },
  'python-fastapi': {
    name: 'Python FastAPI (Pydantic v2, SQLAlchemy 2.0, pytest)',
    category: 'backend',
    path: path.join(TEMPLATES_ROOT, 'backend', 'python-fastapi'),
    verify: ['ruff check .', 'pytest'],
  },
  'base-only': {
    name: 'Base Universal Harness (Language-agnostic multi-agent pipeline)',
    category: 'core',
    path: null,
    verify: [],
  }
};

function buildTemplateContext(targetDir, projectName, stack, options = {}) {
  const { includeSamples = false } = options;
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';
  const isoNow = new Date().toISOString();

  const stackDefaults = {
    nextjs: {
      PRIMARY_STACK: 'TypeScript / Node.js (Next.js App Router)',
      PRIMARY_LANGUAGE: 'TypeScript',
      FRAMEWORK: 'Next.js (App Router)',
      DATABASE_CACHE: 'Configure in .agents/memory/conventions.md',
      AUTH_SYSTEM: 'Configure in .agents/memory/conventions.md',
      AUTH_MECHANISM: 'session / role-based auth',
      TESTING_FRAMEWORK: 'Playwright / Vitest / Node test runner',
      CORE_DOMAIN_DIR: 'lib/ / src/',
      SERVICES_DIR: 'services/ / actions/',
      SERVICE_DIR: 'services/',
      API_DIR: 'app/api/',
      CONTROLLER_DIR: 'app/api/',
      MODELS_DIR: 'models/ / prisma/',
      MODEL_DIR: 'models/',
      TEST_COMMAND: 'npm test',
      TEST_RUNNER_COMMAND: 'npm test',
      TEST_RUN_SINGLE_COMMAND: 'npx vitest run <path>',
      TEST_FRAMEWORK: 'Vitest / Playwright',
      LINT_COMMAND: 'npm run lint',
      BUILD_COMMAND: 'npm run build',
      ORM_OR_DATA_LAYER: 'Prisma / Drizzle',
      AVAILABLE_FACTORIES: 'test fixtures/factories',
    },
    laravel: {
      PRIMARY_STACK: 'PHP 8.3 / Laravel',
      PRIMARY_LANGUAGE: 'PHP',
      FRAMEWORK: 'Laravel',
      DATABASE_CACHE: 'MySQL / PostgreSQL + Redis',
      AUTH_SYSTEM: 'Sanctum / Passport / Policies',
      AUTH_MECHANISM: 'policies, gates, and role middleware',
      TESTING_FRAMEWORK: 'PHPUnit / Pest (`php artisan test`)',
      CORE_DOMAIN_DIR: 'app/Domain/',
      SERVICES_DIR: 'app/Services/',
      SERVICE_DIR: 'app/Services/',
      API_DIR: 'app/Http/Controllers/',
      CONTROLLER_DIR: 'app/Http/Controllers/',
      MODELS_DIR: 'app/Models/',
      MODEL_DIR: 'app/Models/',
      TEST_COMMAND: 'php artisan test',
      TEST_RUNNER_COMMAND: 'php artisan test',
      TEST_RUN_SINGLE_COMMAND: 'php artisan test <path>',
      TEST_FRAMEWORK: 'PHPUnit / Pest',
      LINT_COMMAND: './vendor/bin/pint --test',
      BUILD_COMMAND: 'npm run build',
      ORM_OR_DATA_LAYER: 'Eloquent ORM',
      AVAILABLE_FACTORIES: 'database/factories/',
    },
    'node-typescript': {
      PRIMARY_STACK: 'TypeScript / Node.js',
      PRIMARY_LANGUAGE: 'TypeScript',
      FRAMEWORK: 'Node.js / Express / Fastify / NestJS',
      DATABASE_CACHE: 'PostgreSQL / Redis',
      AUTH_SYSTEM: 'JWT / Session / RBAC',
      AUTH_MECHANISM: 'middleware guards and RBAC',
      TESTING_FRAMEWORK: 'Vitest / Node test runner',
      CORE_DOMAIN_DIR: 'src/domain/',
      SERVICES_DIR: 'src/services/',
      SERVICE_DIR: 'src/services/',
      API_DIR: 'src/routes/ / src/controllers/',
      CONTROLLER_DIR: 'src/controllers/',
      MODELS_DIR: 'src/models/',
      MODEL_DIR: 'src/models/',
      TEST_COMMAND: 'npm test',
      TEST_RUNNER_COMMAND: 'npm test',
      TEST_RUN_SINGLE_COMMAND: 'npx vitest run <path>',
      TEST_FRAMEWORK: 'Vitest',
      LINT_COMMAND: 'npx tsc --noEmit && npm run lint',
      BUILD_COMMAND: 'npm run build',
      ORM_OR_DATA_LAYER: 'Prisma / Drizzle / TypeORM',
      AVAILABLE_FACTORIES: 'tests/fixtures/',
    },
    'python-fastapi': {
      PRIMARY_STACK: 'Python 3.11+ / FastAPI',
      PRIMARY_LANGUAGE: 'Python',
      FRAMEWORK: 'FastAPI + Pydantic v2',
      DATABASE_CACHE: 'PostgreSQL + SQLAlchemy 2.0',
      AUTH_SYSTEM: 'OAuth2 / JWT dependencies',
      AUTH_MECHANISM: 'FastAPI security dependencies',
      TESTING_FRAMEWORK: 'pytest',
      CORE_DOMAIN_DIR: 'app/domain/',
      SERVICES_DIR: 'app/services/',
      SERVICE_DIR: 'app/services/',
      API_DIR: 'app/api/',
      CONTROLLER_DIR: 'app/api/',
      MODELS_DIR: 'app/models/',
      MODEL_DIR: 'app/models/',
      TEST_COMMAND: 'pytest',
      TEST_RUNNER_COMMAND: 'pytest',
      TEST_RUN_SINGLE_COMMAND: 'pytest <path>',
      TEST_FRAMEWORK: 'pytest',
      LINT_COMMAND: 'ruff check .',
      BUILD_COMMAND: 'python -m compileall app',
      ORM_OR_DATA_LAYER: 'SQLAlchemy 2.0 async',
      AVAILABLE_FACTORIES: 'tests/conftest.py',
    },
    'base-only': {
      PRIMARY_STACK: 'Detect from repository (update in AGENTS.md)',
      PRIMARY_LANGUAGE: 'Primary language',
      FRAMEWORK: 'Project framework',
      DATABASE_CACHE: 'Database / cache (update if applicable)',
      AUTH_SYSTEM: 'Project auth / permissions',
      AUTH_MECHANISM: 'existing project auth and permission checks',
      TESTING_FRAMEWORK: 'Project test suite',
      CORE_DOMAIN_DIR: 'src/',
      SERVICES_DIR: 'src/services/ (or lib/)',
      SERVICE_DIR: 'src/services/',
      API_DIR: 'src/routes/ (or app/)',
      CONTROLLER_DIR: 'src/controllers/',
      MODELS_DIR: 'src/models/',
      MODEL_DIR: 'src/models/',
      TEST_COMMAND: 'npm test',
      TEST_RUNNER_COMMAND: 'npm test',
      TEST_RUN_SINGLE_COMMAND: 'run targeted test file',
      TEST_FRAMEWORK: 'Project test runner',
      LINT_COMMAND: 'npm run lint',
      BUILD_COMMAND: 'npm run build',
      ORM_OR_DATA_LAYER: 'Project data layer',
      AVAILABLE_FACTORIES: 'project test fixtures',
    },
  };

  const d = stackDefaults[stack] || stackDefaults['base-only'];
  const scanned = scanRepoStructure(targetDir, stack, { includeSamples });
  const flags = {
    HAS_TENANCY: false,
    IS_OOP: stack === 'laravel',
    HAS_QUEUES: stack === 'laravel',
  };

  const mergedStack = {
    ...d,
    ...(scanned.dirs.domain ? { CORE_DOMAIN_DIR: scanned.dirs.domain } : {}),
    ...(scanned.dirs.services ? { SERVICES_DIR: scanned.dirs.services, SERVICE_DIR: scanned.dirs.services } : {}),
    ...(scanned.dirs.api ? { API_DIR: scanned.dirs.api } : {}),
    ...(scanned.dirs.controllers ? { CONTROLLER_DIR: scanned.dirs.controllers } : (scanned.dirs.api ? { CONTROLLER_DIR: scanned.dirs.api } : {})),
    ...(scanned.dirs.models ? { MODELS_DIR: scanned.dirs.models, MODEL_DIR: scanned.dirs.models } : {}),
  };

  const wrappedStack = Object.fromEntries(
    Object.entries(mergedStack).map(([k, v]) => [`{{${k}}}`, v])
  );

  const replacements = {
    '{{PROJECT_NAME}}': projectName,
    '{{PROJECT_SLUG}}': slug,
    '{{WORKSPACE_ROOT}}': targetDir.replace(/\\/g, '/'),
    '{{ISO_TIMESTAMP}}': isoNow,
    '{{TARGET_BRANCHES}}': 'main, dev',
    '{{PRIMARY_KEY_STRATEGY}}': 'Match existing repository primary key strategy',
    '{{MONEY_PRECISION_RULE}}': 'Avoid raw floating-point arithmetic for currency; use integer cents or fixed rounding',
    '{{TRANSACTION_RULE}}': 'Wrap multi-step state mutations in atomic transactions',
    '{{LAYERING_RULE}}': 'Keep transport/UI thin and isolate domain logic in services/lib',
    '{{TENANCY_MODEL}}': 'tenant / organization scope',
    '{{TENANCY_RULE}}': 'Enforce tenant isolation on every query and mutation',
    '{{TEST_INVARIANTS}}': 'Test happy paths, boundary/malformed inputs, and regression guards',
    '{{CANONICAL_FEATURE_FILE}}': scanned.files.api || '<e.g. src/app/... or app/Http/Controllers/...>',
    '{{CANONICAL_API_FILE}}': scanned.files.apiClient || '<e.g. src/services/api.ts or lib/api.ts>',
    '{{CANONICAL_SERVICE_FILE}}': scanned.files.services || '<e.g. src/services/... or app/Actions/...>',
    '{{CANONICAL_MODEL_FILE}}': scanned.files.models || '<e.g. prisma/schema.prisma or app/Models/...>',
    '{{CANONICAL_TEST_FILE}}': scanned.files.tests || '<e.g. tests/Feature/... or e2e/...>',
    ...wrappedStack,
  };

  return { replacements, flags };
}

function isSafeMarkdownCellPath(relPath) {
  return Boolean(relPath) && !/[\r\n|`[\]<>{}\\]/.test(relPath);
}

function resolveInsideRealRoot(candidatePath, realRoot) {
  try {
    const realCandidate = fs.realpathSync(candidatePath);
    const rel = path.relative(realRoot, realCandidate);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
      return realCandidate;
    }
  } catch (err) {
    if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP'].includes(err.code)) {
      throw err;
    }
  }
  return null;
}

function tryStatDir(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch (err) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(err.code)) {
      return false;
    }
    throw err;
  }
}

function isTestFileName(name, stack) {
  const lower = name.toLowerCase();
  if (lower === 'conftest.py' || /^(setup|helper|helpers|fixture|fixtures)\./i.test(lower)) return false;
  if (stack === 'python-fastapi') return /^test_.*\.py$|_test\.py$/i.test(name);
  if (stack === 'laravel') return /Test\.php$/i.test(name);
  return /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(name) || /^test-.*\.(js|cjs|mjs|ts)$/i.test(name);
}

function isApiClientFileName(name) {
  return /(api|client|fetch|http)/i.test(name) && !/\.(test|spec)\./i.test(name);
}

function findFirstCodeFile(dirPath, realRoot, predicate = null) {
  const codeExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.php', '.py', '.prisma']);
  const realDir = resolveInsideRealRoot(dirPath, realRoot);
  if (!realDir) return null;

  let entries = [];
  try {
    entries = fs.readdirSync(realDir, { withFileTypes: true });
  } catch (err) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(err.code)) return null;
    throw err;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(realDir, entry.name);
    const realFile = resolveInsideRealRoot(full, realRoot);
    if (!realFile) continue;
    try {
      if (!fs.statSync(realFile).isFile()) continue;
    } catch (err) {
      continue;
    }
    if (!codeExts.has(path.extname(entry.name).toLowerCase())) continue;
    if (predicate && !predicate(entry.name, realFile)) continue;
    const rel = path.relative(realRoot, realFile).split(path.sep).join('/');
    if (isSafeMarkdownCellPath(rel)) return rel;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (['node_modules', '.git', '.agents', 'dist', 'build', 'vendor', '__pycache__'].includes(entry.name)) continue;
    const sub = path.join(realDir, entry.name);
    const realSub = resolveInsideRealRoot(sub, realRoot);
    if (!realSub || !tryStatDir(realSub)) continue;
    const nested = findFirstCodeFile(realSub, realRoot, predicate);
    if (nested) return nested;
  }
  return null;
}

function getStackCandidates(stack) {
  const byStack = {
    laravel: {
      domain: ['app/Domain', 'app/Actions', 'src/domain', 'app'],
      services: ['app/Services', 'app/Actions', 'services', 'lib'],
      api: ['app/Http/Controllers', 'routes', 'app/api'],
      controllers: ['app/Http/Controllers'],
      apiClient: ['resources/js/services', 'resources/js/lib', 'resources/js/api'],
      models: ['app/Models', 'models', 'prisma'],
      tests: ['tests/Feature', 'tests/Unit', 'tests', 'e2e'],
    },
    'python-fastapi': {
      domain: ['app/domain', 'domain', 'src/domain', 'src/core'],
      services: ['app/services', 'src/services', 'services', 'src/lib', 'lib'],
      api: ['app/api', 'app/routers', 'src/routes', 'routes'],
      controllers: ['app/api', 'app/routers'],
      apiClient: ['app/clients', 'src/clients'],
      models: ['app/models', 'models', 'src/models', 'src/schema'],
      tests: ['tests', 'test'],
    },
    nextjs: {
      domain: ['src/domain', 'domain', 'src/core', 'src'],
      services: ['src/services', 'services', 'src/lib', 'lib', 'actions'],
      api: ['app/api', 'src/app/api', 'app', 'src/app', 'src/routes'],
      controllers: ['app/api', 'src/app/api'],
      apiClient: ['services', 'src/services', 'lib/api', 'src/lib/api', 'lib', 'src/lib'],
      models: ['prisma', 'models', 'src/models', 'src/schema'],
      tests: ['e2e', 'tests', '__tests__', 'test'],
    },
    'node-typescript': {
      domain: ['src/domain', 'domain', 'src/core', 'src'],
      services: ['src/services', 'src/application', 'services', 'src/lib', 'lib'],
      api: ['src/routes', 'src/interfaces', 'src/controllers', 'routes'],
      controllers: ['src/controllers', 'src/interfaces'],
      apiClient: ['src/clients', 'src/services'],
      models: ['prisma', 'src/models', 'src/entities', 'src/schema', 'models'],
      tests: ['tests', 'test', '__tests__', 'e2e'],
    },
  };
  return byStack[stack] || {
    domain: ['src/domain', 'app/Domain', 'domain', 'src/core', 'src'],
    services: ['src/services', 'app/Services', 'app/services', 'services', 'src/lib', 'lib'],
    api: ['app/api', 'src/app/api', 'src/routes', 'src/controllers', 'app/Http/Controllers', 'app/routers', 'routes'],
    controllers: ['src/controllers', 'app/Http/Controllers', 'app/api'],
    apiClient: ['src/services', 'services', 'src/lib', 'lib'],
    models: ['prisma', 'app/Models', 'app/models', 'src/models', 'models', 'src/entities', 'src/schema'],
    tests: ['tests', 'test', '__tests__', 'e2e', 'tests/Feature', 'tests/Unit'],
  };
}

function scanRepoStructure(targetDir, stack = 'base-only', options = {}) {
  const { includeSamples = false } = options;
  let realRoot;
  try {
    realRoot = fs.realpathSync(targetDir);
  } catch {
    return { dirs: {}, files: {} };
  }

  const candidates = getStackCandidates(stack);
  const dirs = {};
  const files = {};
  const sampleKeys = new Set(['services', 'api', 'apiClient', 'models', 'tests']);

  for (const [key, relList] of Object.entries(candidates)) {
    for (const rel of relList) {
      const full = path.join(realRoot, rel);
      const realCandidate = resolveInsideRealRoot(full, realRoot);
      if (!realCandidate || !tryStatDir(realCandidate)) continue;

      if (!dirs[key]) {
        dirs[key] = rel.endsWith('/') ? rel : `${rel}/`;
      }
      if (includeSamples && sampleKeys.has(key) && !files[key]) {
        const predicate = key === 'tests'
          ? (name) => isTestFileName(name, stack)
          : key === 'apiClient'
            ? (name) => isApiClientFileName(name)
            : null;
        const sample = findFirstCodeFile(realCandidate, realRoot, predicate);
        if (sample) files[key] = sample;
      }
      if (dirs[key] && (!includeSamples || !sampleKeys.has(key) || files[key])) {
        break;
      }
    }
  }
  return { dirs, files };
}

function renderTemplate(content, context, destFile) {
  const normalized = destFile.replace(/\\/g, '/');
  // Blank per-task form templates under .agents/templates/ intentionally keep runtime {{TASK_ID}}
  if (normalized.includes('/.agents/templates/')) {
    return content
      .split('{{PROJECT_NAME}}').join(context.replacements['{{PROJECT_NAME}}'] || '')
      .split('{{WORKSPACE_ROOT}}').join(context.replacements['{{WORKSPACE_ROOT}}'] || '');
  }

  let out = content;
  // Evaluate {{#IF FLAG}}...{{/IF}}
  out = out.replace(/\{\{#IF ([A-Z0-9_]+)\}\}([\s\S]*?)\{\{\/IF\}\}/g, (_, flag, body) => {
    return context.flags[flag] ? body.trim() : '';
  });

  // Clean empty Mustache section blocks in starter catalogs/domain chunks
  out = out.replace(/\{\{#(DOMAIN_SERVICES|DOMAIN_MODELS|DOMAIN_SERVICE_ROWS|DOMAIN_MODEL_ROWS|DOMAIN_INVARIANTS|DISCOVERED_SERVICES_BY_DOMAIN|DISCOVERED_MODEL_CLUSTERS)\}\}[\s\S]*?\{\{\/\1\}\}/g, '');

  // Strip standalone empty-row markers
  out = out.replace(/^[ \t]*\{\{#(DOMAIN_ROUTING_ROWS|DOMAIN_TAG_LIST|ROUTER_DOMAIN_ROWS|RECENT_CHANGE_ROWS|EXTRA_CONVENTIONS|EXTRA_DOMAIN_SECTIONS)\}\}[ \t]*\r?\n?/gm, '');

  // Apply scalar replacements
  for (const [key, value] of Object.entries(context.replacements)) {
    out = out.split(key).join(value);
  }

  // Clean remaining starter placeholders in catalog/domain starter templates
  if (normalized.includes('/.agents/memory/domains/') || normalized.includes('/.agents/memory/catalogs/')) {
    out = out.replace(/\{\{[A-Z0-9_]+\}\}/g, 'TBD');
  }

  return out;
}

function copyRecursiveSync(src, dest, context = { replacements: {}, flags: {} }, options = {}) {
  const { overwrite = true } = options;
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats.isDirectory();

  if (isDirectory) {
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    fs.readdirSync(src).forEach((childItemName) => {
      copyRecursiveSync(
        path.join(src, childItemName),
        path.join(dest, childItemName),
        context,
        options
      );
    });
  } else if (exists) {
    // Read and apply template replacements
    const ext = path.extname(src).toLowerCase();
    const isText = ['.md', '.ts', '.js', '.json', '.php', '.py', '.yml', '.yaml', '.txt'].includes(ext);

    let destFile = dest;
    // Strip .template from target filename if present
    if (destFile.endsWith('.template.md')) {
      destFile = destFile.replace('.template.md', '.md');
    } else if (destFile.endsWith('.template.ts')) {
      destFile = destFile.replace('.template.ts', '.ts');
    } else if (destFile.endsWith('.template.php')) {
      destFile = destFile.replace('.template.php', '.php');
    }

    if (!overwrite && fs.existsSync(destFile)) {
      return;
    }

    if (isText) {
      const raw = fs.readFileSync(src, 'utf8');
      const content = renderTemplate(raw, context, destFile);
      fs.writeFileSync(destFile, content, 'utf8');
    } else {
      fs.copyFileSync(src, destFile);
    }
  }
}

function hasCommand(cmd) {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(checker, [cmd], { stdio: 'ignore' });
  return res.status === 0;
}

function hasPkgDep(targetDir, depNames) {
  const pkgPath = path.join(targetDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    return depNames.some(d => Boolean(allDeps[d]));
  } catch (e) {
    return false;
  }
}

function tryLinkSkills(targetDir, linkDir) {
  try {
    const parent = path.dirname(linkDir);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
    if (!fs.existsSync(linkDir)) {
      const linkType = process.platform === 'win32' ? 'junction' : 'dir';
      const targetSkills = path.join(targetDir, '.agents', 'skills');
      const linkTarget = process.platform === 'win32'
        ? targetSkills
        : path.relative(parent, targetSkills);
      fs.symlinkSync(linkTarget, linkDir, linkType);
      return true;
    }
  } catch (e) {
    // Graceful fallback when symlink permissions are restricted
  }
  return false;
}

function detectVerifyCommands(targetDir, stack, standardsMode) {
  const fallback = STACKS[stack]?.verify || [];
  if (standardsMode !== 'existing') return fallback;

  if (stack === 'laravel') {
    const detected = ['php artisan test'];
    const composerPath = path.join(targetDir, 'composer.json');
    if (fs.existsSync(composerPath)) {
      try {
        const comp = JSON.parse(fs.readFileSync(composerPath, 'utf8'));
        const deps = { ...(comp.require || {}), ...(comp['require-dev'] || {}) };
        if (deps['laravel/pint'] || fs.existsSync(path.join(targetDir, 'vendor', 'bin', 'pint'))) {
          detected.push('./vendor/bin/pint --test');
        }
        if (deps['phpstan/phpstan'] || deps['larastan/larastan'] || deps['nunomaduro/larastan'] || fs.existsSync(path.join(targetDir, 'vendor', 'bin', 'phpstan'))) {
          detected.push('./vendor/bin/phpstan analyse');
        }
      } catch (e) {}
    }
    const pkgPath = path.join(targetDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg.scripts?.lint) detected.push('npm run lint');
      } catch (e) {}
    }
    return detected;
  }

  if (!['nextjs', 'node-typescript'].includes(stack)) {
    return fallback;
  }
  const pkgPath = path.join(targetDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return fallback;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const scripts = pkg.scripts || {};
    const detected = [];
    if (scripts.typecheck) detected.push('npm run typecheck');
    if (scripts.lint) detected.push('npm run lint');
    if (scripts.test && !/no test specified/i.test(scripts.test)) detected.push('npm test');
    return detected.length > 0 ? detected : fallback;
  } catch (e) {
    return fallback;
  }
}

function detectMonorepoWorkspaces(targetDir) {
  const candidates = [];
  const directNames = ['frontend', 'backend', 'web', 'api', 'server', 'client'];
  for (const name of directNames) {
    const full = path.join(targetDir, name);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      candidates.push(name);
    }
  }
  for (const group of ['apps', 'packages', 'services']) {
    const groupDir = path.join(targetDir, group);
    if (!fs.existsSync(groupDir) || !fs.statSync(groupDir).isDirectory()) continue;
    for (const child of fs.readdirSync(groupDir)) {
      if (['node_modules', '.git', '.next', 'dist', 'vendor'].includes(child)) continue;
      const full = path.join(groupDir, child);
      if (fs.statSync(full).isDirectory()) {
        candidates.push(`${group}/${child}`);
      }
    }
  }

  const workspaces = [];
  for (const rel of candidates.sort()) {
    const abs = path.join(targetDir, rel);
    const stack = detectProjectStack(abs);
    if (stack) {
      workspaces.push({ path: rel.replace(/\\/g, '/'), stack });
    }
  }
  return workspaces;
}

function scopeVerifyCommand(cmd, relPath) {
  if (cmd.startsWith('npm run ')) return `npm --prefix ${relPath} run ${cmd.slice(8)}`;
  if (cmd === 'npm test') return `npm --prefix ${relPath} test`;
  if (cmd.startsWith('npx ')) return `npm --prefix ${relPath} exec -- ${cmd.slice(4)}`;
  if (cmd === 'pytest') return `pytest ${relPath}`;
  if (cmd === 'ruff check .') return `ruff check ${relPath}`;
  if (cmd === 'php artisan test') return `php ${relPath}/artisan test`;
  if (cmd.startsWith('./vendor/bin/')) return `${relPath}/${cmd.slice(2)}`;
  return cmd;
}

function detectProjectStack(targetDir) {
  if (fs.existsSync(path.join(targetDir, 'composer.json'))) {
    return 'laravel';
  }
  if (fs.existsSync(path.join(targetDir, 'package.json'))) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(targetDir, 'package.json'), 'utf8'));
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (deps['next']) return 'nextjs';
      if (deps['typescript']) return 'node-typescript';
    } catch (e) {}
    return 'node-typescript';
  }
  if (fs.existsSync(path.join(targetDir, 'requirements.txt')) || fs.existsSync(path.join(targetDir, 'pyproject.toml'))) {
    return 'python-fastapi';
  }
  return null;
}

function promptQuestion(query) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => rl.question(query, (ans) => {
    rl.close();
    resolve(ans.trim());
  }));
}

async function handleInit(args) {
  const targetDir = process.cwd();
  const projectName = path.basename(targetDir);

  console.log(`\n${c.bold}${c.cyan}========================================${c.reset}`);
  console.log(`${c.bold}${c.green}   AGENT HARNESS INITIALIZER v${PKG_VERSION}     ${c.reset}`);
  console.log(`${c.bold}${c.cyan}========================================${c.reset}\n`);

  let selectedStacks = [];
  let detectedWorkspaces = detectMonorepoWorkspaces(targetDir);

  // Check flag argument: --stack <name[,name2]>
  const stackFlagIndex = args.indexOf('--stack');
  if (stackFlagIndex !== -1 && args[stackFlagIndex + 1]) {
    const rawList = args[stackFlagIndex + 1].toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    selectedStacks = [...new Set(rawList.filter(s => STACKS[s]))];
  }

  // Auto-detect monorepo or single stack
  const detected = detectProjectStack(targetDir);
  if (selectedStacks.length === 0 && detectedWorkspaces.length >= 2) {
    const wsStacks = [...new Set(detectedWorkspaces.map(w => w.stack))];
    console.log(`${c.yellow}→ Auto-detected monorepo workspaces:${c.reset} ${c.bold}${detectedWorkspaces.map(w => `${w.path} (${w.stack})`).join(', ')}${c.reset}`);
    const ans = await promptQuestion(`Use detected stacks (${wsStacks.join(', ')})? [Y/n]: `);
    if (ans.toLowerCase() !== 'n') {
      selectedStacks = wsStacks;
    }
  } else if (selectedStacks.length === 0 && detected) {
    console.log(`${c.yellow}→ Auto-detected project signature:${c.reset} ${c.bold}${detected}${c.reset}`);
    const ans = await promptQuestion(`Use detected stack (${detected})? [Y/n]: `);
    if (ans.toLowerCase() !== 'n') {
      selectedStacks = [detected];
    }
  }

  // Interactive selection if not decided
  if (selectedStacks.length === 0) {
    console.log(`Select the harness template for your codebase:\n`);
    const stackKeys = Object.keys(STACKS);
    stackKeys.forEach((key, index) => {
      console.log(`  ${c.bold}[${index + 1}]${c.reset} ${c.cyan}${key.padEnd(16)}${c.reset} - ${STACKS[key].name}`);
    });
    console.log('');
    const choice = await promptQuestion(`Choose [1-${stackKeys.length}] (default: 1): `);
    const num = parseInt(choice, 10);
    if (!isNaN(num) && num >= 1 && num <= stackKeys.length) {
      selectedStacks = [stackKeys[num - 1]];
    } else {
      selectedStacks = [stackKeys[0]];
    }
  }

  const chosenStack = selectedStacks[0];

  // Choose Golden Standard mode: existing codebase references vs. greenfield starter examples
  let standardsMode = null;
  const modeFlagIndex = args.indexOf('--mode');
  if (modeFlagIndex !== -1 && args[modeFlagIndex + 1]) {
    const rawMode = args[modeFlagIndex + 1].toLowerCase();
    if (['existing', 'legacy'].includes(rawMode)) standardsMode = 'existing';
    else if (['greenfield', 'fresh'].includes(rawMode)) standardsMode = 'greenfield';
  }

  if (!standardsMode && process.stdin.isTTY && stackFlagIndex === -1) {
    console.log(`\nDoes this codebase already have existing coding standards/conventions?`);
    console.log(`  ${c.bold}[1]${c.reset} ${c.cyan}Yes${c.reset} (Existing codebase — reference your real files as the golden standard)`);
    console.log(`  ${c.bold}[2]${c.reset} ${c.cyan}No${c.reset}  (Fresh / greenfield — install starter golden examples for ${chosenStack})\n`);
    const modeAns = await promptQuestion(`Choose [1-2] (default: 1): `);
    standardsMode = modeAns === '2' ? 'greenfield' : 'existing';
  } else if (!standardsMode) {
    standardsMode = 'greenfield';
  }

  console.log(`\n${c.blue}→ Installing harness for:${c.reset} ${c.bold}${selectedStacks.map(s => STACKS[s].name).join(' + ')}${c.reset} ${c.gray}(mode: ${standardsMode})${c.reset}`);

  const replacements = buildTemplateContext(targetDir, projectName, chosenStack, {
    includeSamples: standardsMode === 'existing',
  });

  // 1. Install Base Harness
  const baseSource = path.join(TEMPLATES_ROOT, '_base', '.agents');
  const targetAgentsDir = path.join(targetDir, '.agents');

  console.log(`${c.gray}  • Deploying base agent roles & tiered memory...${c.reset}`);
  copyRecursiveSync(baseSource, targetAgentsDir, replacements);

  // 2. Install Root AGENTS.md if not present
  const baseAgentsMd = path.join(TEMPLATES_ROOT, '_base', 'AGENTS.template.md');
  const targetAgentsMd = path.join(targetDir, 'AGENTS.md');

  // Check if stack has specialized AGENTS.md
  const stackAgentsMd = STACKS[chosenStack].path
    ? path.join(STACKS[chosenStack].path, 'AGENTS.template.md')
    : null;

  if (!fs.existsSync(targetAgentsMd)) {
    console.log(`${c.gray}  • Creating root AGENTS.md...${c.reset}`);
    const mdSource = (stackAgentsMd && fs.existsSync(stackAgentsMd)) ? stackAgentsMd : baseAgentsMd;
    copyRecursiveSync(mdSource, targetAgentsMd, replacements);
    if (detectedWorkspaces.length >= 2 || selectedStacks.length > 1) {
      const wsLines = detectedWorkspaces.length > 0
        ? detectedWorkspaces.map(w => `- \`${w.path}/\` (\`${w.stack}\`)`).join('\n')
        : selectedStacks.map(s => `- \`${s}\``).join('\n');
      fs.appendFileSync(targetAgentsMd, `\n## Monorepo Workspaces\n${wsLines}\n`, 'utf8');
    }
  }

  // 3. Overlay Stack Templates (primary full overlay + secondary non-skill overlays, then workflow wrappers, then budget-safe secondary skills)
  selectedStacks.forEach((st, idx) => {
    if (!STACKS[st].path || !fs.existsSync(STACKS[st].path)) return;
    const stackAgentsSource = path.join(STACKS[st].path, '.agents');
    if (!fs.existsSync(stackAgentsSource)) return;

    if (idx === 0) {
      console.log(`${c.gray}  • Overlaying ${st} skills, scripts, and workflows...${c.reset}`);
      copyRecursiveSync(stackAgentsSource, targetAgentsDir, replacements);
      return;
    }

    console.log(`${c.gray}  • Overlaying ${st} roles, workflows, and budget-safe skills...${c.reset}`);
    for (const sub of ['agents', 'workflows', 'examples', 'scripts', 'templates']) {
      const srcSub = path.join(stackAgentsSource, sub);
      if (fs.existsSync(srcSub)) {
        copyRecursiveSync(srcSub, path.join(targetAgentsDir, sub), replacements);
      }
    }
  });

  syncWorkflowSkills(targetAgentsDir);

  selectedStacks.slice(1).forEach((st) => {
    if (!STACKS[st].path || !fs.existsSync(STACKS[st].path)) return;
    const secSkills = path.join(STACKS[st].path, '.agents', 'skills');
    if (!fs.existsSync(secSkills)) return;
    for (const sk of fs.readdirSync(secSkills)) {
      const skDir = path.join(secSkills, sk);
      if (!fs.statSync(skDir).isDirectory()) continue;
      const currentTokens = measureSkillTokens(targetAgentsDir).estSkillTokens;
      const candidateTokens = measureSingleSkillTokens(path.join(skDir, 'SKILL.md'));
      if (currentTokens + candidateTokens <= 1950) {
        copyRecursiveSync(skDir, path.join(targetAgentsDir, 'skills', sk), replacements);
      }
    }
  });

  // 3b. Configure Golden Examples according to standardsMode (existing vs. greenfield)
  const targetExamplesDir = path.join(targetAgentsDir, 'examples');
  if (standardsMode === 'existing') {
    if (fs.existsSync(targetExamplesDir)) {
      fs.readdirSync(targetExamplesDir).forEach(f => {
        if (f.startsWith('golden-')) {
          fs.unlinkSync(path.join(targetExamplesDir, f));
        }
      });
    } else {
      fs.mkdirSync(targetExamplesDir, { recursive: true });
    }
    copyRecursiveSync(
      path.join(TEMPLATES_ROOT, '_base', 'adapters', 'examples-legacy.template.md'),
      path.join(targetExamplesDir, 'README.md'),
      replacements
    );
  }

  // 4. Deploy Cross-Agent Thin Adapters (Claude Code, Cursor, VS Code Copilot)
  const adaptersFlagIndex = args.indexOf('--adapters');
  const adaptersRaw = (adaptersFlagIndex !== -1 && args[adaptersFlagIndex + 1])
    ? args[adaptersFlagIndex + 1].toLowerCase()
    : 'all';
  const enabledAdapters = adaptersRaw === 'none'
    ? []
    : adaptersRaw === 'all'
      ? ['claude', 'cursor', 'copilot']
      : adaptersRaw.split(',').map(s => s.trim()).filter(Boolean);

  const adaptersSrcDir = path.join(TEMPLATES_ROOT, '_base', 'adapters');
  const installedAdapters = ['antigravity', 'codex']; // Native AGENTS.md + .agents/ support

  if (enabledAdapters.includes('claude')) {
    const claudeMd = path.join(targetDir, 'CLAUDE.md');
    if (!fs.existsSync(claudeMd)) {
      copyRecursiveSync(path.join(adaptersSrcDir, 'CLAUDE.template.md'), claudeMd, replacements);
    }
    tryLinkSkills(targetDir, path.join(targetDir, '.claude', 'skills'));
    installedAdapters.push('claude');
  }

  if (enabledAdapters.includes('cursor')) {
    const cursorRuleDir = path.join(targetDir, '.cursor', 'rules');
    const cursorRuleFile = path.join(cursorRuleDir, 'agent-harness.mdc');
    if (!fs.existsSync(cursorRuleFile)) {
      if (!fs.existsSync(cursorRuleDir)) fs.mkdirSync(cursorRuleDir, { recursive: true });
      copyRecursiveSync(path.join(adaptersSrcDir, 'cursor-agent-harness.mdc'), cursorRuleFile, replacements);
    }
    tryLinkSkills(targetDir, path.join(targetDir, '.cursor', 'skills'));
    installedAdapters.push('cursor');
  }

  if (enabledAdapters.includes('copilot')) {
    const githubDir = path.join(targetDir, '.github');
    const copilotFile = path.join(githubDir, 'copilot-instructions.md');
    if (!fs.existsSync(copilotFile)) {
      if (!fs.existsSync(githubDir)) fs.mkdirSync(githubDir, { recursive: true });
      copyRecursiveSync(path.join(adaptersSrcDir, 'copilot-instructions.template.md'), copilotFile, replacements);
    }
    installedAdapters.push('copilot');
  }

  if (enabledAdapters.length > 0) {
    console.log(`${c.gray}  • Wired cross-agent adapters: ${installedAdapters.join(', ')}...${c.reset}`);
  }

  // 5. Write .agents/config.json
  let detectedVerify = [];
  if (detectedWorkspaces.length >= 2) {
    const seen = new Set();
    for (const ws of detectedWorkspaces) {
      const cmds = detectVerifyCommands(path.join(targetDir, ws.path), ws.stack, standardsMode);
      for (const cmd of cmds) {
        const scoped = scopeVerifyCommand(cmd, ws.path);
        if (!seen.has(scoped)) {
          seen.add(scoped);
          detectedVerify.push(scoped);
        }
      }
    }
  } else {
    detectedVerify = detectVerifyCommands(targetDir, chosenStack, standardsMode);
  }
  const mcpAudit = auditMcpConfigs(targetDir, null);
  const config = {
    version: PKG_VERSION,
    stack: chosenStack,
    ...(selectedStacks.length > 1 ? { stacks: selectedStacks } : {}),
    ...(detectedWorkspaces.length > 0 ? { workspaces: detectedWorkspaces } : {}),
    standardsMode,
    onboarded: false,
    adapters: installedAdapters,
    verify: detectedVerify,
    guardrails: {
      protectedPaths: ['.env', '*.pem', '*.key'],
      maxFilesChanged: 25,
      maxDiffLines: 1000,
    },
    registry: {
      skills: collectInstalledSkills(targetAgentsDir),
      mcpServers: mcpAudit.detectedServers,
    },
    installedAt: new Date().toISOString(),
    roles: [
      'architect',
      'code-reviewer',
      'implementation-engineer',
      'qa-validator',
      'release-manager',
      'task-context-builder'
    ],
  };
  fs.writeFileSync(path.join(targetAgentsDir, 'config.json'), JSON.stringify(config, null, 2), 'utf8');

  console.log(`\n${c.bold}${c.green}✔ Step 1 of 2 complete: Agent harness files scaffolded!${c.reset}\n`);
  console.log(`Summary of deployed assets:`);
  console.log(`  ${c.cyan}.agents/agents/${c.reset}              - 6 core role definitions`);
  console.log(`  ${c.cyan}.agents/memory/${c.reset}              - Tiered memory & system conventions`);
  console.log(`  ${c.cyan}.agents/examples/${c.reset}            - Canonical Golden Examples (Day-0 / model-independent baseline)`);
  console.log(`  ${c.cyan}.agents/workflows/${c.reset}           - Pipelines (exposed as slash-command skills in .agents/skills/, .claude/skills, .cursor/skills)`);
  console.log(`  ${c.cyan}.agents/rules/${c.reset}               - Engineering & QA test standards`);
  console.log(`  ${c.cyan}.agents/skills/${c.reset}              - Lean built-in Caveman (5) + Engineering (8) + stack skills`);
  console.log(`  ${c.cyan}AGENTS.md${c.reset}                    - Universal root entrypoint (Antigravity, Codex, OpenCode)`);
  if (enabledAdapters.includes('claude')) {
    console.log(`  ${c.cyan}CLAUDE.md + .claude/skills${c.reset}   - Claude Code adapter (linked to .agents/skills)`);
  }
  if (enabledAdapters.includes('cursor')) {
    console.log(`  ${c.cyan}.cursor/rules/agent-harness.mdc${c.reset} - Cursor adapter (linked to .agents/skills)`);
  }
  if (enabledAdapters.includes('copilot')) {
    console.log(`  ${c.cyan}.github/copilot-instructions.md${c.reset} - VS Code / GitHub Copilot adapter`);
  }
  console.log(`\n${c.bold}${c.green}✔ Ready across Antigravity, Claude Code, Codex, Cursor, and VS Code Copilot with zero duplication!${c.reset}`);
  console.log(`\n${c.bold}${c.yellow}🔒 Step 2 of 2 (Required — Complete Setup with Master Agent):${c.reset}`);
  if (standardsMode === 'existing') {
    console.log(`  Your harness is only half-configured until Master Agent scans your repo.`);
    console.log(`  1. Open your AI coding agent (Claude Code, Codex, Antigravity, Cursor, or Copilot) and run:`);
    console.log(`     ${c.cyan}"Read .agents/master-agent.md, scan this codebase, and ask me the onboarding questions."${c.reset}`);
    console.log(`  2. Answer the onboarding questions so the Master Agent populates:`);
    console.log(`     • ${c.cyan}.agents/examples/README.md${c.reset} (pointers to your real canonical files)`);
    console.log(`     • ${c.cyan}.agents/memory/conventions.md${c.reset}, ${c.cyan}domains/${c.reset}, ${c.cyan}catalogs/${c.reset}, and ${c.cyan}INDEX.md${c.reset}`);
    console.log(`     • ${c.cyan}AGENTS.md${c.reset} & ${c.cyan}.agents/config.json${c.reset} (${c.cyan}verify${c.reset} commands + ${c.cyan}"onboarded": true${c.reset})`);
  } else {
    console.log(`  Your greenfield harness is scaffolded with starter defaults. Finish setup now:`);
    console.log(`  1. Open your AI coding agent (Claude Code, Codex, Antigravity, Cursor, or Copilot) and run:`);
    console.log(`     ${c.cyan}"Read .agents/master-agent.md and ask me the greenfield onboarding questions."${c.reset}`);
    console.log(`  2. Answer the onboarding questions so the Master Agent confirms:`);
    console.log(`     • ${c.cyan}AGENTS.md${c.reset}, ${c.cyan}.agents/memory/conventions.md${c.reset}, and starter ${c.cyan}.agents/examples/${c.reset}`);
    console.log(`     • ${c.cyan}.agents/config.json${c.reset} (${c.cyan}verify${c.reset} commands + ${c.cyan}"onboarded": true${c.reset}, replacing ${c.cyan}TBD${c.reset} domains as you build)`);
  }

  // 6. Prerequisite Check for Live QA Loops (Playwright / Postman / Newman)
  const warnings = [];
  if (STACKS[chosenStack].category === 'frontend') {
    const hasPlaywright = hasPkgDep(targetDir, ['playwright', '@playwright/test']) || hasCommand('playwright');
    if (!hasPlaywright) {
      warnings.push(
        `Playwright not detected (needed for live-web-tester & live-test-and-hotfix.md).\n` +
        `    Install CLI: ${c.cyan}npm i -D @playwright/test && npx playwright install${c.reset}\n` +
        `    Enable MCP:  Add ${c.cyan}@playwright/mcp${c.reset} to your AI IDE MCP config`
      );
    }
  } else if (STACKS[chosenStack].category === 'backend') {
    const hasPostmanOrNewman = hasCommand('newman') || hasCommand('postman') || hasPkgDep(targetDir, ['newman']);
    if (!hasPostmanOrNewman) {
      warnings.push(
        `Postman CLI / Newman not detected (needed for live-api-tester & api-test-and-hotfix.md).\n` +
        `    Install CLI: ${c.cyan}npm i -g newman${c.reset} (or Postman CLI)\n` +
        `    Enable MCP:  Configure the ${c.cyan}Postman MCP server${c.reset} in your AI IDE MCP config`
      );
    }
  }

  if (warnings.length > 0) {
    console.log(`\n${c.bold}${c.yellow}⚠ Live QA Prerequisites Warning:${c.reset}`);
    warnings.forEach(w => console.log(`  ${c.yellow}•${c.reset} ${w}`));
  }

  // 7. Check .gitignore for .agent-work/ so task scratch files aren't accidentally committed
  const gitignorePath = path.join(targetDir, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const gi = fs.readFileSync(gitignorePath, 'utf8');
    if (!gi.includes('.agent-work')) {
      console.log(`\n${c.yellow}⚠ Git Hygiene:${c.reset} Add ${c.cyan}.agent-work/${c.reset} to your ${c.cyan}.gitignore${c.reset} so scratch state & QA logs aren't committed to PRs.`);
    }
  }

  // 8. Optional Master Agent Auto-Launch (only for terminal CLIs: claude / codex)
  const launchIdx = args.indexOf('--launch');
  const wantLaunch = launchIdx !== -1;
  const requestedAgent = (wantLaunch && args[launchIdx + 1] && !args[launchIdx + 1].startsWith('-'))
    ? args[launchIdx + 1].toLowerCase()
    : null;
  const cliAgents = ['claude', 'codex'].filter(cmd => hasCommand(cmd));
  const onboardingPrompt = standardsMode === 'existing'
    ? 'Read .agents/master-agent.md, scan this codebase, and ask me the onboarding questions.'
    : 'Read .agents/master-agent.md and ask me the greenfield onboarding questions.';

  let launchTarget = null;
  if (wantLaunch) {
    if (requestedAgent) {
      if (['claude', 'codex'].includes(requestedAgent) && hasCommand(requestedAgent)) {
        launchTarget = requestedAgent;
      } else {
        console.log(`\n${c.yellow}⚠ --launch ${requestedAgent}:${c.reset} '${requestedAgent}' CLI not found on PATH. Open your AI IDE and paste the onboarding prompt above.`);
      }
    } else if (cliAgents.length > 0) {
      launchTarget = cliAgents[0];
    } else {
      console.log(`\n${c.yellow}⚠ --launch:${c.reset} Neither 'claude' nor 'codex' CLI was found on PATH. Open your AI IDE and paste the onboarding prompt above.`);
    }
  } else if (process.stdin.isTTY && stackFlagIndex === -1 && cliAgents.length > 0) {
    const ans = await promptQuestion(`\nLaunch ${c.cyan}${cliAgents[0]}${c.reset} now for Master Agent onboarding? [y/N]: `);
    if (/^y(es)?$/i.test(ans)) {
      launchTarget = cliAgents[0];
    }
  }

  if (launchTarget) {
    console.log(`\n${c.blue}→ Launching ${launchTarget} for Master Agent onboarding...${c.reset}\n`);
    const launchRes = spawnSync(launchTarget, [onboardingPrompt], {
      cwd: targetDir,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    if (launchRes.error || launchRes.status !== 0) {
      console.log(`\n${c.yellow}⚠ ${launchTarget} exited early.${c.reset} You can run onboarding anytime by pasting:\n  ${c.cyan}"${onboardingPrompt}"${c.reset}`);
    }
  }

  console.log('');
}

const WORKFLOW_WRAPPER_MARKER = '<!-- generated-workflow-skill -->';
const DEPRECATED_WORKFLOWS = [
  'caveman-adapter.md',
  'create-pr.md',
  'frontend-engineer.md',
  'backend-engineer.md',
  'code-review.md',
  'strict-feature.md',
];

function pruneDeprecatedWorkflows(agentsDir) {
  const workflowsDir = path.join(agentsDir, 'workflows');
  const skillsDir = path.join(agentsDir, 'skills');
  for (const file of DEPRECATED_WORKFLOWS) {
    const wfPath = path.join(workflowsDir, file);
    if (fs.existsSync(wfPath)) {
      fs.unlinkSync(wfPath);
    }
    const slug = path.basename(file, '.md');
    for (const candidate of [slug, `${slug}-workflow`]) {
      const skillDir = path.join(skillsDir, candidate);
      const skillMd = path.join(skillDir, 'SKILL.md');
      if (isGeneratedWorkflowSkill(skillMd)) {
        fs.rmSync(skillDir, { recursive: true, force: true });
      }
    }
  }
}

function parseWorkflowFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) {
    return { hasFrontmatter: false, description: '', disableModelInvocation: false };
  }
  const fm = m[1];
  const descMatch = fm.match(/^description:[ \t]*(.*)$/m);
  let description = descMatch ? descMatch[1].trim() : '';
  if (
    description.length >= 2 &&
    ((description.startsWith('"') && description.endsWith('"')) ||
      (description.startsWith("'") && description.endsWith("'")))
  ) {
    description = description.slice(1, -1).trim();
  }
  const disableModelInvocation = /^disable-model-invocation:[ \t]*true\b/mi.test(fm);
  return { hasFrontmatter: true, description, disableModelInvocation };
}

function isGeneratedWorkflowSkill(skillMdPath) {
  if (!fs.existsSync(skillMdPath)) return false;
  return fs.readFileSync(skillMdPath, 'utf8').includes(WORKFLOW_WRAPPER_MARKER);
}

function resolveWorkflowSkillName(skillsDir, slug) {
  const direct = path.join(skillsDir, slug, 'SKILL.md');
  if (!fs.existsSync(direct) || isGeneratedWorkflowSkill(direct)) {
    return slug;
  }
  const suffixed = `${slug}-workflow`;
  const alt = path.join(skillsDir, suffixed, 'SKILL.md');
  if (!fs.existsSync(alt) || isGeneratedWorkflowSkill(alt)) {
    return suffixed;
  }
  return null;
}

function syncWorkflowSkills(agentsDir) {
  const workflowsDir = path.join(agentsDir, 'workflows');
  if (!fs.existsSync(workflowsDir)) return [];

  const skillsDir = path.join(agentsDir, 'skills');
  if (!fs.existsSync(skillsDir)) {
    fs.mkdirSync(skillsDir, { recursive: true });
  }

  const workflowFiles = fs.readdirSync(workflowsDir)
    .filter(f => f.endsWith('.md') && fs.statSync(path.join(workflowsDir, f)).isFile())
    .sort();

  const synced = [];
  for (const file of workflowFiles) {
    const slug = path.basename(file, '.md');
    const raw = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
    const { description, disableModelInvocation } = parseWorkflowFrontmatter(raw);
    let desc = description;
    if (!desc) {
      const headingMatch = raw.match(/^#\s+(.+)$/m);
      desc = headingMatch ? headingMatch[1].trim() : `Run the ${slug} workflow.`;
    }

    const skillName = resolveWorkflowSkillName(skillsDir, slug);
    if (!skillName) continue;

    const destDir = path.join(skillsDir, skillName);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }

    const lines = [
      '---',
      `name: ${skillName}`,
      `description: ${JSON.stringify(desc)}`,
    ];
    if (disableModelInvocation) {
      lines.push('disable-model-invocation: true');
    }
    lines.push('---', WORKFLOW_WRAPPER_MARKER, `Read and follow \`.agents/workflows/${file}\` exactly.`, '');

    fs.writeFileSync(path.join(destDir, 'SKILL.md'), lines.join('\n'), 'utf8');
    synced.push({ workflow: file, skill: skillName, manualOnly: disableModelInvocation });
  }
  return synced;
}

function measureSingleSkillTokens(skillMdPath) {
  if (!fs.existsSync(skillMdPath)) return 0;
  const raw = fs.readFileSync(skillMdPath, 'utf8');
  const m = raw.match(/^---\r?\n([\s\S]+?)\r?\n---/);
  if (!m) return 0;
  if (/^disable-model-invocation:[ \t]*true\b/mi.test(m[1])) return 0;
  return Math.round(m[1].length / 4);
}

function collectInstalledSkills(agentsDir) {
  const skillsDir = path.join(agentsDir, 'skills');
  if (!fs.existsSync(skillsDir)) return [];
  return fs.readdirSync(skillsDir)
    .filter(f => fs.statSync(path.join(skillsDir, f)).isDirectory() && fs.existsSync(path.join(skillsDir, f, 'SKILL.md')))
    .sort();
}

function measureSkillTokens(agentsDir) {
  const skillsDir = path.join(agentsDir, 'skills');
  let skillCount = 0;
  let manualOnlyCount = 0;
  let fmChars = 0;
  if (fs.existsSync(skillsDir)) {
    for (const d of collectInstalledSkills(agentsDir)) {
      skillCount++;
      const raw = fs.readFileSync(path.join(skillsDir, d, 'SKILL.md'), 'utf8');
      const m = raw.match(/^---\r?\n([\s\S]+?)\r?\n---/);
      if (m) {
        if (/^disable-model-invocation:[ \t]*true\b/mi.test(m[1])) {
          manualOnlyCount++;
        } else {
          fmChars += m[1].length;
        }
      }
    }
  }
  return { skillCount, manualOnlyCount, estSkillTokens: Math.round(fmChars / 4) };
}

function auditMcpConfigs(targetDir, config) {
  const candidates = ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json'];
  const secretRules = [
    { label: 'OpenAI/Anthropic-style key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
    { label: 'GitHub PAT', re: /\bghp_[A-Za-z0-9]{16,}\b/ },
    { label: 'Slack token', re: /\bxox[bpa]-[A-Za-z0-9-]{10,}\b/ },
    { label: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
    { label: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
    { label: 'Hardcoded Bearer token', re: /Bearer\s+(?!\$\{)[A-Za-z0-9._-]{16,}/ },
  ];

  const foundFiles = [];
  const detectedServers = new Set();
  const secretHits = [];
  const unregistered = [];

  for (const rel of candidates) {
    const full = path.join(targetDir, rel);
    if (!fs.existsSync(full)) continue;
    foundFiles.push(rel);
    const raw = fs.readFileSync(full, 'utf8');
    for (const rule of secretRules) {
      if (rule.re.test(raw)) {
        secretHits.push({ file: rel, label: rule.label });
      }
    }
    try {
      const parsed = JSON.parse(raw);
      const serversObj = parsed.mcpServers || parsed.servers || {};
      for (const name of Object.keys(serversObj)) {
        detectedServers.add(name);
      }
    } catch (e) {
      // Ignore malformed JSON here; secret scan already ran
    }
  }

  const allowlist = Array.isArray(config?.registry?.mcpServers) ? config.registry.mcpServers : [];
  if (allowlist.length > 0) {
    for (const name of detectedServers) {
      if (!allowlist.includes(name)) unregistered.push(name);
    }
  }

  return {
    foundFiles,
    detectedServers: [...detectedServers].sort(),
    secretHits,
    unregistered,
  };
}

function findBrokenMarkdownLinks(targetDir) {
  const filesToScan = [
    path.join(targetDir, 'AGENTS.md'),
    path.join(targetDir, '.agents', 'memory', 'INDEX.md'),
    path.join(targetDir, '.agents', 'examples', 'README.md'),
  ];
  const agentsDir = path.join(targetDir, '.agents', 'agents');
  if (fs.existsSync(agentsDir)) {
    for (const role of fs.readdirSync(agentsDir)) {
      const md = path.join(agentsDir, role, 'agent.md');
      if (fs.existsSync(md)) filesToScan.push(md);
    }
  }
  const workflowsDir = path.join(targetDir, '.agents', 'workflows');
  if (fs.existsSync(workflowsDir)) {
    for (const file of fs.readdirSync(workflowsDir)) {
      if (!file.endsWith('.md')) continue;
      const md = path.join(workflowsDir, file);
      if (fs.statSync(md).isFile()) filesToScan.push(md);
    }
  }

  const broken = [];
  const linkRe = /\[[^\]]+\]\(([^)\s]+)\)/g;
  for (const filePath of filesToScan) {
    if (!fs.existsSync(filePath)) continue;
    const relSource = path.relative(targetDir, filePath).replace(/\\/g, '/');
    const raw = fs.readFileSync(filePath, 'utf8');
    const scannable = [];
    let activeFence = null;
    for (const line of raw.split(/\r?\n/)) {
      const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        const rest = fenceMatch[2];
        if (!activeFence) {
          if (!(marker[0] === '`' && rest.includes('`'))) {
            activeFence = marker;
            continue;
          }
        } else if (
          marker[0] === activeFence[0]
          && marker.length >= activeFence.length
          && rest.trim() === ''
        ) {
          activeFence = null;
          continue;
        }
      }
      if (!activeFence) scannable.push(line);
    }
    const content = scannable.join('\n');
    let match;
    while ((match = linkRe.exec(content)) !== null) {
      const rawTarget = match[1].trim();
      if (
        !rawTarget ||
        rawTarget.startsWith('#') ||
        /^(https?:|mailto:|file:)/i.test(rawTarget) ||
        rawTarget.includes('{{') ||
        rawTarget.includes('<TASK_ID>') ||
        rawTarget.includes('.agent-work')
      ) {
        continue;
      }
      const cleanTarget = rawTarget.split('#')[0];
      if (!cleanTarget) continue;
      const resolved = path.resolve(path.dirname(filePath), cleanTarget);
      if (!fs.existsSync(resolved)) {
        broken.push({ source: relSource, target: rawTarget });
      }
    }
  }
  return broken;
}

function handleDoctor() {
  const targetDir = process.cwd();
  const agentsDir = path.join(targetDir, '.agents');

  console.log(`\n${c.bold}${c.cyan}========================================${c.reset}`);
  console.log(`${c.bold}${c.green}     AGENT HARNESS DOCTOR v${PKG_VERSION}       ${c.reset}`);
  console.log(`${c.bold}${c.cyan}========================================${c.reset}\n`);

  if (!fs.existsSync(agentsDir)) {
    console.log(`${c.red}✖ No .agents/ directory found in ${targetDir}.${c.reset}`);
    console.log(`  Run ${c.cyan}npx create-agent-harness${c.reset} to scaffold the harness first.\n`);
    process.exit(1);
  }

  let issues = 0;
  let warns = 0;
  const pass = (msg) => console.log(`  ${c.green}✔${c.reset} ${msg}`);
  const warn = (msg) => { warns++; console.log(`  ${c.yellow}⚠${c.reset} ${msg}`); };
  const fail = (msg) => { issues++; console.log(`  ${c.red}✖${c.reset} ${msg}`); };

  // 1. Config & Version Check
  console.log(`${c.bold}1. Harness Manifest${c.reset}`);
  let config = null;
  const configPath = path.join(agentsDir, 'config.json');
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const ver = config.version || 'unknown';
      if (ver !== PKG_VERSION) {
        warn(`Installed version: v${ver} (latest: v${PKG_VERSION}) — run ${c.cyan}npx create-agent-harness update${c.reset}`);
      } else {
        const stackLabel = Array.isArray(config.stacks) && config.stacks.length > 1 ? config.stacks.join(' + ') : (config.stack || 'unknown');
        pass(`Version v${ver} (up to date) | Stack: ${stackLabel}`);
      }
      if (Array.isArray(config.workspaces) && config.workspaces.length > 0) {
        pass(`Workspaces: ${config.workspaces.map(w => `${w.path} (${w.stack})`).join(', ')}`);
      }
      if (config.onboarded === false) {
        warn(`Step 2 onboarding not completed — run ${c.cyan}.agents/master-agent.md${c.reset} in your AI agent`);
      }
    } catch (e) {
      fail(`.agents/config.json is invalid JSON`);
    }
  } else {
    warn(`.agents/config.json missing — run ${c.cyan}npx create-agent-harness update${c.reset} to register manifest`);
  }

  // 2. Core Structure & Stateful Memory
  console.log(`\n${c.bold}2. Core Structure & Stateful Memory${c.reset}`);
  const agentsMdPath = path.join(targetDir, 'AGENTS.md');
  if (fs.existsSync(agentsMdPath)) {
    const size = fs.statSync(agentsMdPath).size;
    const estTok = Math.round(size / 4);
    if (estTok > 1500) {
      warn(`AGENTS.md is large (~${estTok} tokens) — move detailed rules into .agents/memory/ or .agents/rules/`);
    } else {
      pass(`AGENTS.md present (~${estTok} tokens)`);
    }
  } else {
    fail(`Missing root AGENTS.md`);
  }

  const coreRoles = ['task-context-builder', 'architect', 'implementation-engineer', 'code-reviewer', 'qa-validator', 'release-manager'];
  const missingRoles = coreRoles.filter(r => !fs.existsSync(path.join(agentsDir, 'agents', r, 'agent.md')));
  if (missingRoles.length === 0) {
    pass(`All 6 core sub-agents present`);
  } else {
    fail(`Missing core sub-agents: ${missingRoles.join(', ')}`);
  }

  const hasIndex = fs.existsSync(path.join(agentsDir, 'memory', 'INDEX.md'));
  const hasConv = fs.existsSync(path.join(agentsDir, 'memory', 'conventions.md'));
  const hasArchive = fs.existsSync(path.join(agentsDir, 'MEMORY_ARCHIVE.md'));
  if (hasIndex && hasConv) {
    pass(`Tiered memory present (INDEX.md, conventions.md${hasArchive ? ', MEMORY_ARCHIVE.md' : ''})`);
  } else {
    warn(`Incomplete tiered memory — run ${c.cyan}npx create-agent-harness update${c.reset} to scaffold missing files`);
  }

  const giPath = path.join(targetDir, '.gitignore');
  if (fs.existsSync(giPath)) {
    const gi = fs.readFileSync(giPath, 'utf8');
    if (gi.includes('.agent-work')) {
      pass(`.gitignore excludes .agent-work/ scratch artifacts`);
    } else {
      warn(`.agent-work/ is not in .gitignore — add it so scratch state & QA logs don't leak into PRs`);
    }
  }

  // 3. Smart-Zone Context Budget (Always-Loaded Skill Metadata)
  console.log(`\n${c.bold}3. Smart-Zone Context Budget${c.reset}`);
  const { skillCount, manualOnlyCount, estSkillTokens } = measureSkillTokens(agentsDir);
  const manualNote = manualOnlyCount > 0 ? `, ${manualOnlyCount} manual-only` : '';
  if (estSkillTokens <= 2000) {
    pass(`${skillCount} skills (~${estSkillTokens} always-loaded tokens/turn${manualNote} — Smart Zone healthy)`);
  } else if (estSkillTokens <= 3000) {
    warn(`${skillCount} skills (~${estSkillTokens} tokens/turn${manualNote} — getting heavy; prune unused skills)`);
  } else {
    fail(`${skillCount} skills (~${estSkillTokens} tokens/turn${manualNote} — context bloat risk! Prune unused skills)`);
  }

  // 4. Cross-Agent Adapter Integrity
  console.log(`\n${c.bold}4. Cross-Agent Adapters${c.reset}`);
  const claudeMd = fs.existsSync(path.join(targetDir, 'CLAUDE.md'));
  const claudeSkills = fs.existsSync(path.join(targetDir, '.claude', 'skills'));
  if (claudeMd && claudeSkills) pass(`Claude Code (CLAUDE.md + .claude/skills link)`);
  else if (claudeMd) warn(`Claude Code (CLAUDE.md present, .claude/skills link missing)`);
  else console.log(`  ${c.gray}– Claude Code adapter not installed${c.reset}`);

  const cursorRule = fs.existsSync(path.join(targetDir, '.cursor', 'rules', 'agent-harness.mdc'));
  const cursorSkills = fs.existsSync(path.join(targetDir, '.cursor', 'skills'));
  if (cursorRule && cursorSkills) pass(`Cursor (.cursor/rules/agent-harness.mdc + .cursor/skills link)`);
  else if (cursorRule) warn(`Cursor (rule present, .cursor/skills link missing)`);
  else console.log(`  ${c.gray}– Cursor adapter not installed${c.reset}`);

  const copilotMd = fs.existsSync(path.join(targetDir, '.github', 'copilot-instructions.md'));
  if (copilotMd) pass(`VS Code / GitHub Copilot (.github/copilot-instructions.md)`);
  else console.log(`  ${c.gray}– GitHub Copilot adapter not installed${c.reset}`);

  // 5. Live QA Prerequisites
  console.log(`\n${c.bold}5. Live QA Prerequisites${c.reset}`);
  const stackKey = (config && config.stack && STACKS[config.stack]) ? config.stack : detectProjectStack(targetDir);
  if (stackKey && STACKS[stackKey]) {
    if (STACKS[stackKey].category === 'frontend') {
      const hasPw = hasPkgDep(targetDir, ['playwright', '@playwright/test']) || hasCommand('playwright');
      if (hasPw) pass(`Playwright detected (live-web-tester ready)`);
      else warn(`Playwright not detected — run: ${c.cyan}npm i -D @playwright/test && npx playwright install${c.reset} + enable ${c.cyan}@playwright/mcp${c.reset}`);
    } else if (STACKS[stackKey].category === 'backend') {
      const hasPm = hasCommand('newman') || hasCommand('postman') || hasPkgDep(targetDir, ['newman']);
      if (hasPm) pass(`Postman CLI / Newman detected (live-api-tester ready)`);
      else warn(`Postman CLI / Newman not detected — run: ${c.cyan}npm i -g newman${c.reset} + enable ${c.cyan}Postman MCP${c.reset}`);
    } else {
      pass(`Base stack (no stack-specific live QA CLI required)`);
    }
  }

  // 6. Link & Reference Integrity
  console.log(`\n${c.bold}6. Link & Reference Integrity${c.reset}`);
  const brokenLinks = findBrokenMarkdownLinks(targetDir);
  if (brokenLinks.length === 0) {
    pass(`All relative markdown links in AGENTS.md, INDEX.md, examples, and roles resolve`);
  } else {
    brokenLinks.forEach(({ source, target }) => {
      warn(`Broken link in ${source} -> ${target}`);
    });
  }

  const workflowsDir = path.join(agentsDir, 'workflows');
  const workflowFiles = fs.existsSync(workflowsDir)
    ? fs.readdirSync(workflowsDir)
      .filter(f => f.endsWith('.md') && fs.statSync(path.join(workflowsDir, f)).isFile())
      .sort()
    : [];
  let workflowIssues = 0;
  for (const wf of workflowFiles) {
    const wfRaw = fs.readFileSync(path.join(workflowsDir, wf), 'utf8');
    const parsed = parseWorkflowFrontmatter(wfRaw);
    if (!parsed.hasFrontmatter || !parsed.description) {
      workflowIssues++;
      warn(`Workflow .agents/workflows/${wf} missing leading YAML frontmatter description`);
    }
    const slug = path.basename(wf, '.md');
    const candidates = [
      path.join(agentsDir, 'skills', slug, 'SKILL.md'),
      path.join(agentsDir, 'skills', `${slug}-workflow`, 'SKILL.md'),
    ];
    const hasWrapper = candidates.some(p => {
      if (!fs.existsSync(p)) return false;
      const body = fs.readFileSync(p, 'utf8');
      return body.includes(`.agents/workflows/${wf}`);
    });
    if (!hasWrapper) {
      workflowIssues++;
      warn(`Workflow ${wf} missing discoverable skill wrapper — run ${c.cyan}npx create-agent-harness update${c.reset}`);
    }
  }
  if (workflowFiles.length > 0 && workflowIssues === 0) {
    pass(`All ${workflowFiles.length} workflow(s) have valid frontmatter and discoverable skill wrappers`);
  }

  // 7. Tool Registry & Secret Hygiene
  console.log(`\n${c.bold}7. Tool Registry & Secret Hygiene${c.reset}`);
  const regSkills = Array.isArray(config?.registry?.skills) ? config.registry.skills.length : skillCount;
  const regMcp = Array.isArray(config?.registry?.mcpServers) ? config.registry.mcpServers.length : 0;
  pass(`Registry: ${regSkills} skill(s) tracked${regMcp > 0 ? `, ${regMcp} approved MCP server(s)` : ''}`);
  const mcpAudit = auditMcpConfigs(targetDir, config);
  if (mcpAudit.foundFiles.length === 0) {
    pass(`No project MCP config files detected (no plaintext MCP secrets)`);
  } else if (mcpAudit.secretHits.length === 0) {
    pass(`MCP config hygiene clean (${mcpAudit.foundFiles.join(', ')})`);
  } else {
    mcpAudit.secretHits.forEach(({ file, label }) => {
      fail(`Plaintext ${label} detected in ${file} — use \${ENV_VAR} references instead`);
    });
  }
  if (mcpAudit.unregistered.length > 0) {
    warn(`Unregistered MCP server(s) not in .agents/config.json registry.mcpServers: ${mcpAudit.unregistered.join(', ')}`);
  }

  console.log('');
  if (issues > 0) {
    console.log(`${c.red}${c.bold}Doctor finished with ${issues} error(s) and ${warns} warning(s).${c.reset}\n`);
    process.exit(1);
  } else if (warns > 0) {
    console.log(`${c.yellow}${c.bold}Doctor finished with ${warns} warning(s) — harness is usable.${c.reset}\n`);
  } else {
    console.log(`${c.green}${c.bold}✔ All checks passed — your agent harness is razor-sharp!${c.reset}\n`);
  }
}

function handleUpdate(args) {
  const targetDir = process.cwd();
  const targetAgentsDir = path.join(targetDir, '.agents');
  const projectName = path.basename(targetDir);
  const dryRun = args.includes('--dry-run');

  console.log(`\n${c.bold}${c.cyan}========================================${c.reset}`);
  console.log(`${c.bold}${c.green}     AGENT HARNESS UPDATER v${PKG_VERSION}      ${c.reset}`);
  console.log(`${c.bold}${c.cyan}========================================${c.reset}\n`);

  if (!fs.existsSync(targetAgentsDir)) {
    console.log(`${c.red}Error:${c.reset} No .agents/ directory found. Run ${c.cyan}npx create-agent-harness${c.reset} first.\n`);
    process.exit(1);
  }

  let existingConfig = {};
  const configPath = path.join(targetAgentsDir, 'config.json');
  if (fs.existsSync(configPath)) {
    try { existingConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (e) {}
  }

  // Determine stack (--stack flag > config.json > auto-detect > base-only)
  let stack = existingConfig.stack || null;
  const stackIdx = args.indexOf('--stack');
  if (stackIdx !== -1 && args[stackIdx + 1] && STACKS[args[stackIdx + 1].toLowerCase()]) {
    stack = args[stackIdx + 1].toLowerCase();
  }
  if (!stack || !STACKS[stack]) {
    stack = detectProjectStack(targetDir) || 'base-only';
  }

  const prevVer = existingConfig.version || 'unknown';
  console.log(`${c.blue}→ Updating stack:${c.reset} ${c.bold}${stack}${c.reset} (${c.gray}v${prevVer} → v${PKG_VERSION}${c.reset})`);
  if (dryRun) {
    console.log(`${c.yellow}→ DRY RUN — no files will be modified.${c.reset}\n`);
  }

  if (!dryRun) {
    const replacements = buildTemplateContext(targetDir, projectName, stack, { includeSamples: false });
    const baseAgentsSrc = path.join(TEMPLATES_ROOT, '_base', '.agents');
    const stackAgentsSrc = (STACKS[stack].path && fs.existsSync(path.join(STACKS[stack].path, '.agents')))
      ? path.join(STACKS[stack].path, '.agents')
      : null;
    const managedDirs = ['agents', 'skills', 'scripts', 'templates', 'workflows'];
    const managedFiles = ['context-policy.template.md', 'master-agent.md'];
    const preservedDirs = ['memory', 'rules', 'examples'];
    const preservedFiles = ['memory.template.md', 'MEMORY_ARCHIVE.template.md'];
    managedDirs.forEach(dir => {
      const baseSrc = path.join(baseAgentsSrc, dir);
      if (fs.existsSync(baseSrc)) {
        copyRecursiveSync(baseSrc, path.join(targetAgentsDir, dir), replacements, { overwrite: true });
      }
      if (stackAgentsSrc) {
        const stackSrc = path.join(stackAgentsSrc, dir);
        if (fs.existsSync(stackSrc)) {
          copyRecursiveSync(stackSrc, path.join(targetAgentsDir, dir), replacements, { overwrite: true });
        }
      }
    });

    managedFiles.forEach(file => {
      const baseFile = path.join(baseAgentsSrc, file);
      if (fs.existsSync(baseFile)) {
        copyRecursiveSync(baseFile, path.join(targetAgentsDir, file), replacements, { overwrite: true });
      }
      if (stackAgentsSrc) {
        const stackFile = path.join(stackAgentsSrc, file);
        if (fs.existsSync(stackFile)) {
          copyRecursiveSync(stackFile, path.join(targetAgentsDir, file), replacements, { overwrite: true });
        }
      }
    });

    pruneDeprecatedWorkflows(targetAgentsDir);
    syncWorkflowSkills(targetAgentsDir);

    preservedDirs.forEach(dir => {
      const baseSrc = path.join(baseAgentsSrc, dir);
      if (fs.existsSync(baseSrc)) {
        copyRecursiveSync(baseSrc, path.join(targetAgentsDir, dir), replacements, { overwrite: false });
      }
      if (stackAgentsSrc) {
        const stackSrc = path.join(stackAgentsSrc, dir);
        if (fs.existsSync(stackSrc)) {
          copyRecursiveSync(stackSrc, path.join(targetAgentsDir, dir), replacements, { overwrite: false });
        }
      }
    });

    preservedFiles.forEach(file => {
      const baseFile = path.join(baseAgentsSrc, file);
      if (fs.existsSync(baseFile)) {
        copyRecursiveSync(baseFile, path.join(targetAgentsDir, file), replacements, { overwrite: false });
      }
    });

    // Repair skill links if Claude / Cursor adapters are present
    if (fs.existsSync(path.join(targetDir, 'CLAUDE.md'))) {
      tryLinkSkills(targetDir, path.join(targetDir, '.claude', 'skills'));
    }
    if (fs.existsSync(path.join(targetDir, '.cursor', 'rules', 'agent-harness.mdc'))) {
      tryLinkSkills(targetDir, path.join(targetDir, '.cursor', 'skills'));
    }

    // Update config.json (preserve user custom verify & guardrails if set)
    const updatedConfig = {
      ...existingConfig,
      version: PKG_VERSION,
      stack,
      verify: Array.isArray(existingConfig.verify) ? existingConfig.verify : (STACKS[stack].verify || []),
      guardrails: existingConfig.guardrails || {
        protectedPaths: ['.env', '*.pem', '*.key'],
        maxFilesChanged: 25,
        maxDiffLines: 1000,
      },
      registry: {
        skills: collectInstalledSkills(targetAgentsDir),
        mcpServers: Array.isArray(existingConfig?.registry?.mcpServers)
          ? existingConfig.registry.mcpServers
          : auditMcpConfigs(targetDir, null).detectedServers,
      },
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(configPath, JSON.stringify(updatedConfig, null, 2), 'utf8');
  }

  console.log(`\n${c.bold}${c.green}✔ ${dryRun ? 'Dry run complete' : 'Harness updated to v' + PKG_VERSION}!${c.reset}`);
  console.log(`  ${c.cyan}Refreshed:${c.reset} agents/, skills/, scripts/, templates/, workflows/, context-policy.md, master-agent.md`);
  console.log(`  ${c.green}Preserved:${c.reset} AGENTS.md, .agents/memory/, .agents/rules/, .agents/examples/, .agent-work/, IDE adapters`);
  const rootAgentsMd = path.join(targetDir, 'AGENTS.md');
  const taskRoutingExists = fs.existsSync(path.join(targetAgentsDir, 'workflows', 'task-routing.md'));
  if (fs.existsSync(rootAgentsMd) && !fs.readFileSync(rootAgentsMd, 'utf8').includes('task-routing.md')) {
    if (dryRun && !taskRoutingExists) {
      console.log(`  ${c.yellow}Optional opt-in:${c.reset} Run ${c.cyan}npx create-agent-harness update${c.reset} (without --dry-run) to install ${c.cyan}.agents/workflows/task-routing.md${c.reset}, then add its ${c.cyan}## Task Routing${c.reset} snippet to ${c.cyan}AGENTS.md${c.reset} (in-flight ${c.cyan}.agent-work/${c.reset} tasks stay on their current workflow).`);
    } else if (taskRoutingExists) {
      console.log(`  ${c.yellow}Optional opt-in:${c.reset} Add the ${c.cyan}## Task Routing${c.reset} snippet from ${c.cyan}.agents/workflows/task-routing.md${c.reset} to ${c.cyan}AGENTS.md${c.reset} (in-flight ${c.cyan}.agent-work/${c.reset} tasks stay on their current workflow).`);
    }
  }
  console.log('');
}

function getFlagValue(args, name) {
  const prefix = `${name}=`;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === name) {
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        return { present: true, missingValue: true, value: null };
      }
      return { present: true, missingValue: false, value: next };
    }
    if (arg.startsWith(prefix)) {
      const value = arg.slice(prefix.length);
      if (!value) {
        return { present: true, missingValue: true, value: null };
      }
      return { present: true, missingValue: false, value };
    }
  }
  return { present: false, missingValue: false, value: null };
}

function handleVerify(args = []) {
  const targetDir = process.cwd();
  const allowLargeDiff = args.includes('--allow-large-diff');
  const recordQa = args.includes('--record-qa');
  const jsonMode = args.includes('--json');
  const taskFlag = getFlagValue(args, '--task');
  const timeoutFlag = getFlagValue(args, '--timeout');

  const failArg = (code, message) => {
    if (jsonMode) {
      console.log(JSON.stringify({ ok: false, code, reason: message, exitCode: 1, checks: [], guardrails: null, evidencePath: null }, null, 2));
    } else {
      console.log(`${c.red}✖ ${message}${c.reset}\n`);
    }
    process.exit(1);
  };

  if (!jsonMode) {
    console.log(`\n${c.bold}${c.cyan}========================================${c.reset}`);
    console.log(`${c.bold}${c.green}    AGENT HARNESS VERIFIER v${PKG_VERSION}       ${c.reset}`);
    console.log(`${c.bold}${c.cyan}========================================${c.reset}\n`);
  }

  if (taskFlag.present && taskFlag.missingValue) {
    failArg('INVALID_ARGS', 'Missing value for --task <id>.');
  }
  if (recordQa && !taskFlag.present) {
    failArg('INVALID_ARGS', 'verify --record-qa requires --task <id>.');
  }
  if (taskFlag.present && !recordQa) {
    failArg('INVALID_ARGS', '--task on verify requires --record-qa (or use release-check --task <id>).');
  }

  let timeoutMs = null;
  if (timeoutFlag.present) {
    if (timeoutFlag.missingValue || !/^\d+$/.test(timeoutFlag.value) || parseInt(timeoutFlag.value, 10) <= 0) {
      failArg('INVALID_ARGS', '--timeout must be a positive integer in milliseconds.');
    }
    timeoutMs = parseInt(timeoutFlag.value, 10);
  }

  const result = releaseEvidence.runVerification({
    targetDir,
    pkgVersion: PKG_VERSION,
    allowLargeDiff,
    recordQa,
    taskId: recordQa ? taskFlag.value : null,
    timeoutMs,
    jsonMode,
    onEvent: jsonMode ? undefined : (type, payload) => {
      if (type === 'guardrails_fail') {
        const g = payload.guardrails;
        if (g.code === 'PROTECTED_PATH_MODIFIED') {
          console.log(`${c.red}${c.bold}✖ TRIP WIRE (Protected Path Modified):${c.reset} ${g.violatedPaths.join(', ')}`);
          console.log(`  Revert protected file edits or update guardrails.protectedPaths in .agents/config.json.\n`);
        } else if (g.code === 'MAX_FILES_EXCEEDED') {
          console.log(`${c.red}${c.bold}✖ TRIP WIRE (Write Limit Exceeded):${c.reset} ${g.changedFilesCount} files changed (max: ${g.maxFiles}).`);
          console.log(`  Split into smaller slices or pass ${c.cyan}--allow-large-diff${c.reset} if intentional.\n`);
        } else if (g.code === 'MAX_DIFF_LINES_EXCEEDED') {
          console.log(`${c.red}${c.bold}✖ TRIP WIRE (Diff Budget Exceeded):${c.reset} ${g.totalLines} lines changed (max: ${g.maxLines}).`);
          console.log(`  Keep diffs surgical or pass ${c.cyan}--allow-large-diff${c.reset} if intentional.\n`);
        } else {
          console.log(`${c.red}${c.bold}✖ GUARDRAIL ERROR (${g.code}):${c.reset} ${g.reason}\n`);
        }
      } else if (type === 'guardrails_pass') {
        console.log(`${c.green}✔ Guardrails & Trip Wires PASS${c.reset} (${payload.guardrails.changedFilesCount} file(s) changed, 0 protected paths touched)\n`);
      } else if (type === 'no_verify_commands') {
        console.log(`${c.yellow}⚠ No verify commands configured in .agents/config.json.${c.reset}`);
        console.log(`  Add a ${c.cyan}"verify": ["npm run lint", "npm test"]${c.reset} array to enable the one-command Outside Judge.\n`);
      } else if (type === 'checks_start') {
        console.log(`${c.blue}→ Running ${payload.total} deterministic Outside Judge check(s)...${c.reset}\n`);
      } else if (type === 'check_start') {
        console.log(`${c.bold}[${payload.index}/${payload.total}]${c.reset} ${c.cyan}${payload.command}${c.reset}`);
      } else if (type === 'check_pass') {
        console.log(`${c.green}✔ Passed${c.reset}\n`);
      } else if (type === 'check_fail') {
        const e = payload.entry;
        const detail = e.timedOut
          ? `timed out`
          : (e.signal ? `signal ${e.signal}` : `exit code ${e.exitCode ?? 1}`);
        console.log(`\n${c.red}${c.bold}✖ VERIFY FAILED${c.reset} at step ${e.index}: ${c.cyan}${e.command}${c.reset} (${detail})`);
        if (payload.standardsMode === 'existing') {
          console.log(`${c.gray}  Tip: On existing codebases with pre-existing baseline errors, scope "verify" in .agents/config.json to your passing test/check scripts.${c.reset}`);
        }
        console.log('');
      } else if (type === 'checkout_mutated') {
        console.log(`${c.red}${c.bold}✖ EVIDENCE NOT PASSED (Checkout Changed During Verification):${c.reset} ${payload.reason}\n`);
      } else if (type === 'all_pass') {
        console.log(`${c.bold}${c.green}✔ ALL ${payload.total} VERIFICATION CHECKS PASSED (Outside Judge: PASS)${c.reset}`);
        if (payload.evidencePath && payload.taskId) {
          console.log(`${c.green}✔ Recorded QA evidence:${c.reset} .agent-work/${payload.taskId}/${releaseEvidence.EVIDENCE_FILENAME}`);
        }
        console.log('');
      }
    },
  });

  if (jsonMode) {
    const publicResult = {
      ok: result.ok,
      code: result.code,
      reason: result.reason,
      exitCode: result.exitCode,
      guardrails: result.guardrails,
      checks: result.checks,
      evidencePath: result.evidencePath,
      evidence: result.evidence,
    };
    console.log(JSON.stringify(publicResult, null, 2));
  } else if (!result.ok && result.code !== 'PROTECTED_PATH_MODIFIED' && result.code !== 'MAX_FILES_EXCEEDED' && result.code !== 'MAX_DIFF_LINES_EXCEEDED' && result.code !== 'CHECK_FAILED' && result.code !== 'CHECK_TIMEOUT' && result.code !== 'CHECKOUT_MUTATED_DURING_VERIFY') {
    console.log(`${c.red}✖ ${result.reason}${c.reset}\n`);
  }

  if (!result.ok) {
    process.exit(result.exitCode || 1);
  }
}

function handleReleaseCheck(args = []) {
  const targetDir = process.cwd();
  const jsonMode = args.includes('--json');
  const taskFlag = getFlagValue(args, '--task');

  if (!taskFlag.present || taskFlag.missingValue) {
    const msg = 'release-check requires --task <id>.';
    if (jsonMode) {
      console.log(JSON.stringify({ ready: false, code: 'INVALID_ARGS', reason: msg, taskId: null }, null, 2));
    } else {
      console.log(`\n${c.red}✖ ${msg}${c.reset}\n`);
    }
    process.exit(1);
  }

  const result = releaseEvidence.checkReleaseReadiness({
    targetDir,
    taskId: taskFlag.value,
  });

  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ready ? 0 : 1);
  }

  console.log(`\n${c.bold}${c.cyan}========================================${c.reset}`);
  console.log(`${c.bold}${c.green}   AGENT HARNESS RELEASE CHECK v${PKG_VERSION}   ${c.reset}`);
  console.log(`${c.bold}${c.cyan}========================================${c.reset}\n`);

  if (result.ready) {
    console.log(`${c.bold}${c.green}✔ RELEASE READY${c.reset} for task ${c.cyan}${result.taskId}${c.reset}`);
    console.log(`  HEAD:        ${result.head.slice(0, 7)}${result.branch ? ` (${result.branch})` : ''}`);
    console.log(`  Fingerprint: ${result.checkoutFingerprint.slice(0, 16)}`);
    console.log(`  Checks:      ${result.checksCount} passed (${result.completedAt})\n`);
    process.exit(0);
  }

  console.log(`${c.red}${c.bold}✖ RELEASE BLOCKED (${result.code}):${c.reset} ${result.reason}`);
  if (result.code !== 'INVALID_TASK_ID' && result.code !== 'MISSING_CONFIG' && result.code !== 'INVALID_CONFIG' && result.code !== 'GIT_UNAVAILABLE' && result.code !== 'UNBORN_HEAD') {
    console.log(`  ${c.gray}Next step: npx create-agent-harness verify --record-qa --task ${taskFlag.value}${c.reset}`);
  }
  console.log('');
  process.exit(1);
}

function handleListSkills() {
  console.log(`\n${c.bold}${c.cyan}Available Curated Agent Skills:${c.reset}\n`);
  if (!fs.existsSync(SKILLS_ROOT)) {
    console.log('No skills directory found.');
    return;
  }
  const skills = fs.readdirSync(SKILLS_ROOT).filter(f => fs.statSync(path.join(SKILLS_ROOT, f)).isDirectory());
  skills.forEach(sk => {
    let desc = '';
    const skillMd = path.join(SKILLS_ROOT, sk, 'SKILL.md');
    if (fs.existsSync(skillMd)) {
      const content = fs.readFileSync(skillMd, 'utf8');
      const match = content.match(/description:\s*(.+)/i);
      if (match) desc = match[1].trim();
    }
    console.log(`  ${c.green}• ${sk.padEnd(28)}${c.reset} ${c.gray}${desc.slice(0, 70)}${c.reset}`);
  });
  console.log(`\n${c.yellow}Install any skill via:${c.reset} npx agent-harness add-skill <name>\n`);
}

function handleAddSkill(args) {
  const skillName = args[1];
  if (!skillName) {
    console.log(`${c.red}Error:${c.reset} Please provide a skill name.`);
    console.log(`Example: npx agent-harness add-skill playwright-e2e`);
    return;
  }

  const srcSkill = path.join(SKILLS_ROOT, skillName);
  if (!fs.existsSync(srcSkill)) {
    console.log(`${c.red}Error:${c.reset} Skill '${skillName}' not found.`);
    console.log(`Run ${c.yellow}npx agent-harness list-skills${c.reset} to see all available skills.`);
    return;
  }

  const destDir = path.join(process.cwd(), '.agents', 'skills', skillName);
  copyRecursiveSync(srcSkill, destDir);
  const cfgPath = path.join(process.cwd(), '.agents', 'config.json');
  if (fs.existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      cfg.registry = cfg.registry || {};
      cfg.registry.skills = collectInstalledSkills(path.join(process.cwd(), '.agents'));
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
    } catch (e) {}
  }
  console.log(`${c.green}✔ Skill '${skillName}' installed into .agents/skills/${skillName}${c.reset}`);
}

function handleReport() {
  const targetDir = process.cwd();
  const agentsDir = path.join(targetDir, '.agents');
  const configPath = path.join(agentsDir, 'config.json');
  if (!fs.existsSync(configPath)) {
    console.log(`${c.red}✖ No .agents/config.json found.${c.reset} Run ${c.cyan}npx create-agent-harness${c.reset} first.\n`);
    process.exit(1);
  }
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    console.log(`${c.red}✖ Invalid JSON in .agents/config.json${c.reset}\n`);
    process.exit(1);
  }

  const { skillCount, estSkillTokens } = measureSkillTokens(agentsDir);
  const brokenLinks = findBrokenMarkdownLinks(targetDir);
  const mcpAudit = auditMcpConfigs(targetDir, config);

  console.log(`\n${c.bold}${c.cyan}=== Agent Harness Field Report (Anonymized — Zero Network Telemetry) ===${c.reset}\n`);
  console.log('```markdown');
  console.log('### Agent Harness Field Report');
  console.log(`- **Harness Version:** ${config.version || PKG_VERSION}`);
  console.log(`- **Stack / Mode:** \`${config.stack || 'unknown'}\` (\`${config.standardsMode || 'unknown'}\`)`);
  console.log(`- **Adapters:** ${(config.adapters || []).join(', ') || 'none'}`);
  console.log(`- **Smart-Zone Skills:** ${skillCount} skills (~${estSkillTokens} tok/turn)`);
  console.log(`- **Link Integrity:** ${brokenLinks.length === 0 ? 'PASS (0 broken links)' : `WARN (${brokenLinks.length} broken)`}`);
  console.log(`- **MCP Secret Hygiene:** ${mcpAudit.secretHits.length === 0 ? 'PASS' : `FAIL (${mcpAudit.secretHits.length} hit(s))`}`);
  console.log('- **Model / IDE Used:** <!-- e.g. Claude Code / Codex / Cursor + model name -->');
  console.log('- **Task Outcome & Findings:** <!-- What worked, what broke, or llm-eval grader score -->');
  console.log('```\n');
  console.log(`${c.gray}Submit this anonymized snippet (zero repo names or code) at:${c.reset}`);
  console.log(`${c.cyan}https://github.com/wanderpe/agent-harness/issues/new?template=eval_report.md${c.reset}\n`);
}

function showHelp() {
  console.log(`
${c.bold}${c.cyan}agent-harness CLI${c.reset} - Reusable Agentic Engineering Harness

${c.bold}USAGE:${c.reset}
  npx agent-harness <command> [options]

${c.bold}COMMANDS:${c.reset}
  ${c.green}init${c.reset}                  Scaffold .agents harness into current repository
  ${c.green}init --stack <name>${c.reset}   Scaffold stack (or comma-separated monorepo stacks, e.g. nextjs,python-fastapi):
                        • nextjs
                        • laravel
                        • node-typescript
                        • python-fastapi
                        • base-only
  ${c.green}init --mode <type>${c.reset}    Golden standard mode:
                        • existing  (reference your real codebase files — no starter examples)
                        • greenfield (include starter golden examples for chosen stack)
  ${c.green}init --adapters <list>${c.reset} Cross-agent adapters (default: all):
                        • all (Claude Code + Cursor + VS Code Copilot + native AGENTS.md)
                        • claude,cursor,copilot (comma-separated subset)
                        • none (AGENTS.md + .agents/ only)
  ${c.green}init --launch [cli]${c.reset}   Auto-launch claude or codex CLI after init for onboarding
  ${c.green}doctor${c.reset}                Audit .agents/ health, token budget, IDE links, MCP secrets & QA prereqs
  ${c.green}verify${c.reset}                Run deterministic Outside Judge checks from .agents/config.json
  ${c.green}verify --record-qa --task <id>${c.reset}  Run verify and record candidate-bound QA evidence
  ${c.green}release-check --task <id>${c.reset}       Read-only gate verifying fresh QA evidence for current patch
  ${c.green}report${c.reset}                Print an anonymized Markdown field report (0 telemetry) for GitHub Issues
  ${c.green}update${c.reset}                Safely refresh agents/skills/scripts without touching memory/rules
  ${c.green}update --dry-run${c.reset}      Preview update without modifying files
  ${c.green}list-skills${c.reset}           List all curated autonomous engineering skills
  ${c.green}add-skill <name>${c.reset}      Add a specific curated skill to .agents/skills/
  ${c.green}help${c.reset}                  Show this help manual

${c.bold}EXAMPLES:${c.reset}
  npx create-agent-harness
  npx create-agent-harness --stack nextjs
  npx create-agent-harness doctor
  npx create-agent-harness verify --record-qa --task fix/my-bug
  npx create-agent-harness release-check --task fix/my-bug
  npx create-agent-harness update
  npx create-agent-harness add-skill retro
`);
}

async function main() {
  const args = process.argv.slice(2);
  // Default to `init` when invoked as `npx create-agent-harness` or `npx create-agent-harness --stack nextjs`
  const first = args[0];
  const command = (!first || first.startsWith('--')) ? (first === '--help' || first === '-h' || first === '--version' || first === '-v' ? first : 'init') : first;

  switch (command) {
    case 'init':
      await handleInit(args);
      break;
    case 'doctor':
      handleDoctor();
      break;
    case 'verify':
      handleVerify(args);
      break;
    case 'release-check':
      handleReleaseCheck(args);
      break;
    case 'report':
      handleReport();
      break;
    case 'update':
      handleUpdate(args);
      break;
    case 'list':
    case 'list-skills':
      handleListSkills();
      break;
    case 'add':
    case 'add-skill':
      handleAddSkill(args);
      break;
    case 'help':
    case '--help':
    case '-h':
      showHelp();
      break;
    case '--version':
    case '-v':
      console.log(PKG_VERSION);
      break;
    default:
      console.log(`${c.red}Unknown command: ${command}${c.reset}`);
      showHelp();
      process.exit(1);
  }
}

main().catch(err => {
  console.error(`${c.red}Fatal error:${c.reset}`, err);
  process.exit(1);
});
