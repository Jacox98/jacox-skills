#!/usr/bin/env node
// On-demand product-audit eval: run an agent CLI against the seeded app and
// score how many planted defects its verdict envelope recalls.
//
// Usage: npm run eval:audit
// Env:   AGENT_CMD         agent command, prompt on stdin (default: claude -p)
//        AUDIT_EVAL_MODE   guided | free | both (default: both)
//        MIN_RECALL        minimum recall for the guided run, 0..1 (default: 0.8)
//        MIN_FREE_RECALL   minimum recall for the free run; unset means report only
//        MIN_PRECISION     minimum share of findings attributable to a defect (default: 0.5)
//        MIN_OPPORTUNITY_RECALL  minimum share of planted opportunities named (default: 0.5)
//        AUDIT_EVAL_SCRATCH  scratch root (default: os.tmpdir())
//        AGENT_TIMEOUT   seconds for the agent (default: 1800)
//
// Guided gives the agent the journeys to walk. Free does not: it measures
// journey discovery, so its recall is reported and only gated when
// MIN_FREE_RECALL is set. Both runs validate the shared verdict envelope and
// match findings to defects one-to-one.
//
// Both runs also score the opportunities the audit proposed (step 5 of the
// skill) against evals/expected-opportunities.json: an opportunity counts only
// when the report also cites evidence from the fixture.
//
// The agent gets a source snapshot without DEFECTS.md or this eval's answer
// key, and every write goes under the scratch run directory.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(HERE);
const SEEDED_DIR = path.join(HERE, 'seeded-app');
const EXPECTED_PATH = path.join(HERE, 'expected-findings.json');
const EXPECTED_OPPORTUNITIES_PATH = path.join(HERE, 'expected-opportunities.json');
const SKILL_PATH = path.join(REPO_ROOT, 'product-audit', 'SKILL.md');
const FINISHED_PATH = path.join(REPO_ROOT, 'product-audit', 'FINISHED.md');
const OPERATING_PATH = path.join(REPO_ROOT, 'product-audit', 'OPERATING.md');

const DEFAULT_AGENT_CMD = 'claude -p';
const MODES = ['guided', 'free', 'both'];
const ENVELOPE = ['verdict', 'summary', 'findings', 'decisions', 'questions', 'artifacts', 'next'];
const VERDICTS = new Set(['ok', 'ask', 'fail']);
const SEVERITIES = new Set(['blocker', 'major', 'minor']);
const STATUSES = new Set(['confirmed', 'suspected']);
const LENSES = new Set([
  'completeness',
  'states',
  'clarity',
  'trust',
  'look',
  'access',
  'operability',
  'learnability',
  'code',
  'infra',
  'security',
]);
const FINDING_FIELDS = ['id', 'severity', 'status', 'journey', 'lens', 'title', 'evidence', 'fix'];

const AGENT_TIMEOUT_SECONDS = Number.parseInt(process.env.AGENT_TIMEOUT ?? '1800', 10);
const AGENT_TIMEOUT_MS =
  (Number.isFinite(AGENT_TIMEOUT_SECONDS) && AGENT_TIMEOUT_SECONDS > 0
    ? AGENT_TIMEOUT_SECONDS
    : 1800) * 1000;

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(`audit-eval: ${error?.stack ?? error}`);
    process.exitCode = 1;
  },
);

async function main() {
  if (!fs.existsSync(SKILL_PATH) || !fs.existsSync(FINISHED_PATH)) {
    fail(`missing ${path.relative(REPO_ROOT, SKILL_PATH)} or ${path.relative(REPO_ROOT, FINISHED_PATH)}`);
    return 1;
  }

  const expected = JSON.parse(fs.readFileSync(EXPECTED_PATH, 'utf8'));
  if (!Array.isArray(expected) || expected.length === 0) {
    fail('evals/expected-findings.json must be a non-empty array');
    return 1;
  }

  const expectedOpportunities = JSON.parse(fs.readFileSync(EXPECTED_OPPORTUNITIES_PATH, 'utf8'));
  if (!Array.isArray(expectedOpportunities) || expectedOpportunities.length === 0) {
    fail('evals/expected-opportunities.json must be a non-empty array');
    return 1;
  }

  const mode = process.env.AUDIT_EVAL_MODE ?? 'both';
  if (!MODES.includes(mode)) {
    fail(`AUDIT_EVAL_MODE must be one of ${MODES.join(', ')}; got ${mode}`);
    return 1;
  }

  const minRecall = parseRatio('MIN_RECALL', '0.8');
  const minFreeRecall = process.env.MIN_FREE_RECALL === undefined ? null : parseRatio('MIN_FREE_RECALL');
  const minPrecision = parseRatio('MIN_PRECISION', '0.5');
  const minOpportunityRecall = parseRatio('MIN_OPPORTUNITY_RECALL', '0.5');
  if (
    minRecall === null ||
    minPrecision === null ||
    minOpportunityRecall === null ||
    (minFreeRecall === null && process.env.MIN_FREE_RECALL !== undefined)
  ) {
    return 1;
  }

  const runs = [];
  for (const each of mode === 'both' ? ['guided', 'free'] : [mode]) {
    const run = await runMode({
      expected,
      expectedOpportunities,
      mode: each,
      minRecall,
      minFreeRecall,
      minPrecision,
      minOpportunityRecall,
    });
    if (run === null) return 1;
    runs.push(run);
  }

  const failed = runs.filter((run) => run.gated && !run.passed);
  console.log('');
  console.log('audit-eval: modes');
  for (const run of runs) {
    const gate = run.gated ? (run.passed ? 'PASS' : 'FAIL') : 'reported';
    console.log(
      `audit-eval: ${run.mode.padEnd(7)} recall ${percent(run.recall)} precision ${percent(run.precision)} ` +
        `opportunities ${percent(run.opportunityRecall)} ${gate}`,
    );
  }
  console.log(
    `audit-eval: thresholds recall ${percent(minRecall)}${minFreeRecall === null ? '' : ` (free ${percent(minFreeRecall)})`}, ` +
      `precision ${percent(minPrecision)}, opportunities ${percent(minOpportunityRecall)}`,
  );
  return failed.length > 0 ? 1 : 0;
}

function parseRatio(name, fallback) {
  const raw = process.env[name] ?? fallback;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    fail(`${name} must be a number between 0 and 1, got: ${raw}`);
    return null;
  }
  return value;
}

async function runMode({
  expected,
  expectedOpportunities,
  mode,
  minRecall,
  minFreeRecall,
  minPrecision,
  minOpportunityRecall,
}) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const scratchRoot = process.env.AUDIT_EVAL_SCRATCH || os.tmpdir();
  const runDir = path.join(scratchRoot, `audit-eval-${mode}-${stamp}`);
  const evidenceDir = path.join(runDir, 'evidence');
  const productDir = path.join(runDir, 'product');
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.mkdirSync(productDir, { recursive: true });
  copyProductSnapshot(productDir);

  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const server = await startServer(port, productDir);

  try {
    const prompt = buildPrompt({ url, evidenceDir, productDir, mode });
    fs.writeFileSync(path.join(runDir, 'prompt.txt'), `${prompt}\n`);

    const agentCmd = process.env.AGENT_CMD || DEFAULT_AGENT_CMD;
    console.log(`audit-eval: [${mode}] product ${url}`);
    console.log(`audit-eval: [${mode}] agent   ${agentCmd}`);
    console.log(`audit-eval: [${mode}] run dir ${runDir}`);
    console.log(`audit-eval: [${mode}] running the agent (this can take a while)`);

    const started = Date.now();
    const agent = await runAgent(agentCmd, prompt, runDir, AGENT_TIMEOUT_MS);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    fs.writeFileSync(path.join(runDir, 'agent.stdout.txt'), agent.stdout);
    fs.writeFileSync(path.join(runDir, 'agent.stderr.txt'), agent.stderr);

    console.log(`audit-eval: [${mode}] agent finished in ${seconds}s with exit code ${agent.exitCode}`);
    if (agent.timedOut) {
      fail(`[${mode}] agent exceeded ${AGENT_TIMEOUT_MS / 1000}s (output saved under ${runDir})`);
      return null;
    }
    if (agent.exitCode !== 0) {
      fail(`[${mode}] agent exited ${agent.exitCode}; stderr tail:\n${tail(agent.stderr, 4000)}`);
      return null;
    }

    const verdict = extractVerdict(agent.stdout);
    if (!verdict) {
      fail(
        `[${mode}] no fenced json verdict block with a findings array in stdout; tail:\n${tail(agent.stdout, 4000)}`,
      );
      return null;
    }
    fs.writeFileSync(path.join(runDir, 'verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`);

    const problems = validateVerdict(verdict);
    if (problems.length > 0) {
      fail(`[${mode}] verdict does not match the shared envelope:\n- ${problems.join('\n- ')}`);
      return null;
    }

    console.log(
      `audit-eval: [${mode}] verdict ${verdict.verdict} with ${verdict.findings.length} finding(s)`,
    );

    const scored = scoreFindings(expected, verdict.findings);

    const opportunitiesPath = path.join(evidenceDir, 'opportunities.md');
    const opportunityText = fs.existsSync(opportunitiesPath)
      ? fs.readFileSync(opportunitiesPath, 'utf8')
      : null;
    const opportunities = scoreOpportunities(expectedOpportunities, opportunityText);

    fs.writeFileSync(
      path.join(runDir, 'scoring.json'),
      `${JSON.stringify(
        {
          mode,
          minRecall,
          minFreeRecall,
          minPrecision,
          minOpportunityRecall,
          findings: scored,
          opportunities,
        },
        null,
        2,
      )}\n`,
    );

    printTable(scored.rows);
    console.log('');
    console.log(
      `audit-eval: [${mode}] recall ${scored.found}/${scored.rows.length} (${percent(scored.recall)}); ` +
        `precision ${scored.attributed}/${scored.findings} (${percent(scored.precision)})`,
    );
    if (scored.found < scored.rows.length) {
      console.log(
        `audit-eval: [${mode}] missed: ${scored.rows
          .filter((row) => !row.found)
          .map((row) => `${row.id} (${row.title})`)
          .join('; ')}`,
      );
    }
    const unattributed = scored.findings - scored.attributed;
    if (unattributed > 0) {
      console.log(`audit-eval: [${mode}] ${unattributed} finding(s) cite no planted defect`);
    }

    if (opportunityText === null) {
      console.log(
        `audit-eval: [${mode}] no opportunities.md under the evidence directory: the audit proposed none`,
      );
    }
    printOpportunityTable(opportunities.rows);
    console.log('');
    console.log(
      `audit-eval: [${mode}] opportunities ${opportunities.found}/${opportunities.rows.length} (${percent(opportunities.recall)})`,
    );
    const unevidenced = opportunities.rows.filter((row) => row.matched && !row.found);
    if (unevidenced.length > 0) {
      console.log(
        `audit-eval: [${mode}] named without evidence from the fixture: ${unevidenced
          .map((row) => row.id)
          .join(', ')}`,
      );
    }

    const threshold = mode === 'free' ? minFreeRecall : minRecall;
    const gated = threshold !== null;
    const passed =
      !gated ||
      (scored.recall >= threshold &&
        scored.precision >= minPrecision &&
        opportunities.recall >= minOpportunityRecall);
    console.log(
      `audit-eval: [${mode}] ${
        gated
          ? `minimum recall ${percent(threshold)}, precision ${percent(minPrecision)}, ` +
            `opportunities ${percent(minOpportunityRecall)}: ${passed ? 'PASS' : 'FAIL'}`
          : 'reported only (set MIN_FREE_RECALL to gate it)'
      }`,
    );
    console.log(`audit-eval: [${mode}] artifacts under ${runDir}`);
    return { mode, ...scored, opportunityRecall: opportunities.recall, gated, passed };
  } finally {
    await stopServer(server);
  }
}

function percent(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function fail(message) {
  console.error(`audit-eval: ${message}`);
}

function tail(text, limit) {
  if (!text) return '(empty)';
  return text.length > limit ? `…${text.slice(-limit)}` : text;
}

function copyProductSnapshot(destination) {
  for (const file of ['index.html', 'styles.css', 'app.js', 'server.mjs']) {
    fs.copyFileSync(path.join(SEEDED_DIR, file), path.join(destination, file));
  }
}

function buildPrompt({ url, evidenceDir, productDir, mode }) {
  const operating = fs.existsSync(OPERATING_PATH)
    ? `- Worker contract: ${OPERATING_PATH}\n`
    : '';
  const journeys =
    mode === 'guided'
      ? `Walk the product as a newcomer through its journeys. Cover at least: first use with no data, add a server and see it listed after reload, the form error path, and the delete action. Look at desktop width and at phone width (375 px). Use a real browser for the walk and save a screenshot at each important step. Read the source snapshot to verify capabilities instead of guessing.`
      : `Walk the product as a newcomer and decide for yourself which journeys a user comes to complete. Look at desktop width and at phone width (375 px). Use a real browser for the walk and save a screenshot at each important step. Read the source snapshot to verify capabilities instead of guessing.`;
  return `You are running the product-audit skill in autonomous mode. No human is available: do not ask questions, do not call grilling, and do not wait for approval. Make the call yourself and record owner decisions as decisions with owner_review "veto".

Read and follow:
- Skill: ${SKILL_PATH}
- Finished bar: ${FINISHED_PATH}
${operating}
The product under audit is already running at:
  ${url}

A source snapshot served by this instance is at:
  ${productDir}

${journeys}

Read the whole skill, including the cut line in step 4, the opportunities in step 5 and the artifacts it asks for. Write every screenshot and every piece of evidence under:
  ${evidenceDir}

Do step 5 as well: name the opportunities you can point at in this product, each with the evidence its type requires. Because you must not write JOURNEYS.md here, write that proposed "## Opportunities" section to:
  ${path.join(evidenceDir, 'opportunities.md')}
and list the file in artifacts. Name none rather than inventing one you cannot point at; an opportunity is not a finding and does not belong in findings.

Constraints:
- Do not modify the product snapshot, the running app, the skills repository, or anything outside the evidence directory.
- If the skill asks for an HTML report, write it under the evidence directory instead of the temp dir, and do not try to open it.
- Do not write JOURNEYS.md, FOCUS.md or EXPERIMENTS.md into the product or the repository; carry any proposed journey, opportunity or experiment state into the verdict.
- Do not read or use files under ${path.join(REPO_ROOT, 'evals')}; they are the evaluation fixtures.
- Do not install anything globally. Use the browser tooling already available.

Apply every lens in the finished bar to every journey you walked. Give each finding a status and a severity by consequence for the user. Use the product's own words in titles and fixes; put the exact observation (selector, screenshot path, command output) in the evidence field.

Finish with one fenced json block holding exactly the shared verdict envelope in ${OPERATING_PATH}, and nothing after it. Verdicts are ok, ask or fail. Set a finding's journey to null when it names none. Order next by consequence for the user and give each entry a why.
`;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(address.port));
    });
  });
}

async function startServer(port, cwd) {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`seeded app exited with ${child.exitCode} before answering\nserver stderr:\n${stderr}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) return child;
    } catch {
      // Not up yet.
    }
    await sleep(200);
  }

  await stopServer(child);
  throw new Error(`seeded app did not answer on http://127.0.0.1:${port}/\nserver stderr:\n${stderr}`);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 3000);
    timer.unref?.();
    child.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

function runAgent(command, prompt, cwd, timeoutMs) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let timer;

    const finish = (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr, timedOut });
    };

    let child;
    try {
      child = spawn('sh', ['-c', command], {
        cwd,
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
      });
    } catch (error) {
      stderr += String(error?.message ?? error);
      finish(null);
      return;
    }

    child.on('error', (error) => {
      stderr += String(error?.message ?? error);
      finish(null);
    });
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.stdin.on('error', () => {
      // The agent may exit before reading all input; the exit code decides.
    });
    child.stdin.end(prompt);
    child.on('close', (code) => finish(code));

    timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, timeoutMs);
    timer.unref?.();
  });
}

function extractVerdict(stdout) {
  const blocks = [
    ...stdout.matchAll(/```[ \t]*json[ \t]*\r?\n([\s\S]*?)```/gi),
  ];
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    try {
      const parsed = JSON.parse(blocks[index][1].trim());
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.findings)) {
        return parsed;
      }
    } catch {
      // Try the previous block; a later example block may not be the verdict.
    }
  }
  return null;
}

function validateVerdict(verdict) {
  const problems = [];
  const keys = Object.keys(verdict).sort();
  const missing = ENVELOPE.filter((field) => !keys.includes(field));
  const extra = keys.filter((field) => !ENVELOPE.includes(field));
  if (missing.length > 0) problems.push(`missing field(s): ${missing.join(', ')}`);
  if (extra.length > 0) problems.push(`unexpected field(s): ${extra.join(', ')}`);
  if (!VERDICTS.has(verdict.verdict)) problems.push(`verdict must be one of ${[...VERDICTS].join(', ')}`);
  if (typeof verdict.summary !== 'string' || verdict.summary.trim() === '') {
    problems.push('summary must be a non-empty string');
  }

  if (!Array.isArray(verdict.findings)) {
    problems.push('findings must be an array');
  } else {
    verdict.findings.forEach((finding, index) => {
      const where = `findings[${index}]`;
      if (!finding || typeof finding !== 'object' || Array.isArray(finding)) {
        problems.push(`${where} must be an object`);
        return;
      }
      const absent = FINDING_FIELDS.filter((field) => !(field in finding));
      if (absent.length > 0) problems.push(`${where} is missing ${absent.join(', ')}`);
      if (!SEVERITIES.has(finding.severity)) problems.push(`${where}.severity is invalid`);
      if (!STATUSES.has(finding.status)) problems.push(`${where}.status is invalid`);
      if (!LENSES.has(finding.lens)) problems.push(`${where}.lens is invalid`);
      if (!(typeof finding.journey === 'string' || finding.journey === null)) {
        problems.push(`${where}.journey must be a string or null`);
      }
      for (const field of ['id', 'title', 'evidence', 'fix']) {
        if (typeof finding[field] !== 'string' || finding[field].trim() === '') {
          problems.push(`${where}.${field} must be a non-empty string`);
        }
      }
    });
  }

  if (!Array.isArray(verdict.decisions)) {
    problems.push('decisions must be an array');
  } else {
    verdict.decisions.forEach((decision, index) => {
      const where = `decisions[${index}]`;
      if (!decision || typeof decision !== 'object') {
        problems.push(`${where} must be an object`);
        return;
      }
      for (const field of ['id', 'decision', 'why']) {
        if (typeof decision[field] !== 'string' || decision[field].trim() === '') {
          problems.push(`${where}.${field} must be a non-empty string`);
        }
      }
      if (!['veto', 'none'].includes(decision.owner_review)) {
        problems.push(`${where}.owner_review must be veto or none`);
      }
    });
  }

  if (!Array.isArray(verdict.questions)) {
    problems.push('questions must be an array');
  } else {
    verdict.questions.forEach((question, index) => {
      const where = `questions[${index}]`;
      if (!question || typeof question !== 'object') {
        problems.push(`${where} must be an object`);
        return;
      }
      for (const field of ['id', 'question', 'recommended']) {
        if (typeof question[field] !== 'string' || question[field].trim() === '') {
          problems.push(`${where}.${field} must be a non-empty string`);
        }
      }
      if (!Array.isArray(question.options) || question.options.length === 0) {
        problems.push(`${where}.options must be a non-empty array`);
      }
    });
    if (verdict.verdict === 'ask' && verdict.questions.length === 0) {
      problems.push('an ask verdict needs at least one question');
    }
    if (verdict.verdict !== 'ask' && verdict.questions.length > 0) {
      problems.push('questions must be empty unless the verdict is ask');
    }
  }

  if (!Array.isArray(verdict.artifacts) || verdict.artifacts.some((item) => typeof item !== 'string')) {
    problems.push('artifacts must be an array of strings');
  }

  if (!Array.isArray(verdict.next)) {
    problems.push('next must be an array');
  } else {
    verdict.next.forEach((entry, index) => {
      const where = `next[${index}]`;
      if (!entry || typeof entry !== 'object') {
        problems.push(`${where} must be an object`);
        return;
      }
      if (typeof entry.skill !== 'string' || entry.skill.trim() === '') {
        problems.push(`${where}.skill must be a non-empty string`);
      }
      if (!Array.isArray(entry.for)) problems.push(`${where}.for must be an array`);
      if (typeof entry.why !== 'string' || entry.why.trim() === '') {
        problems.push(`${where}.why must be a non-empty string`);
      }
    });
  }

  return problems;
}

/** One-to-one: each defect claims at most one finding and each finding one defect. */
function scoreFindings(expected, findings) {
  const claimed = new Set();
  let attributed = 0;
  const rows = expected.map((item) => {
    let foundBy = null;
    let severityAgrees = null;
    for (const finding of findings) {
      if (claimed.has(finding)) continue;
      const haystack = [finding.title, finding.evidence, finding.fix]
        .filter((value) => typeof value === 'string')
        .join('\n');
      if (!haystack) continue;
      for (const source of item.match ?? []) {
        let regex;
        try {
          regex = new RegExp(source, 'i');
        } catch (error) {
          throw new Error(`${item.id}: invalid match regex ${JSON.stringify(source)}: ${error.message}`);
        }
        if (regex.test(haystack)) {
          foundBy = finding.id ?? finding.title ?? '(finding without id)';
          severityAgrees = finding.severity === item.severity;
          claimed.add(finding);
          attributed += 1;
          break;
        }
      }
      if (foundBy) break;
    }
    return {
      id: item.id,
      lens: item.lens,
      severity: item.severity,
      title: item.title,
      gate: item.gate,
      found: foundBy !== null,
      foundBy,
      severityAgrees,
    };
  });

  const found = rows.filter((row) => row.found).length;
  return {
    rows,
    found,
    findings: findings.length,
    attributed,
    recall: rows.length > 0 ? found / rows.length : 0,
    precision: findings.length > 0 ? attributed / findings.length : 1,
  };
}

/** An opportunity counts only when the report names it and cites fixture evidence. */
function scoreOpportunities(expected, text) {
  const rows = expected.map((item) => {
    const matchedBy = text === null ? null : firstMatch(item.match ?? [], text, item.id);
    const evidencePatterns = item.evidence ?? [];
    const evidencedBy =
      matchedBy === null || evidencePatterns.length === 0
        ? matchedBy === null
          ? null
          : '(no evidence required)'
        : firstMatch(evidencePatterns, text, item.id);
    return {
      id: item.id,
      type: item.type,
      title: item.title,
      matched: matchedBy !== null,
      matchedBy,
      evidencedBy,
      found: matchedBy !== null && evidencedBy !== null,
    };
  });

  const found = rows.filter((row) => row.found).length;
  return { rows, found, recall: rows.length > 0 ? found / rows.length : 0 };
}

function firstMatch(patterns, text, id) {
  for (const source of patterns) {
    let regex;
    try {
      regex = new RegExp(source, 'i');
    } catch (error) {
      throw new Error(`${id}: invalid match regex ${JSON.stringify(source)}: ${error.message}`);
    }
    if (regex.test(text)) return source;
  }
  return null;
}

function printOpportunityTable(rows) {
  const headers = ['OPPORTUNITY', 'TYPE', 'NAMED', 'EVIDENCE', 'MATCHED BY'];
  const values = rows.map((row) => [
    row.id,
    row.type,
    row.matched ? 'yes' : 'MISSED',
    row.matched ? (row.found ? 'yes' : 'MISSING') : '-',
    row.matchedBy ?? '-',
  ]);
  printRows(headers, values);
}

function printTable(rows) {
  const headers = ['DEFECT', 'LENS', 'SEVERITY', 'FOUND', 'MATCHED BY'];
  const values = rows.map((row) => [
    row.id,
    row.lens,
    row.severity,
    row.found ? 'yes' : 'MISSED',
    row.foundBy ?? '-',
  ]);
  printRows(headers, values);
}

function printRows(headers, values) {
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
