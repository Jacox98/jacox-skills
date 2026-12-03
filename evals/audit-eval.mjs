#!/usr/bin/env node
// On-demand product-audit eval: run an agent CLI against the seeded app and
// score how many planted defects its verdict envelope recalls.
//
// Usage: npm run eval:audit
// Env:   AGENT_CMD       agent command, prompt on stdin (default: claude -p)
//        MIN_RECALL      minimum recall, 0..1 (default: 0.8)
//        AUDIT_EVAL_SCRATCH  scratch root (default: os.tmpdir())
//        AGENT_TIMEOUT   seconds for the agent (default: 1800)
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
const SKILL_PATH = path.join(REPO_ROOT, 'product-audit', 'SKILL.md');
const FINISHED_PATH = path.join(REPO_ROOT, 'product-audit', 'FINISHED.md');
const OPERATING_PATH = path.join(REPO_ROOT, 'product-audit', 'OPERATING.md');

const DEFAULT_AGENT_CMD = 'claude -p';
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

  const minRecall = Number.parseFloat(process.env.MIN_RECALL ?? '0.8');
  if (!Number.isFinite(minRecall) || minRecall < 0 || minRecall > 1) {
    fail(`MIN_RECALL must be a number between 0 and 1, got: ${process.env.MIN_RECALL}`);
    return 1;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const scratchRoot = process.env.AUDIT_EVAL_SCRATCH || os.tmpdir();
  const runDir = path.join(scratchRoot, `audit-eval-${stamp}`);
  const evidenceDir = path.join(runDir, 'evidence');
  const productDir = path.join(runDir, 'product');
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.mkdirSync(productDir, { recursive: true });
  copyProductSnapshot(productDir);

  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const server = await startServer(port, productDir);

  try {
    const prompt = buildPrompt({ url, evidenceDir, productDir });
    fs.writeFileSync(path.join(runDir, 'prompt.txt'), `${prompt}\n`);

    const agentCmd = process.env.AGENT_CMD || DEFAULT_AGENT_CMD;
    console.log(`audit-eval: product ${url}`);
    console.log(`audit-eval: agent   ${agentCmd}`);
    console.log(`audit-eval: run dir ${runDir}`);
    console.log('audit-eval: running the agent (this can take a while)');

    const started = Date.now();
    const agent = await runAgent(agentCmd, prompt, runDir, AGENT_TIMEOUT_MS);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    fs.writeFileSync(path.join(runDir, 'agent.stdout.txt'), agent.stdout);
    fs.writeFileSync(path.join(runDir, 'agent.stderr.txt'), agent.stderr);

    console.log(`audit-eval: agent finished in ${seconds}s with exit code ${agent.exitCode}`);
    if (agent.timedOut) {
      fail(`agent exceeded ${AGENT_TIMEOUT_MS / 1000}s (output saved under ${runDir})`);
      return 1;
    }
    if (agent.exitCode !== 0) {
      fail(`agent exited ${agent.exitCode}; stderr tail:\n${tail(agent.stderr, 4000)}`);
      return 1;
    }

    const verdict = extractVerdict(agent.stdout);
    if (!verdict) {
      fail(
        `no fenced json verdict block with a findings array in stdout; tail:\n${tail(agent.stdout, 4000)}`,
      );
      return 1;
    }
    fs.writeFileSync(path.join(runDir, 'verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`);

    console.log(
      `audit-eval: verdict ${String(verdict.verdict ?? '(missing)')} with ${verdict.findings.length} finding(s)`,
    );

    const rows = scoreFindings(expected, verdict.findings);
    fs.writeFileSync(
      path.join(runDir, 'scoring.json'),
      `${JSON.stringify({ minRecall, recall: recallOf(rows), rows }, null, 2)}\n`,
    );

    printTable(rows);
    const found = rows.filter((row) => row.found).length;
    const recall = found / rows.length;
    const passed = recall >= minRecall;
    console.log('');
    console.log(
      `audit-eval: recall ${found}/${rows.length} (${(recall * 100).toFixed(1)}%) — minimum ${(minRecall * 100).toFixed(1)}%: ${passed ? 'PASS' : 'FAIL'}`,
    );
    if (!passed) {
      console.log(
        `audit-eval: missed: ${rows
          .filter((row) => !row.found)
          .map((row) => `${row.id} (${row.title})`)
          .join('; ')}`,
      );
    }
    console.log(`audit-eval: artifacts under ${runDir}`);
    return passed ? 0 : 1;
  } finally {
    await stopServer(server);
  }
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

function buildPrompt({ url, evidenceDir, productDir }) {
  const operating = fs.existsSync(OPERATING_PATH)
    ? `- Worker contract: ${OPERATING_PATH}\n`
    : '';
  return `You are running the product-audit skill in autonomous mode. No human is available: do not ask questions, do not call grilling, and do not wait for approval. Make the call yourself and record owner decisions as decisions with owner_review "veto".

Read and follow:
- Skill: ${SKILL_PATH}
- Finished bar: ${FINISHED_PATH}
${operating}
The product under audit is already running at:
  ${url}

A source snapshot served by this instance is at:
  ${productDir}

Walk the product as a newcomer through its journeys. Cover at least: first use with no data, add a server and see it listed after reload, the form error path, and the delete action. Look at desktop width and at phone width (375 px). Use a real browser for the walk and save a screenshot at each important step. Read the source snapshot to verify capabilities instead of guessing.

Write every screenshot and every piece of evidence under:
  ${evidenceDir}

Constraints:
- Do not modify the product snapshot, the running app, the skills repository, or anything outside the evidence directory.
- If the skill asks for an HTML report, write it under the evidence directory instead of the temp dir, and do not try to open it.
- Do not write JOURNEYS.md into the product or the repository; carry any proposed journey status into the verdict.
- Do not read or use files under ${path.join(REPO_ROOT, 'evals')}; they are the evaluation fixtures.
- Do not install anything globally. Use the browser tooling already available.

Apply every lens in the finished bar to every journey you walked. Give each finding a status and a severity by consequence for the user. Use the product's own words in titles and fixes; put the exact observation (selector, screenshot path, command output) in the evidence field.

Finish with one fenced json block holding exactly the shared verdict envelope, and nothing after it:

\`\`\`json
{
  "verdict": "product-audit",
  "summary": "one or two sentences",
  "findings": [
    {
      "id": "F1",
      "severity": "blocker|major|minor",
      "status": "confirmed|suspected",
      "journey": "journey name",
      "lens": "completeness|states|clarity|trust|look|access|operability|code|infra|security",
      "title": "short product-level finding",
      "evidence": "the exact observation, screenshot path or command",
      "fix": "the smallest change"
    }
  ],
  "decisions": [],
  "questions": [],
  "artifacts": ["absolute paths under the evidence directory"]
}
\`\`\``;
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

function scoreFindings(expected, findings) {
  return expected.map((item) => {
    let foundBy = null;
    for (const finding of findings) {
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
    };
  });
}

function recallOf(rows) {
  return rows.filter((row) => row.found).length / rows.length;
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
