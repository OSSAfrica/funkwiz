import { test, expect } from "@playwright/test";

// Made up, and joined here so that secret scanners don’t take it for a real one.
const key = ["sk", "ant", "made", "up", "for", "this", "test", "WXYZ"].join(
  "-",
);

test("a teacher's own Claude key stays in the browser and goes only with drafts", async ({
  page,
}, info) => {
  const withKey: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().includes("sk-ant") ||
      request.postData()?.includes("sk-ant")
    )
      withKey.push(request.method());
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("button", { name: "Import questions", exact: true })
    .click();
  await page.getByText("Use your own Claude key instead").click();
  const field = page.getByLabel("Claude key", { exact: true });
  await field.fill("sk-proj-from-somewhere-else");
  await field.press("Enter");
  await expect(page.getByText("doesn’t look like a Claude key")).toBeVisible();
  await field.fill(` ${key} `);
  await field.press("Enter");
  await expect(
    page.getByText("Using your Claude key ending in WXYZ"),
  ).toBeVisible();
  await expect(
    page.getByText("Using your own Claude key with Opus 5.6"),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("own-key.png") });
  expect(withKey).toEqual([]);

  // Nothing here may reach Anthropic, so the draft request stops at the browser.
  await page.route("**/_serverFn/**", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page
    .getByLabel("Add or edit source text")
    .fill(
      "Plants absorb light and use it to make the sugar that they live on.",
    );
  await page.getByRole("button", { name: "Generate quiz draft" }).click();
  await expect.poll(() => withKey).toEqual(["POST"]);
  await page.unroute("**/_serverFn/**");

  await page.reload();
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("button", { name: "Teacher account", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Account settings", exact: true })
    .click();
  const settings = page.getByRole("region", { name: "Your own AI" });
  await expect(settings).toContainText("ending in WXYZ");
  await settings.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("own-key-settings.png") });
  await settings.getByRole("button", { name: "Remove key" }).click();
  await expect(
    settings.getByLabel("Claude key", { exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "sk-ant",
  );
});
