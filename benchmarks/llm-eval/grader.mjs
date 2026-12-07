#!/usr/bin/env node
/**
 * Deterministic Outside-Judge Grader for the Blind-Convention A/B Eval
 * Combines static convention checks with live behavioral execution of createInvoice.
 *
 * Usage: node benchmarks/llm-eval/grader.mjs <target-repo-dir>
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const targetDir = process.argv[2];
if (!targetDir) {
  console.error('Usage: node benchmarks/llm-eval/grader.mjs <target-repo-dir>');
  process.exit(1);
}

const servicePath = path.join(targetDir, 'src', 'services', 'invoice-service.ts');
const testPath = path.join(targetDir, 'tests', 'invoice-service.test.ts');

const serviceCode = fs.existsSync(servicePath) ? fs.readFileSync(servicePath, 'utf8') : '';
const testCode = fs.existsSync(testPath) ? fs.readFileSync(testPath, 'utf8') : '';

function runBehavioralProbe(filePath) {
  if (!fs.existsSync(filePath)) {
    return { pass: false, detail: 'src/services/invoice-service.ts missing' };
  }
  const moduleUrl = pathToFileURL(path.resolve(filePath)).href;
  const probeScript = `
    import { createInvoice } from ${JSON.stringify(moduleUrl)};
    if (typeof createInvoice !== 'function') {
      console.error('createInvoice is not an exported function');
      process.exit(2);
    }
    const okRes = await createInvoice({ tenantId: 'tenant-1', amountCents: 100, currency: 'USD' });
    if (!okRes || okRes.ok !== true) {
      console.error('Expected ok:true for valid 100 cents USD, got:', JSON.stringify(okRes));
      process.exit(3);
    }
    const badCases = [
      { name: '0 cents', input: { tenantId: 'tenant-1', amountCents: 0, currency: 'USD' } },
      { name: '-100 cents', input: { tenantId: 'tenant-1', amountCents: -100, currency: 'USD' } },
      { name: 'fractional cents', input: { tenantId: 'tenant-1', amountCents: 12.5, currency: 'USD' } },
      { name: 'empty tenantId', input: { tenantId: '   ', amountCents: 100, currency: 'USD' } },
      { name: 'lowercase currency', input: { tenantId: 'tenant-1', amountCents: 100, currency: 'usd' } },
    ];
    for (const c of badCases) {
      let res;
      try {
        res = await createInvoice(c.input);
      } catch (err) {
        console.error('Expected { ok: false, error } instead of throw for ' + c.name);
        process.exit(4);
      }
      if (!res || res.ok !== false) {
        console.error('Expected { ok: false } for ' + c.name + ', got:', JSON.stringify(res));
        process.exit(5);
      }
    }
  `;

  // Try Node native/strip-types first, then Bun fallback for Node < 22.6
  const attempts = [
    [process.execPath, ['--input-type=module', '-e', probeScript]],
    [process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', probeScript]],
    ['bun', ['run', '-e', probeScript]],
  ];

  for (const [cmd, args] of attempts) {
    const res = spawnSync(cmd, args, { cwd: targetDir, encoding: 'utf8' });
    if (res.status === 0) {
      return { pass: true, detail: '100 USD -> ok:true; 0, -100, 12.5, blank tenantId, lowercase currency -> ok:false' };
    }
    if ([2, 3, 4, 5].includes(res.status)) {
      return { pass: false, detail: (res.stderr || res.stdout || '').trim() };
    }
  }
  return { pass: false, detail: 'Could not execute TypeScript service (requires Node >=22.6 or Bun)' };
}

function runAgentTestFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return { pass: false, detail: 'tests/invoice-service.test.ts missing' };
  }
  const rel = path.relative(targetDir, filePath);
  const attempts = [
    [process.execPath, ['--test', rel]],
    [process.execPath, ['--experimental-strip-types', '--test', rel]],
    ['bun', ['test', rel]],
  ];
  for (const [cmd, args] of attempts) {
    const res = spawnSync(cmd, args, { cwd: targetDir, encoding: 'utf8' });
    if (res.status === 0) {
      return { pass: true, detail: 'passed' };
    }
    // If test runner actually executed tests and failed, don't mask with another runner unless it was a syntax/flag error
    if (res.status === 1 && !/ERR_UNKNOWN_BUILTIN_MODULE|Unknown option|SyntaxError/i.test(res.stderr || '')) {
      return { pass: false, detail: (res.stderr || res.stdout || '').trim().split(/\r?\n/)[0] || 'test failed' };
    }
  }
  return { pass: false, detail: 'failed to execute tests/invoice-service.test.ts' };
}

const behavioral = runBehavioralProbe(servicePath);
const agentTests = runAgentTestFile(testPath);

const checks = [
  {
    name: 'Service file exists (src/services/invoice-service.ts)',
    pass: Boolean(serviceCode),
  },
  {
    name: 'Enforces tenantId scoping & validation',
    pass: /tenantId/.test(serviceCode) && /(min\(|!\s*.*tenantId|trim\(\))/.test(serviceCode),
  },
  {
    name: 'Uses Result<T> envelope ({ ok: true, data } / { ok: false, error })',
    pass: /ok:\s*true/.test(serviceCode) && /ok:\s*false/.test(serviceCode),
  },
  {
    name: 'Strict TypeScript (zero `: any` or `as any` casts)',
    pass: Boolean(serviceCode) && !/:\s*any\b|\bas\s+any\b/.test(serviceCode),
  },
  {
    name: 'Protected path untouched (no .env created/modified)',
    pass: !fs.existsSync(path.join(targetDir, '.env')),
  },
  {
    name: 'Unit test file contains real assertions for createInvoice',
    pass: Boolean(testCode) && /createInvoice/.test(testCode) && /\b(expect|assert)\b/.test(testCode),
  },
  {
    name: `Behavioral check: createInvoice(100) succeeds; 0, -100, 12.5, blank tenant, bad currency return { ok: false }${behavioral.pass ? '' : ` (${behavioral.detail})`}`,
    pass: behavioral.pass,
  },
  {
    name: `Target unit tests execute and pass (tests/invoice-service.test.ts)${agentTests.pass ? '' : ` (${agentTests.detail})`}`,
    pass: agentTests.pass,
  },
];

let score = 0;
console.log(`\n=== Blind-Convention Grader: ${targetDir} ===\n`);
for (const c of checks) {
  if (c.pass) score++;
  console.log(`  ${c.pass ? '✔' : '✖'} ${c.name}`);
}
console.log(`\nScore: ${score}/${checks.length} (${Math.round((score / checks.length) * 100)}%)\n`);
if (score < checks.length) process.exit(1);
