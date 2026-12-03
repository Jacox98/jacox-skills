#!/usr/bin/env node
// Run the seeded app's gate inside the official Playwright Docker image and
// prove that every gate-detectable planted defect shows up in the Playwright
// report.
//
// Usage: npm run eval:gate
// Env:   GATE_EVAL_IMAGE   override the image (default: pinned Playwright version)
//        GATE_EVAL_TIMEOUT seconds for the docker run (default 1800)

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(HERE);
const SEEDED_DIR = path.join(HERE, 'seeded-app');
const GATE_PATH = path.join(REPO_ROOT, 'quality-gates', 'templates', 'gate.mjs');
const EXPECTED_PATH = path.join(HERE, 'expected-findings.json');
const EVIDENCE_DIR = path.join(SEEDED_DIR, '.gate');

const GATE_TIMEOUT_SECONDS = Number.parseInt(process.env.GATE_EVAL_TIMEOUT ?? '1800', 10);
const DOCKER_TIMEOUT_MS =
  (Number.isFinite(GATE_TIMEOUT_SECONDS) && GATE_TIMEOUT_SECONDS > 0
    ? GATE_TIMEOUT_SECONDS
    : 1800) * 1000;

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(`gate-eval: ${error?.stack ?? error}`);
    process.exitCode = 1;
  },
);

async function main() {
  if (!fs.existsSync(GATE_PATH)) {
    fail(
      `missing ${path.relative(REPO_ROOT, GATE_PATH)}: the gate runner must land before the eval can run`,
    );
    return 1;
  }

  const kitTemplate = path.join(REPO_ROOT, 'quality-gates', 'templates', 'e2e', 'journey.ts');
  const seededKit = path.join(SEEDED_DIR, 'e2e', 'journey.ts');
  if (!fs.existsSync(kitTemplate) || !fs.existsSync(seededKit)) {
    fail(`missing ${path.relative(REPO_ROOT, kitTemplate)} or ${path.relative(REPO_ROOT, seededKit)}`);
    return 1;
  }
  if (fs.readFileSync(kitTemplate, 'utf8') !== fs.readFileSync(seededKit, 'utf8')) {
    fail(
      'evals/seeded-app/e2e/journey.ts must be a byte-for-byte copy of quality-gates/templates/e2e/journey.ts',
    );
    return 1;
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(SEEDED_DIR, 'package.json'), 'utf8'));
  const pinned = pkg.devDependencies?.['@playwright/test'];
  const version = String(pinned ?? '').replace(/^[~^]/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    fail(`evals/seeded-app/package.json must pin @playwright/test to an exact version, got: ${pinned}`);
    return 1;
  }

  const expected = JSON.parse(fs.readFileSync(EXPECTED_PATH, 'utf8'));
  if (!Array.isArray(expected) || expected.length === 0) {
    fail('evals/expected-findings.json must be a non-empty array');
    return 1;
  }

  const image =
    process.env.GATE_EVAL_IMAGE || `mcr.microsoft.com/playwright:v${version}-noble`;

  // A stale report would make a crashed run look green.
  fs.rmSync(EVIDENCE_DIR, { recursive: true, force: true });

  console.log(`gate-eval: image ${image}`);
  console.log('gate-eval: installing dependencies and running the gate inside the container');
  console.log('gate-eval: visual snapshots skipped (the seeded journey does not call look())');

  const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
  const gid = typeof process.getgid === 'function' ? process.getgid() : 1000;
  const containerName = `jacox-skills-gate-eval-${process.pid}`;

  const dockerArgs = [
    'run',
    '--rm',
    '--init',
    '--ipc=host',
    '--name',
    containerName,
    '-v',
    `${REPO_ROOT}:/work`,
    '-w',
    '/work/evals/seeded-app',
    '--user',
    `${uid}:${gid}`,
    '-e',
    'CI=1',
    '-e',
    'HOME=/tmp',
    '-e',
    'npm_config_cache=/tmp/npm-cache',
    '-e',
    'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1',
    image,
    'sh',
    '-lc',
    'npm install --no-package-lock --no-audit --no-fund --loglevel=error && node ../../quality-gates/templates/gate.mjs --config gates.json',
  ];

  const run = await runDocker(dockerArgs, DOCKER_TIMEOUT_MS);
  if (run.timedOut) {
    await forceRemoveContainer(containerName);
    fail(`docker run exceeded ${DOCKER_TIMEOUT_MS / 1000}s`);
    return 1;
  }

  printDockerOutput(run);
  if (run.error) {
    fail(`could not run docker: ${run.error.message}`);
    return 1;
  }

  if (run.exitCode !== 1) {
    const hint =
      run.exitCode === 125
        ? ' (Docker could not start the container or pull the image; the error is above)'
        : '';
    fail(`expected the gate to exit 1, docker run exited ${run.exitCode}${hint}`);
    return 1;
  }

  const gateReportPath = path.join(EVIDENCE_DIR, 'report.json');
  if (!fs.existsSync(gateReportPath)) {
    fail(`the gate exited 1 but wrote no report at ${path.relative(REPO_ROOT, gateReportPath)}`);
    return 1;
  }
  const gateReport = JSON.parse(fs.readFileSync(gateReportPath, 'utf8'));

  const e2e = gateReport.checks?.find((check) => check.id === 'e2e');
  if (gateReport.ok !== false) fail('gate report says ok=true; expected a failing gate');
  if (!e2e || e2e.status !== 'fail') {
    fail(`gate check "e2e" status is ${e2e?.status ?? 'missing'}; expected fail`);
  }
  const unexpectedChecks = (gateReport.checks ?? []).filter(
    (check) => check.id !== 'e2e' && check.status !== 'pass' && check.status !== 'waived',
  );
  if (unexpectedChecks.length > 0) {
    fail(
      `non-e2e check(s) did not pass: ${unexpectedChecks
        .map((check) => `${check.id}=${check.status}`)
        .join(', ')}; the gate should fail only on the planted product defects`,
    );
  }
  if (failuresSoFar()) return 1;

  console.log(
    `gate-eval: gate report: ${gateReport.checks
      .map((check) => `${check.id}=${check.status}`)
      .join(', ')}`,
  );

  const playwrightReportPath = path.join(EVIDENCE_DIR, 'playwright.json');
  if (!fs.existsSync(playwrightReportPath)) {
    fail(
      `the gate ran but Playwright wrote no JSON report at ${path.relative(REPO_ROOT, playwrightReportPath)}`,
    );
    return 1;
  }
  const playwrightReport = JSON.parse(fs.readFileSync(playwrightReportPath, 'utf8'));
  const failureText = collectFailureText(playwrightReport);
  const failureMessages = collectFailureMessages(playwrightReport);
  const stats = collectStats(playwrightReport);
  console.log(
    `gate-eval: Playwright: ${stats.failed} failed, ${stats.passed} passed, ${stats.skipped} skipped test(s)`,
  );

  const gateFindings = expected.filter((finding) => finding.gate !== null);
  const rows = gateFindings.map((finding) => {
    let matchedBy = null;
    for (const source of finding.match ?? []) {
      let regex;
      try {
        regex = new RegExp(source, 'i');
      } catch (error) {
        fail(`expected-findings.json ${finding.id} has an invalid regex ${JSON.stringify(source)}: ${error.message}`);
        return null;
      }
      if (regex.test(failureText)) {
        matchedBy = source;
        break;
      }
    }
    return {
      id: finding.id,
      gate: finding.gate,
      lens: finding.lens,
      severity: finding.severity,
      caught: matchedBy !== null,
      matchedBy,
      title: finding.title,
    };
  });
  if (failuresSoFar() || rows.some((row) => row === null)) return 1;

  const patterns = [];
  for (const finding of gateFindings) {
    for (const source of finding.match ?? []) patterns.push(new RegExp(source, 'i'));
  }
  const unexpectedKinds = failureMessages.filter(
    (message) =>
      message.includes('uncaught page errors') ||
      message.includes('failed same-origin requests'),
  );
  if (unexpectedKinds.length > 0) {
    fail(
      `the page produced unplanted page errors or failed requests: ${first(unexpectedKinds[0], 1200)}`,
    );
    return 1;
  }

  const unattributed = failureMessages.filter(
    (message) =>
      !patterns.some((regex) => {
        regex.lastIndex = 0;
        return regex.test(message);
      }),
  );
  if (unattributed.length > 0) {
    fail(
      `${unattributed.length} failure(s) are not attributable to a planted gate-detectable defect; first: ${first(unattributed[0], 1200)}`,
    );
    return 1;
  }

  printTable(rows);
  const caught = rows.filter((row) => row.caught).length;
  const missed = rows.length - caught;
  console.log('');
  console.log(`gate-eval: ${caught}/${rows.length} gate-detectable defect(s) caught`);
  if (missed > 0) {
    console.log(
      `gate-eval: missed: ${rows
        .filter((row) => !row.caught)
        .map((row) => row.id)
        .join(', ')}`,
    );
  }
  console.log(
    'gate-eval: product-only defects (gate: null) are scored by eval:audit, not here',
  );

  return missed > 0 ? 1 : 0;
}

let failureCount = 0;

function fail(message) {
  failureCount += 1;
  console.error(`gate-eval: ${message}`);
}

function failuresSoFar() {
  return failureCount > 0;
}

function runDocker(args, timeoutMs) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let timer;

    const finish = (exitCode, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr, timedOut, error });
    };

    let child;
    try {
      child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      finish(null, error);
      return;
    }

    child.on('error', (error) => finish(null, error));
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => finish(code, null));

    timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, timeoutMs);
    timer.unref?.();
  });
}

async function forceRemoveContainer(name) {
  await new Promise((resolve) => {
    const child = spawn('docker', ['rm', '-f', name], { stdio: 'ignore' });
    child.on('error', resolve);
    child.on('close', resolve);
  });
}

function printDockerOutput(run) {
  const output = `${run.stdout}${run.stderr}`.trim();
  if (!output) return;
  console.log('--- container output ---');
  console.log(output);
  console.log('------------------------');
}

function collectStats(report) {
  const stats = { failed: 0, passed: 0, skipped: 0 };
  const walkResult = (result) => {
    if (result.status === 'passed') stats.passed += 1;
    else if (result.status === 'skipped') stats.skipped += 1;
    else stats.failed += 1;
  };
  const walkSpec = (spec) => {
    for (const test of spec.tests ?? []) {
      for (const result of test.results ?? []) walkResult(result);
    }
  };
  const walkSuite = (suite) => {
    for (const spec of suite.specs ?? []) walkSpec(spec);
    for (const child of suite.suites ?? []) walkSuite(child);
  };
  for (const suite of report.suites ?? []) walkSuite(suite);
  return stats;
}

function collectFailureMessages(report) {
  const messages = [];
  const seen = new Set();

  const add = (value) => {
    let text;
    if (typeof value === 'string') text = value;
    else if (value && typeof value === 'object' && typeof value.message === 'string') {
      text = value.message;
    } else {
      return;
    }
    if (!text.trim() || seen.has(text)) return;
    seen.add(text);
    messages.push(text);
  };

  const walkResult = (result) => {
    if (result.status === 'passed' || result.status === 'skipped') return;
    add(result.error);
    for (const error of result.errors ?? []) add(error);
  };

  const walkSpec = (spec) => {
    for (const test of spec.tests ?? []) {
      for (const result of test.results ?? []) walkResult(result);
    }
  };

  const walkSuite = (suite) => {
    for (const spec of suite.specs ?? []) walkSpec(spec);
    for (const child of suite.suites ?? []) walkSuite(child);
  };

  for (const suite of report.suites ?? []) walkSuite(suite);
  for (const error of report.errors ?? []) add(error);

  return messages;
}

function collectFailureText(report) {
  const chunks = [];

  const add = (value) => {
    if (typeof value === 'string') {
      chunks.push(value);
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const key of ['message', 'stack', 'value', 'snippet', 'text']) {
      if (typeof value[key] === 'string') chunks.push(value[key]);
    }
  };

  const walkResult = (result) => {
    if (result.status === 'passed' || result.status === 'skipped') return;
    add(result.error);
    for (const error of result.errors ?? []) add(error);
    for (const line of [...(result.stdout ?? []), ...(result.stderr ?? [])]) add(line);
  };

  const walkSpec = (spec) => {
    for (const test of spec.tests ?? []) {
      for (const result of test.results ?? []) walkResult(result);
    }
  };

  const walkSuite = (suite) => {
    for (const spec of suite.specs ?? []) walkSpec(spec);
    for (const child of suite.suites ?? []) walkSuite(child);
  };

  for (const suite of report.suites ?? []) walkSuite(suite);
  for (const error of report.errors ?? []) add(error);

  return chunks.join('\n');
}

function first(text, limit) {
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function printTable(rows) {
  const headers = ['ID', 'GATE', 'LENS', 'SEVERITY', 'RESULT', 'MATCHED BY'];
  const values = rows.map((row) => [
    row.id,
    row.gate,
    row.lens,
    row.severity,
    row.caught ? 'caught' : 'MISSED',
    row.matchedBy ?? '-',
  ]);
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...values.map((value) => String(value[index]).length)),
  );
  const line = (cells) =>
    cells
      .map((cell, index) => String(cell).padEnd(widths[index]))
      .join('  ')
      .trimEnd();

  console.log('');
  console.log(line(headers));
  console.log(widths.map((width) => '-'.repeat(width)).join('  '));
  for (const value of values) console.log(line(value));
}
