// Playwright kit for journey proofs.
//
// Copy this file into a target project's e2e folder next to the journey specs
// and `playwright.config.ts`. A spec imports `test`, `expect` and the helpers
// from here instead of from `@playwright/test`, so every test gets the console,
// page-error and failed-request guard for free.
//
// Depends only on `@playwright/test` and `@axe-core/playwright` (dev deps of
// the target project).

import { test as base, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

type AllowOptions = {
  /** Console error texts to accept as known noise. */
  console?: RegExp[];
  /** Request URLs (or "METHOD URL") to accept as known noise. */
  requests?: RegExp[];
};

type AllowState = {
  console: RegExp[];
  requests: RegExp[];
};

const allowances = new WeakMap<Page, AllowState>();

function stateFor(page: Page): AllowState {
  const state = allowances.get(page);
  if (!state) {
    throw new Error(
      'allow() needs a page created by this kit: import { test } from the journey kit, not from @playwright/test',
    );
  }
  return state;
}

/**
 * Accept known, justified noise for the rest of the test. Call it inside the
 * test body; filtering happens when the test ends, so it also covers errors
 * that already fired during navigation.
 */
export function allow(page: Page, options: AllowOptions = {}): void {
  const state = stateFor(page);
  if (options.console) state.console.push(...options.console);
  if (options.requests) state.requests.push(...options.requests);
}

/** Shortcut for `allow(page, { console: [pattern] })`. */
export function allowConsole(page: Page, pattern: RegExp): void {
  allow(page, { console: [pattern] });
}

/** Shortcut for `allow(page, { requests: [pattern] })`. */
export function allowRequest(page: Page, pattern: RegExp): void {
  allow(page, { requests: [pattern] });
}

function matches(patterns: RegExp[], value: string): boolean {
  for (const pattern of patterns) {
    // A caller may reuse a /g regex; keep the test independent of lastIndex.
    pattern.lastIndex = 0;
    if (pattern.test(value)) return true;
  }
  return false;
}

type ConsoleEntry = { text: string; where: string };
type PageErrorEntry = { message: string };
type RequestEntry = {
  method: string;
  url: string;
  origin: string;
  detail: string;
};

type KitFixtures = {
  /** Auto fixture: no test opts in. */
  journeyGuard: void;
};

export const test = base.extend<KitFixtures>({
  journeyGuard: [
    async ({ page }, use, testInfo) => {
      const allowance: AllowState = { console: [], requests: [] };
      allowances.set(page, allowance);

      const consoleEntries: ConsoleEntry[] = [];
      const pageErrors: PageErrorEntry[] = [];
      const requests: RequestEntry[] = [];
      const origins = new Set<string>();

      const rememberOrigin = (url: string) => {
        try {
          const parsed = new URL(url);
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            origins.add(parsed.origin);
          }
        } catch {
          // Ignore about:, data:, blob: and malformed URLs.
        }
      };

      rememberOrigin(testInfo.project.use.baseURL ?? '');
      rememberOrigin(page.url());

      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) rememberOrigin(frame.url());
      });

      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        const location = message.location();
        const where = location.url
          ? ` (${location.url}:${location.lineNumber}:${location.columnNumber})`
          : '';
        consoleEntries.push({ text: message.text(), where });
      });

      page.on('pageerror', (error) => {
        pageErrors.push({ message: error.message });
      });

      page.on('response', (response) => {
        const status = response.status();
        const url = response.url();
        // The main document's origin is the page's own origin even when no
        // baseURL was configured and the first navigation failed.
        if (response.frame() === page.mainFrame()) rememberOrigin(url);
        if (status < 400) return;
        let origin = '';
        try {
          origin = new URL(url).origin;
        } catch {
          return;
        }
        requests.push({
          method: response.request().method(),
          url,
          origin,
          detail: `HTTP ${status}`,
        });
      });

      page.on('requestfailed', (request) => {
        const url = request.url();
        if (request.frame() === page.mainFrame()) rememberOrigin(url);
        let origin = '';
        try {
          origin = new URL(url).origin;
        } catch {
          return;
        }
        requests.push({
          method: request.method(),
          url,
          origin,
          detail: request.failure()?.errorText ?? 'request failed',
        });
      });

      await use();

      if (testInfo.status === 'skipped') return;

      rememberOrigin(page.url());

      const consoleProblems = consoleEntries.filter(
        (entry) => !matches(allowance.console, entry.text),
      );
      const requestProblems = requests.filter(
        (entry) =>
          origins.has(entry.origin) &&
          !matches(allowance.requests, entry.url) &&
          !matches(allowance.requests, `${entry.method} ${entry.url}`),
      );

      if (
        consoleProblems.length === 0 &&
        pageErrors.length === 0 &&
        requestProblems.length === 0
      ) {
        return;
      }

      const lines: string[] = [];
      if (consoleProblems.length > 0) {
        lines.push(`console errors (${consoleProblems.length}):`);
        for (const entry of consoleProblems) lines.push(`  - ${entry.text}${entry.where}`);
      }
      if (pageErrors.length > 0) {
        lines.push(`uncaught page errors (${pageErrors.length}):`);
        for (const entry of pageErrors) lines.push(`  - ${entry.message}`);
      }
      if (requestProblems.length > 0) {
        lines.push(`failed same-origin requests (${requestProblems.length}):`);
        for (const entry of requestProblems) {
          lines.push(`  - ${entry.detail} ${entry.method} ${entry.url}`);
        }
      }

      throw new Error(
        `The page reported problems during this test:\n${lines.join('\n')}\n` +
          'Known noise? Call allow(page, { console: [/…/], requests: [/…/] }) in the test.',
      );
    },
    { auto: true },
  ],
});

export { expect };

export type AccessibilityOptions = {
  /** Only scan inside these selectors. */
  include?: string | string[];
  /** Scan everything except these selectors. */
  exclude?: string | string[];
};

function selectorList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * Run axe on the current page (WCAG 2.0/2.1 A and AA) and fail on serious or
 * critical violations, naming each rule and the first target.
 */
export async function expectAccessible(
  page: Page,
  options: AccessibilityOptions = {},
): Promise<void> {
  const builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
  ]);
  for (const selector of selectorList(options.include)) builder.include(selector);
  for (const selector of selectorList(options.exclude)) builder.exclude(selector);

  const results = await builder.analyze();
  const violations = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  if (violations.length === 0) return;

  const lines = violations.map((violation) => {
    const firstTarget = violation.nodes[0]?.target?.join(' ') ?? '(no target reported)';
    const nodeWord = violation.nodes.length === 1 ? 'node' : 'nodes';
    return `- [${violation.impact}] ${violation.id}: ${violation.help} — ${violation.nodes.length} ${nodeWord}, first target: ${firstTarget}`;
  });

  expect(
    violations.map((violation) => `${violation.impact}:${violation.id}`),
    `expectAccessible found ${violations.length} serious/critical violation(s):\n${lines.join('\n')}`,
  ).toEqual([]);
}

/**
 * Fail when the document is wider than the project's viewport, naming up to
 * five elements whose right edge sits past it.
 *
 * The width comes from the configured viewport, not `window.innerWidth`: with
 * `isMobile`, Chromium widens the layout viewport to fit overflowing content,
 * so `innerWidth` grows with the overflow and the comparison would pass.
 */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const configured = page.viewportSize()?.width;
  const overflow = await page.evaluate((configuredWidth) => {
    const viewport = configuredWidth ?? window.innerWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    if (scrollWidth <= viewport) return null;

    const offenders: string[] = [];
    for (const element of Array.from(document.querySelectorAll('body *'))) {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (rect.right <= viewport) continue;

      const tag = element.tagName.toLowerCase();
      const id = element.id ? `#${element.id}` : '';
      const classes = Array.from(element.classList).slice(0, 2);
      const cls = classes.length > 0 ? `.${classes.join('.')}` : '';
      const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      offenders.push(
        `${tag}${id}${cls} (right edge ${Math.round(rect.right)}px${text ? `, "${text}"` : ''})`,
      );
      if (offenders.length === 5) break;
    }

    return { viewport, scrollWidth, offenders };
  }, configured);

  if (!overflow) return;

  const list =
    overflow.offenders.length > 0
      ? overflow.offenders.map((offender) => `- ${offender}`).join('\n')
      : '- no single element identified; check transforms and fixed positioning';

  expect(
    overflow,
    `Horizontal overflow: document scrollWidth ${overflow.scrollWidth}px exceeds viewport ${overflow.viewport}px.\n` +
      `Elements past the right edge (up to 5):\n${list}`,
  ).toBeNull();
}

/**
 * Save/compare a full-page screenshot for the current project's viewport.
 * The first run writes the baseline; commit it with the test.
 */
export async function look(page: Page, name: string): Promise<void> {
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    animations: 'disabled',
  });
}
