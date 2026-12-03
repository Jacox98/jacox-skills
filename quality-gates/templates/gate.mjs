#!/usr/bin/env node
// Deterministic quality gate runner.
// Copied into a project as scripts/gate.mjs and run with `node scripts/gate.mjs`.
// Zero dependencies, Node >= 20 ESM. See gates.json for the config format.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LAYERS = new Set(['code', 'product', 'infra', 'security']);
const ID_PATTERN = /^[a-z0-9-]+$/;
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const DEFAULT_EVIDENCE = '.gate';
const DEFAULT_TIMEOUT = 900;

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(`gate: internal error: ${error?.stack ?? error}`);
    process.exitCode = 1;
  },
);

async function main() {
  const { options, problems } = parseArgs(process.argv.slice(2));

  if (options.layer) {
    for (const layer of options.layer) {
      if (!LAYERS.has(layer)) problems.push(`unknown layer in --layer: ${layer}`);
    }
  }

  const configPath = path.resolve(process.cwd(), options.config);
  const configDir = path.dirname(configPath);

  let config = null;
  let configParsed = false;
  let rawConfig;
  try {
    rawConfig = fs.readFileSync(configPath, 'utf8');
  } catch (error) {
    problems.push(
      error.code === 'ENOENT'
        ? `config file not found: ${options.config}`
        : `cannot read config ${options.config}: ${error.message}`,
    );
  }

  if (rawConfig !== undefined) {
    try {
      config = JSON.parse(rawConfig);
      configParsed = true;
    } catch (error) {
      problems.push(`config is not valid JSON: ${error.message}`);
    }
  }

  let checks = [];
  let evidence = DEFAULT_EVIDENCE;
  if (configParsed) {
    const validated = validateConfig(config, problems);
    checks = validated.checks;
    evidence = validated.evidence;

    if (Array.isArray(config?.checks) && options.only) {
      const ids = new Set(checks.map((check) => check.id));
      for (const id of options.only) {
        if (!ids.has(id)) problems.push(`--only id not found: ${id}`);
      }
    }
  }

  if (problems.length > 0) {
    console.error(`gate: configuration error in ${options.config}`);
    for (const problem of problems) console.error(`  - ${problem}`);
    return 2;
  }

  const only = options.only ? new Set(options.only) : null;
  const layers = options.layer ? new Set(options.layer) : null;
  const selected = checks.filter(
    (check) => (!only || only.has(check.id)) && (!layers || layers.has(check.layer)),
  );

  if (options.list) {
    for (const check of selected) console.log(listLine(check));
    return 0;
  }

  const evidenceDir = path.resolve(configDir, evidence);
  try {
    fs.mkdirSync(evidenceDir, { recursive: true });
  } catch (error) {
    console.error(`gate: cannot create evidence directory ${evidenceDir}: ${error.message}`);
    return 2;
  }

  const reportPath = path.join(evidenceDir, 'report.json');
  fs.rmSync(reportPath, { force: true });

  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const results = [];

  for (const check of selected) {
    const outcome = await runCheck(check, configDir, evidenceDir);
    const status =
      !check.effectiveBlocking && (outcome.status === 'fail' || outcome.status === 'timeout')
        ? 'waived'
        : outcome.status;

    results.push({
      id: check.id,
      layer: check.layer,
      status,
      blocking: check.effectiveBlocking,
      exitCode: outcome.exitCode,
      durationMs: outcome.durationMs,
      log: outcome.log,
      waiver: check.waiver
        ? {
            reason: check.waiver.reason,
            until: check.waiver.until,
            expired: check.waiver.expired,
          }
        : null,
    });

    console.log(`${status.toUpperCase()} ${check.layer}/${check.id} ${outcome.durationMs}ms`);
  }

  const ok = results.every(
    (result) => !(result.blocking && (result.status === 'fail' || result.status === 'timeout')),
  );
  const finishedAt = new Date().toISOString();
  const report = {
    ok,
    startedAt,
    finishedAt,
    config: relativePosix(configDir, configPath) || path.basename(configPath),
    checks: results,
  };
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  const counts = { pass: 0, fail: 0, timeout: 0, waived: 0 };
  for (const result of results) counts[result.status] += 1;
  const totalMs = Date.now() - startedMs;
  console.log(
    `GATE ${ok ? 'PASS' : 'FAIL'} ${counts.pass} passed, ${counts.fail} failed, ` +
      `${counts.timeout} timed out, ${counts.waived} waived (${totalMs}ms)`,
  );

  return ok ? 0 : 1;
}

function parseArgs(argv) {
  const problems = [];
  const options = { list: false, only: null, layer: null, config: 'gates.json' };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--list') {
      options.list = true;
      continue;
    }

    const equals = argument.indexOf('=');
    const name = equals === -1 ? argument : argument.slice(0, equals);
    const inline = equals === -1 ? undefined : argument.slice(equals + 1);

    if (name === '--list') {
      problems.push('--list does not take a value');
      continue;
    }

    if (name === '--only' || name === '--layer' || name === '--config') {
      let value = inline;
      if (value === undefined) {
        const next = argv[index + 1];
        if (next === undefined || next.startsWith('-')) {
          problems.push(`${name} requires a value`);
          continue;
        }
        value = next;
        index += 1;
      }
      if (value === '') {
        problems.push(`${name} requires a value`);
        continue;
      }

      if (name === '--config') {
        options.config = value;
      } else {
        const values = value
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean);
        if (values.length === 0) problems.push(`${name} requires at least one value`);
        else options[name.slice(2)] = values;
      }
      continue;
    }

    if (argument.startsWith('-')) problems.push(`unknown flag: ${argument}`);
    else problems.push(`unexpected argument: ${argument}`);
  }

  return { options, problems };
}

function validateConfig(config, problems) {
  const checks = [];
  let evidence = DEFAULT_EVIDENCE;

  if (!isPlainObject(config)) {
    problems.push('config must be a JSON object');
    return { checks, evidence };
  }

  if (config.evidence !== undefined) {
    if (typeof config.evidence !== 'string' || config.evidence.trim() === '') {
      problems.push('evidence must be a non-empty string');
    } else {
      evidence = config.evidence;
    }
  }

  if (!Array.isArray(config.checks)) {
    problems.push('checks must be an array');
    return { checks, evidence };
  }

  const seen = new Map();
  config.checks.forEach((entry, index) => {
    const label = `checks[${index}]`;
    if (!isPlainObject(entry)) {
      problems.push(`${label} must be an object`);
      return;
    }

    let id = '';
    let checkLabel = label;
    if (typeof entry.id !== 'string' || entry.id === '') {
      problems.push(`${label}: id is required and must be a non-empty string`);
    } else if (!ID_PATTERN.test(entry.id)) {
      problems.push(`${label}: id "${entry.id}" is invalid (must match [a-z0-9-]+)`);
    } else {
      id = entry.id;
      checkLabel = `${label} (${id})`;
      if (seen.has(id)) {
        problems.push(`${checkLabel}: duplicate id (already used by checks[${seen.get(id)}])`);
      } else {
        seen.set(id, index);
      }
    }

    let layer = '';
    if (!LAYERS.has(entry.layer)) {
      problems.push(`${checkLabel}: layer must be one of code, product, infra, security`);
    } else {
      layer = entry.layer;
    }

    let run = '';
    if (typeof entry.run !== 'string' || entry.run.trim() === '') {
      problems.push(`${checkLabel}: run must be a non-empty string`);
    } else {
      run = entry.run;
    }

    let timeout = DEFAULT_TIMEOUT;
    if (entry.timeout !== undefined) {
      if (
        typeof entry.timeout !== 'number' ||
        !Number.isFinite(entry.timeout) ||
        entry.timeout <= 0
      ) {
        problems.push(`${checkLabel}: timeout must be a positive number of seconds`);
      } else {
        timeout = entry.timeout;
      }
    }

    let blocking = true;
    if (entry.blocking !== undefined) {
      if (typeof entry.blocking !== 'boolean') {
        problems.push(`${checkLabel}: blocking must be a boolean`);
      } else {
        blocking = entry.blocking;
      }
    }

    let waiver = null;
    if (entry.waiver !== undefined) {
      if (!isPlainObject(entry.waiver)) {
        problems.push(`${checkLabel}: waiver must be an object with reason and until`);
      } else {
        const { reason, until } = entry.waiver;
        let waiverOk = true;

        if (typeof reason !== 'string' || reason.trim() === '') {
          problems.push(`${checkLabel}: waiver.reason must be a non-empty string`);
          waiverOk = false;
        }

        const untilDate = parseIsoDate(until);
        if (!untilDate) {
          problems.push(`${checkLabel}: waiver.until must be an ISO date (YYYY-MM-DD)`);
          waiverOk = false;
        }

        if (waiverOk) waiver = { reason, until, expired: isExpired(untilDate) };
      }
    }

    if (blocking === false && waiver === null) {
      problems.push(`${checkLabel}: blocking:false requires a valid waiver with reason and until`);
    }

    checks.push({
      id: id || String(entry.id ?? ''),
      layer,
      run,
      timeout,
      waiver,
      effectiveBlocking: blocking || waiver === null || waiver.expired,
    });
  });

  return { checks, evidence };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseIsoDate(value) {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function isExpired(date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date.getTime() < today.getTime();
}

function listLine(check) {
  let state;
  if (check.effectiveBlocking) {
    state = check.waiver?.expired ? `blocking (waiver expired ${check.waiver.until})` : 'blocking';
  } else {
    state = `waived until ${check.waiver.until}`;
  }
  return `${check.id}\t${check.layer}\t${state}\t${check.run}`;
}

function relativePosix(from, to) {
  return path.relative(from, to).split(path.sep).join('/');
}

function runCheck(check, configDir, evidenceDir) {
  const logPath = path.join(evidenceDir, `${check.id}.log`);
  const log = relativePosix(configDir, logPath) || path.basename(logPath);
  const startedMs = Date.now();
  const timeoutMs = Math.min(check.timeout * 1000, 2_147_483_647);

  let fd;
  try {
    fd = fs.openSync(logPath, 'w');
  } catch (error) {
    return Promise.resolve({
      status: 'fail',
      exitCode: null,
      durationMs: Date.now() - startedMs,
      log,
    });
  }

  let child;
  try {
    child = spawn('sh', ['-c', check.run], {
      cwd: configDir,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GATE_EVIDENCE: relativePosix(configDir, evidenceDir) || '.' },
    });
  } catch (error) {
    fs.writeSync(fd, `gate: failed to start check: ${error.message}\n`);
    fs.closeSync(fd);
    return Promise.resolve({
      status: 'fail',
      exitCode: null,
      durationMs: Date.now() - startedMs,
      log,
    });
  }

  return new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    let fdOpen = true;
    let exitCode = null;
    let timeoutTimer;
    let fallbackTimer;
    let drainTimer;

    const write = (chunk) => {
      if (!fdOpen) return;
      try {
        fs.writeSync(fd, chunk);
      } catch {
        // The log is best effort once the check has been killed.
      }
    };

    const closeFd = () => {
      if (!fdOpen) return;
      fdOpen = false;
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore a close race with the timeout fallback.
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      clearTimeout(fallbackTimer);
      clearTimeout(drainTimer);
      closeFd();

      let status = 'fail';
      if (timedOut) status = 'timeout';
      else if (exitCode === 0) status = 'pass';

      resolve({
        status,
        exitCode,
        durationMs: Date.now() - startedMs,
        log,
      });
    };

    const killProcessGroup = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          // Already gone.
        }
      }
    };

    timeoutTimer = setTimeout(() => {
      timedOut = true;
      killProcessGroup();
      // If a grandchild escaped the process group and kept the pipes open,
      // stop waiting for 'close' after a grace period.
      fallbackTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish();
      }, 5000);
    }, timeoutMs);

    child.stdout.on('data', write);
    child.stderr.on('data', write);

    child.on('error', (error) => {
      write(`gate: failed to start check: ${error.message}\n`);
      finish();
    });

    child.on('exit', (code) => {
      exitCode = code;
      // A background grandchild can keep the inherited pipes open after the
      // command itself exits; do not hang the gate waiting for 'close'.
      drainTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish();
      }, 2000);
    });

    child.on('close', (code) => {
      exitCode = code;
      finish();
    });
  });
}
