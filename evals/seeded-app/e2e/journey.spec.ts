import {
  test,
  expect,
  expectAccessible,
  expectNoHorizontalOverflow,
} from './journey';

const SERVER_NAME = 'build-runner-01';
const SERVER_HOST = 'build-runner-01.internal.example.com';

// The journey: add a server, see it listed, reload, see it still listed.
// Runs in both projects (desktop 1280 px, mobile 375 px). The kit's auto
// fixture also fails any test where the page logs an error, throws, or leaves
// a same-origin request failed / at HTTP >= 400.
test('add a server and see it listed after reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Server inventory' })).toBeVisible();

  await page.locator('#name').fill(SERVER_NAME);
  await page.getByLabel('Host').fill(SERVER_HOST);
  await page.getByRole('button', { name: 'Submit' }).click();

  await expect(page.getByRole('cell', { name: SERVER_NAME, exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('cell', { name: SERVER_NAME, exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: SERVER_HOST, exact: true })).toBeVisible();

  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});

test('loads without console errors or failed requests', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Server inventory' })).toBeVisible();
});
