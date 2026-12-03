// Structural checks for every skill in this repository: frontmatter, agent
// metadata, the shared verdict envelope, relative links and the README.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set(["node_modules", ".git", ".gate", ".evidence", "test-results", "playwright-report"]);

const skills = readdirSync(ROOT)
  .filter((name) => existsSync(join(ROOT, name, "SKILL.md")))
  .sort();

function read(path) {
  return readFileSync(join(ROOT, path), "utf8");
}

function markdownFiles(dir = ROOT) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...markdownFiles(path));
    else if (entry.name.endsWith(".md")) out.push(relative(ROOT, path));
  }
  return out;
}

/** Text with fenced code blocks blanked out, so links inside examples are ignored. */
function withoutFences(text) {
  return text.replace(/^```[\s\S]*?^```/gm, "");
}

function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split("\n")) {
    const kv = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`unparseable frontmatter line: ${line}`);
    fields[kv[1]] = kv[2].replace(/^"(.*)"$/, "$1");
  }
  return fields;
}

function lastJsonBlock(text) {
  const blocks = [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)];
  if (blocks.length === 0) return null;
  return JSON.parse(blocks.at(-1)[1]);
}

function slug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9 _-]/g, "")
    .replace(/ /g, "-");
}

const ENVELOPE = ["verdict", "summary", "findings", "decisions", "questions", "artifacts", "next"];

test("the repository holds the five skills", () => {
  assert.deepEqual(skills, [
    "experience-design",
    "journey-proof",
    "product-audit",
    "product-focus",
    "quality-gates",
  ]);
});

test("every skill reads the focus file", () => {
  for (const skill of skills) {
    assert.match(read(`${skill}/SKILL.md`), /`FOCUS\.md`/, `${skill} names FOCUS.md`);
  }
});

for (const skill of skills) {
  test(`${skill}: frontmatter is valid and model-invocable`, () => {
    const fm = frontmatter(read(`${skill}/SKILL.md`));
    assert.ok(fm, "SKILL.md starts with a --- frontmatter block");
    assert.deepEqual(Object.keys(fm).sort(), ["description", "name"]);
    assert.equal(fm.name, skill);
    assert.ok(fm.description.length >= 40 && fm.description.length <= 1024, "description length");
    assert.match(fm.description, /\bUse when\b/, "description carries its triggers");
  });

  test(`${skill}: agents/openai.yaml allows implicit invocation`, () => {
    const yaml = read(`${skill}/agents/openai.yaml`);
    assert.match(yaml, /display_name: "[^"]+"/);
    assert.match(yaml, /short_description: "[^"]+"/);
    assert.match(yaml, /allow_implicit_invocation: true/);
  });

  test(`${skill}: reads OPERATING.md and ends with the shared verdict envelope`, () => {
    const text = read(`${skill}/SKILL.md`);
    assert.match(text, /\]\((\.\.\/product-audit\/)?OPERATING\.md\)/, "links OPERATING.md");
    const verdict = text.slice(text.indexOf("## Verdict"));
    assert.ok(text.includes("## Verdict"), "has a Verdict section");
    const block = lastJsonBlock(verdict);
    assert.ok(block, "Verdict section has a json block");
    assert.deepEqual(Object.keys(block), ENVELOPE);
    for (const value of block.verdict.split("|")) {
      assert.match(verdict, new RegExp(`- \`${value}\``), `verdict value ${value} is defined`);
    }
  });
}

test("OPERATING.md defines the same envelope the skills use", () => {
  const block = lastJsonBlock(read("product-audit/OPERATING.md"));
  assert.deepEqual(Object.keys(block), ENVELOPE);
  assert.deepEqual(Object.keys(block.findings[0]), ["id", "severity", "status", "journey", "lens", "title", "evidence", "fix"]);
});

test("every relative link and anchor resolves", () => {
  const broken = [];
  for (const file of markdownFiles()) {
    const text = withoutFences(read(file));
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(target)) continue;
      const [path, anchor] = target.split("#");
      const resolved = path ? join(ROOT, dirname(file), path) : join(ROOT, file);
      if (!existsSync(resolved)) {
        broken.push(`${file}: ${target} (missing file)`);
        continue;
      }
      if (anchor && statSync(resolved).isFile()) {
        const headings = [...readFileSync(resolved, "utf8").matchAll(/^#+ (.*)$/gm)].map((m) => slug(m[1]));
        if (!headings.includes(anchor)) broken.push(`${file}: ${target} (missing anchor)`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test("README lists exactly the skills present", () => {
  const readme = read("README.md");
  const table = [...readme.matchAll(/\[`([a-z-]+)`\]\(\1\/SKILL\.md\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(table, skills);
});

test("README's install command adopts every skill", () => {
  const install = /## Install\n([\s\S]*?)\n## /.exec(read("README.md"));
  assert.ok(install, "README has an Install section");
  const takeover = /magpie library skill take-over ([a-z0-9- ]+)/.exec(install[1]);
  assert.ok(takeover, "the Install section carries the take-over command");
  assert.deepEqual(takeover[1].trim().split(/\s+/).sort(), skills);
});

test("README layout tree matches the files on disk", () => {
  const readme = read("README.md");
  const tree = /## Layout\n\n```text\n([\s\S]*?)```/.exec(readme);
  assert.ok(tree, "README has a Layout tree");
  const stack = [];
  const listed = [];
  for (const raw of tree[1].split("\n")) {
    if (raw.trim() === "") continue;
    const depth = raw.search(/\S/) / 2;
    const name = raw.trim().split(/\s+#/)[0].trim();
    stack.length = depth;
    stack.push(name.replace(/\/$/, ""));
    listed.push({ path: stack.join("/"), dir: name.endsWith("/") });
  }
  for (const { path, dir } of listed) {
    assert.ok(existsSync(join(ROOT, path)), `${path} exists`);
    assert.equal(statSync(join(ROOT, path)).isDirectory(), dir, `${path} kind`);
  }
  for (const skill of skills) {
    for (const file of readdirSync(join(ROOT, skill), { recursive: true })) {
      if (statSync(join(ROOT, skill, file)).isDirectory()) continue;
      assert.ok(listed.some((entry) => entry.path === `${skill}/${file}`), `${skill}/${file} appears in the Layout tree`);
    }
  }
});

test("the seeded app runs a byte-for-byte copy of the Playwright kit", () => {
  const template = read("quality-gates/templates/e2e/journey.ts");
  const seeded = read("evals/seeded-app/e2e/journey.ts");
  assert.equal(seeded, template, "evals/seeded-app/e2e/journey.ts must be copied, not edited");
});

test("the example gate config is valid and names every check", () => {
  const config = resolve(ROOT, "quality-gates/templates/gates.example.json");
  const result = spawnSync(process.execPath, [resolve(ROOT, "quality-gates/templates/gate.mjs"), "--list", "--config", config], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const listed = [...result.stdout.matchAll(/^([a-z0-9-]+)\t/gm)].map((match) => match[1]);
  const configured = JSON.parse(read("quality-gates/templates/gates.example.json")).checks.map((check) => check.id);
  assert.deepEqual(listed, configured);
});

test("the factory doc names each skill's own verdicts", () => {
  const factory = read("docs/factory-integration.md");
  for (const skill of skills) {
    const block = lastJsonBlock(read(`${skill}/SKILL.md`));
    assert.ok(block, `${skill} has a verdict block`);
    assert.ok(factory.includes(`\`${block.verdict}\``), `${skill}'s ${block.verdict} appears in docs/factory-integration.md`);
  }
  assert.doesNotMatch(factory, /`revise`/, "the fallback names only verdicts a skill emits");
});

test("journey statuses agree across README, OPERATING and product-audit", () => {
  const operating = read("product-audit/OPERATING.md");
  const line = /Journey statuses, in `JOURNEYS\.md` only: (.*)/.exec(operating);
  assert.ok(line, "OPERATING lists the journey statuses");
  const statuses = [...line[1].matchAll(/`([A-Za-z]+)/g)].map((match) => match[1]).sort();
  assert.ok(statuses.length >= 6);
  for (const file of ["README.md", "product-audit/SKILL.md"]) {
    const text = read(file);
    for (const status of statuses) assert.ok(text.includes(status), `${file} names ${status}`);
  }
});

test("OPERATING's envelope documents decisions and next entries", () => {
  const block = lastJsonBlock(read("product-audit/OPERATING.md"));
  assert.deepEqual(Object.keys(block.decisions[0]).sort(), ["decision", "id", "owner_review", "why"]);
  assert.deepEqual(Object.keys(block.next[0]).sort(), ["for", "skill", "why"]);
  assert.match(block.findings[0].journey, /null/, "a finding may name no journey");
});

test("the eval fixtures are shaped the way both evals read them", () => {
  const expected = JSON.parse(read("evals/expected-findings.json"));
  const lenses = new Set(["completeness", "states", "clarity", "trust", "look", "access", "operability", "code", "infra", "security"]);
  const ids = new Set();
  for (const item of expected) {
    assert.ok(!ids.has(item.id), `duplicate ${item.id}`);
    ids.add(item.id);
    assert.ok(lenses.has(item.lens), `${item.id} lens`);
    assert.match(item.severity, /^(blocker|major|minor)$/);
    assert.ok(Array.isArray(item.match) && item.match.length > 0, `${item.id} has match patterns`);
    for (const source of item.match) assert.doesNotThrow(() => new RegExp(source), `${item.id} regex ${source}`);
    assert.ok(item.gate === null || typeof item.gate === "string", `${item.id} gate`);
    assert.ok(expected.every((other) => other.id !== item.id || other === item));
  }
});

test("the opportunity fixtures use the types the catalog defines", () => {
  const expected = JSON.parse(read("evals/expected-opportunities.json"));
  const types = new Set(
    [...read("product-audit/OPPORTUNITIES.md").matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1]),
  );
  assert.ok(types.size >= 5, "OPPORTUNITIES.md lists its types in a table");
  const ids = new Set();
  for (const item of expected) {
    assert.ok(!ids.has(item.id), `duplicate ${item.id}`);
    ids.add(item.id);
    assert.ok(types.has(item.type), `${item.id} type ${item.type} is in OPPORTUNITIES.md`);
    assert.ok(Array.isArray(item.match) && item.match.length > 0, `${item.id} has match patterns`);
    for (const source of [...item.match, ...(item.evidence ?? [])]) {
      assert.doesNotThrow(() => new RegExp(source), `${item.id} regex ${source}`);
    }
    assert.ok(typeof item.title === "string" && item.title.length > 10, `${item.id} title`);
  }
});

test("the lens list in OPERATING is the one the audit eval validates", () => {
  const lenses = lastJsonBlock(read("product-audit/OPERATING.md")).findings[0].lens.split("|");
  const declared = /const LENSES = new Set\(\[([\s\S]*?)\]\);/.exec(read("evals/audit-eval.mjs"));
  assert.ok(declared, "audit-eval declares a LENSES set");
  const fromEval = [...declared[1].matchAll(/'([a-z]+)'/g)].map((match) => match[1]);
  assert.deepEqual(fromEval.sort(), [...lenses].sort());
});

test("every section of the finished bar is named in the README", () => {
  const sections = [...read("product-audit/FINISHED.md").matchAll(/^## \d+\. ([A-Za-z ]+):/gm)].map((match) =>
    match[1].toLowerCase(),
  );
  assert.ok(sections.length >= 9, "the bar has its numbered sections");
  const readme = read("README.md").toLowerCase();
  for (const section of sections) assert.ok(readme.includes(section), `README names ${section}`);
});

test("every durable file in OPERATING is named by a skill", () => {
  const operating = read("product-audit/OPERATING.md");
  const table = operating.slice(operating.indexOf("## Durable files"));
  const names = [...table.matchAll(/^\| `([^`]+)`/gm)].map((match) => match[1]);
  assert.ok(names.includes("EXPERIMENTS.md"), "the durable-files table lists EXPERIMENTS.md");
  for (const name of names) {
    assert.ok(
      skills.some((skill) => read(`${skill}/SKILL.md`).includes(name)),
      `${name} is named by at least one skill`,
    );
  }
});

test("the opportunity record is the same in the catalog and the audit", () => {
  const line = (text) => /^### O1 .*$/m.exec(text)?.[0];
  assert.equal(
    line(read("product-audit/OPPORTUNITIES.md")),
    line(read("product-audit/SKILL.md")),
    "the template in JOURNEYS.md matches the catalog",
  );
});
