import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

function seed(sql: string) {
  execFileSync(
    "bunx",
    [
      "wrangler",
      "d1",
      "execute",
      "DB",
      "--local",
      "--config",
      "e2e/worker/wrangler.jsonc",
      "--persist-to",
      ".wrangler/e2e-state",
      "--command",
      sql,
    ],
    {
      stdio: "pipe",
      env: { ...process.env, WRANGLER_LOG_PATH: "/tmp/funkwiz-games-seed.log" },
    },
  );
}
const clear = "DELETE FROM live_session WHERE id LIKE 'seeded-%';";
test.afterAll(() => seed(clear));

// Chromium widens innerWidth to fit overflowing pages, so use the real screen.
const fits = async (page: Page) =>
  (await page.evaluate(() => document.documentElement.scrollWidth)) <=
  page.viewportSize()!.width;

test("the library shows recent games and the Games page lists them all", async ({
  page,
}, info) => {
  // Dated ahead of other scenarios' games, so these always come first.
  seed(
    `${clear} WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<30)
     INSERT INTO live_session(id,owner_id,code,title,status,created_at,expires_at)
     SELECT 'seeded-'||i, (SELECT id FROM user WHERE email='teacher@example.test'), '100000', 'Seeded game '||i,
       CASE WHEN i=30 THEN 'lobby' ELSE 'closed' END, 4000000000000+i, 4100000000000 FROM n;`,
  );
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const recent = page.getByRole("region", { name: "Your recent games" });
  await expect(recent.getByRole("article")).toHaveCount(6);
  await expect(
    recent.getByRole("link", { name: "Resume hosting" }).first(),
  ).toBeVisible();
  await page.screenshot({
    path: `test-results/library-${info.project.name}.png`,
    fullPage: true,
  });
  expect(await fits(page)).toBe(true);
  // Keep clear of the floating appearance button.
  await recent.evaluate((element) => element.scrollIntoView());
  await recent.getByRole("link", { name: /See all \d+ games/ }).click();

  await expect(page).toHaveURL(/\/games$/);
  await expect(page.getByRole("article")).toHaveCount(12);
  await expect(
    page.getByRole("heading", { name: "Seeded game 30", exact: true }),
  ).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("link", { name: /Games/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    page.getByRole("button", { name: "Newer games" }),
  ).toBeDisabled();
  await page.screenshot({
    path: `test-results/games-${info.project.name}.png`,
    fullPage: true,
  });

  expect(await fits(page)).toBe(true);

  await page.getByRole("link", { name: "Older games" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(
    page.getByRole("heading", { name: "Seeded game 18", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Newer games" }).click();
  await expect(
    page.getByRole("heading", { name: "Seeded game 30", exact: true }),
  ).toBeVisible();

  await nav
    .getByRole("button", { name: "Import questions", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});
