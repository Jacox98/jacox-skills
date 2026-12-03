import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const gatePath = fileURLToPath(new URL('../quality-gates/templates/gate.mjs', import.meta.url));

function project(t, config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jacox-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  if (config !== undefined) writeConfig(dir, config);
  return dir;
}

function writeConfig(dir, config) {
  fs.writeFileSync(path.join(dir, 'gates.json'), `${JSON.stringify(config, null, 2)}\n`);
}

function gate(dir, args = []) {
  return spawnSync(process.execPath, [gatePath, ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

function readReport(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, '.gate', 'report.json'), 'utf8'));
}

function lines(stdout) {
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

test('all checks pass: exit 0, report ok, combined stdout+stderr logs', (t) => {
  const dir = project(t, {
    evidence: '.gate',
    checks: [
      { id: 'first', layer: 'code', run: 'node -e "console.log(\'hello-out\')"' },
      {
        id: 'second',
        layer: 'product',
        run: 'node -e "console.log(\'alpha\'); console.error(\'beta\'); process.stdout.write(\'gamma\')"',
      },
    ],
  });

  const result = gate(dir);
  assert.equal(result.status, 0, result.stderr);

  const output = lines(result.stdout);
  assert.equal(output.length, 3);
  assert.match(output[0], /^PASS code\/first \d+ms$/);
  assert.match(output[1], /^PASS product\/second \d+ms$/);
  assert.match(output[2], /^GATE PASS 2 passed, 0 failed, 0 timed out, 0 waived \(\d+ms\)$/);

  const report = readReport(dir);
  assert.deepEqual(Object.keys(report).sort(), [
    'checks',
    'config',
    'finishedAt',
    'ok',
    'startedAt',
  ]);
  assert.equal(report.ok, true);
  assert.equal(report.config, 'gates.json');
  assert.equal(new Date(report.startedAt).toISOString(), report.startedAt);
  assert.equal(new Date(report.finishedAt).toISOString(), report.finishedAt);
  assert.equal(report.checks.length, 2);

  const [first, second] = report.checks;
  assert.deepEqual(Object.keys(first).sort(), [
    'blocking',
    'durationMs',
    'exitCode',
    'id',
    'layer',
    'log',
    'status',
    'waiver',
  ]);
  assert.equal(first.id, 'first');
  assert.equal(first.layer, 'code');
  assert.equal(first.status, 'pass');
  assert.equal(first.blocking, true);
  assert.equal(first.exitCode, 0);
  assert.equal(typeof first.durationMs, 'number');
  assert.ok(first.durationMs >= 0);
  assert.equal(first.log, '.gate/first.log');
  assert.equal(first.waiver, null);

  assert.equal(second.id, 'second');
  assert.equal(second.status, 'pass');
  assert.equal(second.log, '.gate/second.log');

  const firstLog = fs.readFileSync(path.join(dir, '.gate', 'first.log'), 'utf8');
  assert.match(firstLog, /hello-out/);

  const secondLog = fs.readFileSync(path.join(dir, '.gate', 'second.log'), 'utf8');
  assert.match(secondLog, /alpha/);
  assert.match(secondLog, /beta/);
  assert.match(secondLog, /gamma/);
});

test('a blocking failure exits 1 and later checks still run', (t) => {
  const dir = project(t, {
    checks: [
      {
        id: 'broken',
        layer: 'code',
        run: 'node -e "console.error(\'boom\'); process.exit(3)"',
        timeout: 10,
      },
      {
        id: 'after',
        layer: 'code',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'after.ran\', \'1\')"',
        timeout: 10,
      },
    ],
  });

  const result = gate(dir);
  assert.equal(result.status, 1);

  const output = lines(result.stdout);
  assert.match(output[0], /^FAIL code\/broken \d+ms$/);
  assert.match(output[1], /^PASS code\/after \d+ms$/);
  assert.match(output[2], /^GATE FAIL 1 passed, 1 failed, 0 timed out, 0 waived \(\d+ms\)$/);

  const report = readReport(dir);
  assert.equal(report.ok, false);
  assert.equal(report.checks[0].status, 'fail');
  assert.equal(report.checks[0].exitCode, 3);
  assert.equal(report.checks[0].blocking, true);
  assert.equal(report.checks[1].status, 'pass');

  assert.ok(fs.existsSync(path.join(dir, 'after.ran')));
  assert.ok(fs.existsSync(path.join(dir, '.gate', 'broken.log')));
  assert.ok(fs.existsSync(path.join(dir, '.gate', 'after.log')));
  assert.match(fs.readFileSync(path.join(dir, '.gate', 'broken.log'), 'utf8'), /boom/);
});

test('a timed-out check is killed with its process group and exits 1', (t) => {
  const dir = project(t, {
    checks: [
      {
        id: 'slow',
        layer: 'product',
        run:
          'node -e "setTimeout(() => require(\'node:fs\').writeFileSync(\'late.txt\', \'x\'), 3000)"',
        timeout: 1,
      },
      {
        id: 'after',
        layer: 'code',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'after-timeout.ran\', \'1\')"',
        timeout: 10,
      },
    ],
  });

  const result = gate(dir);
  assert.equal(result.status, 1);

  const output = lines(result.stdout);
  assert.match(output[0], /^TIMEOUT product\/slow \d+ms$/);
  assert.match(output[1], /^PASS code\/after \d+ms$/);
  assert.match(output[2], /^GATE FAIL 1 passed, 0 failed, 1 timed out, 0 waived \(\d+ms\)$/);

  const report = readReport(dir);
  assert.equal(report.ok, false);
  assert.equal(report.checks[0].status, 'timeout');
  assert.equal(report.checks[0].exitCode, null);
  assert.equal(report.checks[0].blocking, true);

  assert.equal(fs.existsSync(path.join(dir, 'late.txt')), false, 'killed child wrote late.txt');
  assert.ok(fs.existsSync(path.join(dir, 'after-timeout.ran')));
});

test('a failing check with a future waiver is waived and exits 0', (t) => {
  const dir = project(t, {
    checks: [
      {
        id: 'legacy',
        layer: 'infra',
        run: 'node -e "process.exit(1)"',
        blocking: false,
        waiver: { reason: '12 legacy findings, ticket #40', until: '2999-12-31' },
        timeout: 10,
      },
    ],
  });

  const result = gate(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.match(lines(result.stdout)[0], /^WAIVED infra\/legacy \d+ms$/);
  assert.match(lines(result.stdout)[1], /^GATE PASS 0 passed, 0 failed, 0 timed out, 1 waived/);

  const report = readReport(dir);
  assert.equal(report.ok, true);
  assert.equal(report.checks[0].status, 'waived');
  assert.equal(report.checks[0].blocking, false);
  assert.deepEqual(report.checks[0].waiver, {
    reason: '12 legacy findings, ticket #40',
    until: '2999-12-31',
    expired: false,
  });
});

test('an expired waiver is blocking and the report says it expired', (t) => {
  const dir = project(t, {
    checks: [
      {
        id: 'legacy',
        layer: 'infra',
        run: 'node -e "process.exit(1)"',
        blocking: false,
        waiver: { reason: '12 legacy findings, ticket #40', until: '2000-01-01' },
        timeout: 10,
      },
    ],
  });

  const result = gate(dir);
  assert.equal(result.status, 1);

  const output = lines(result.stdout);
  assert.match(output[0], /^FAIL infra\/legacy \d+ms$/);
  assert.match(output[1], /^GATE FAIL/);

  const report = readReport(dir);
  assert.equal(report.ok, false);
  assert.equal(report.checks[0].status, 'fail');
  assert.equal(report.checks[0].blocking, true);
  assert.equal(report.checks[0].waiver.expired, true);
  assert.equal(report.checks[0].waiver.until, '2000-01-01');
});

test('invalid config lists every problem, runs nothing, and exits 2', (t) => {
  const dir = project(t, {
    checks: [
      { id: 'dup', layer: 'code', run: 'true' },
      { id: 'dup', layer: 'ui', run: 'true' },
      { id: 'unwaived', layer: 'code', run: 'true', blocking: false },
      { id: 'empty-run', layer: 'security', run: '' },
    ],
  });

  const result = gate(dir, ['--bogus', '--only', 'ghost']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown flag: --bogus/);
  assert.match(result.stderr, /--only id not found: ghost/);
  assert.match(result.stderr, /duplicate id/);
  assert.match(result.stderr, /layer must be one of code, product, infra, security/);
  assert.match(result.stderr, /blocking:false requires a valid waiver/);
  assert.match(result.stderr, /run must be a non-empty string/);
  assert.equal(fs.existsSync(path.join(dir, '.gate')), false);
  assert.equal(result.stdout.trim(), '');
});

test('missing config, unknown flags, and unknown --only ids exit 2', (t) => {
  const empty = project(t);
  const missing = gate(empty, ['--config', 'missing.json']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /config file not found: missing\.json/);

  const dir = project(t, {
    checks: [
      {
        id: 'real',
        layer: 'code',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'ran\', \'1\')"',
      },
    ],
  });

  const unknownFlag = gate(dir, ['--bogus']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /unknown flag: --bogus/);

  const unknownOnly = gate(dir, ['--only', 'ghost']);
  assert.equal(unknownOnly.status, 2);
  assert.match(unknownOnly.stderr, /--only id not found: ghost/);

  const unknownLayer = gate(dir, ['--layer', 'ui']);
  assert.equal(unknownLayer.status, 2);
  assert.match(unknownLayer.stderr, /unknown layer in --layer: ui/);

  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  assert.equal(fs.existsSync(path.join(dir, '.gate')), false);
});

test('--only and --layer filter the checks that run', (t) => {
  const dir = project(t, {
    checks: [
      {
        id: 'one',
        layer: 'code',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'one.ran\', \'1\')"',
      },
      {
        id: 'two',
        layer: 'product',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'two.ran\', \'1\')"',
      },
      {
        id: 'three',
        layer: 'code',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'three.ran\', \'1\')"',
      },
    ],
  });

  const only = gate(dir, ['--only', 'one']);
  assert.equal(only.status, 0, only.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'one.ran')), true);
  assert.equal(fs.existsSync(path.join(dir, 'two.ran')), false);
  assert.equal(fs.existsSync(path.join(dir, 'three.ran')), false);
  assert.deepEqual(
    readReport(dir).checks.map((check) => check.id),
    ['one'],
  );
  assert.equal(lines(only.stdout).length, 2);

  const filtered = gate(dir, ['--only', 'two,three', '--layer', 'code']);
  assert.equal(filtered.status, 0, filtered.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'two.ran')), false);
  assert.equal(fs.existsSync(path.join(dir, 'three.ran')), true);
  assert.deepEqual(
    readReport(dir).checks.map((check) => check.id),
    ['three'],
  );
  assert.match(lines(filtered.stdout)[0], /^PASS code\/three /);
});

test('checks run in the config directory and evidence is relative to it', (t) => {
  const dir = project(t);
  const configDir = path.join(dir, 'nested');
  fs.mkdirSync(configDir);
  writeConfig(configDir, {
    evidence: 'out',
    checks: [
      {
        id: 'cwd',
        layer: 'code',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'cwd.marker\', \'1\')"',
      },
    ],
  });

  const result = gate(dir, ['--config', 'nested/gates.json']);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(path.join(configDir, 'cwd.marker')));
  assert.equal(fs.existsSync(path.join(dir, 'cwd.marker')), false);

  const report = JSON.parse(
    fs.readFileSync(path.join(configDir, 'out', 'report.json'), 'utf8'),
  );
  assert.equal(report.config, 'gates.json');
  assert.equal(report.checks[0].log, 'out/cwd.log');
  assert.ok(fs.existsSync(path.join(configDir, 'out', 'cwd.log')));
});

test('--list prints the checks and runs nothing', (t) => {
  const dir = project(t, {
    checks: [
      {
        id: 'marker',
        layer: 'code',
        run: 'node -e "require(\'node:fs\').writeFileSync(\'ran\', \'1\')"',
      },
      {
        id: 'waived-check',
        layer: 'infra',
        run: 'true',
        blocking: false,
        waiver: { reason: 'legacy', until: '2999-12-31' },
      },
    ],
  });

  const result = gate(dir, ['--list']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  assert.equal(fs.existsSync(path.join(dir, '.gate')), false);

  const output = lines(result.stdout);
  assert.equal(output.length, 2);
  const marker = output[0].split('\t');
  assert.equal(marker.length, 4);
  assert.deepEqual(marker.slice(0, 3), ['marker', 'code', 'blocking']);
  assert.equal(
    marker[3],
    'node -e "require(\'node:fs\').writeFileSync(\'ran\', \'1\')"',
  );
  assert.deepEqual(output[1].split('\t').slice(0, 3), ['waived-check', 'infra', 'waived until 2999-12-31']);
});
