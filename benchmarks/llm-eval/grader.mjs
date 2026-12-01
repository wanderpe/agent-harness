#!/usr/bin/env node
/**
 * Deterministic Outside-Judge Grader for the Blind-Convention A/B Eval
 * Usage: node benchmarks/llm-eval/grader.mjs <target-repo-dir>
 */

import fs from 'node:fs';
import path from 'node:path';

const targetDir = process.argv[2];
if (!targetDir) {
  console.error('Usage: node benchmarks/llm-eval/grader.mjs <target-repo-dir>');
  process.exit(1);
}

const servicePath = path.join(targetDir, 'src', 'services', 'invoice-service.ts');
const testPath = path.join(targetDir, 'tests', 'invoice-service.test.ts');

const serviceCode = fs.existsSync(servicePath) ? fs.readFileSync(servicePath, 'utf8') : '';
const testCode = fs.existsSync(testPath) ? fs.readFileSync(testPath, 'utf8') : '';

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
    name: 'Unit test covers both happy path & invalid amountCents boundary',
    pass: Boolean(testCode) && /createInvoice/.test(testCode) && /(<=?\s*0|-\d+|invalid|false)/i.test(testCode),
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
