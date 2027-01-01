import { createHmac, randomInt } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";

const base = "http://127.0.0.1:3103";
const password = "Hosted-browser-password-42!";

/** Rebuilds the emailed token with this fixture's fake secret; no mail is sent. */
function confirmationPath(email: string) {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "HS256" })}.${encode({ email, iat: now, exp: now + 600 })}`;
  const signature = createHmac(
    "sha256",
    "e2e-only-fake-secret-never-use-in-production-2026",
  )
    .update(body)
    .digest("base64url");
  return `/verify-email?token=${body}.${signature}`;
}
async function visitor(browser: Browser, width = 1280) {
  const context = await browser.newContext({
    baseURL: base,
    storageState: { cookies: [], origins: [] },
    viewport: { width, height: 900 },
    extraHTTPHeaders: {
      "cf-connecting-ip": `198.51.${randomInt(256)}.${randomInt(1, 255)}`,
    },
  });
  return { context, page: await context.newPage() };
}
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}
async function confirm(page: Page, email: string) {
  await open(page, confirmationPath(email));
  await page
    .getByRole("button", { name: "Confirm my email", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Email confirmed.", exact: true }),
  ).toBeVisible();
}
async function signIn(page: Page, email: string) {
  await open(page, "/login");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Let’s go", exact: true }).click();
}
async function createTeacher(page: Page, name: string, email: string) {
  const response = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: base },
    data: { name, email, password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  await confirm(page, email);
}
const library = (page: Page) =>
  page.getByRole("heading", { name: /Your quiz collection/ });

test("a teacher signs up with a password, confirms, and reaches a workspace", async ({
  browser,
}) => {
  const { context, page } = await visitor(browser, 390);
  const email = "signup@example.test";
  try {
    await open(page, "/login");
    for (const name of ["Continue with Google", "Continue with GitHub"])
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    await page.screenshot({
      path: "test-results/hosted-login.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Create a free account", exact: true })
      .click();
    await expect(page.getByLabel(/setup code/i)).toHaveCount(0);
    await page.getByLabel("Your name", { exact: true }).fill("Ada Teacher");
    await page.getByLabel("Email address", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Create my account", exact: true })
      .click();
    const inbox = page.getByRole("heading", {
      name: "Check your inbox.",
      exact: true,
    });
    await expect(inbox).toBeVisible();
    await page.screenshot({
      path: "test-results/hosted-inbox.png",
      fullPage: true,
    });

    await signIn(page, email);
    await expect(inbox).toBeVisible();

    await confirm(page, email);
    await expect(page).toHaveURL(`${base}/verify-email`);
    await page.screenshot({
      path: "test-results/hosted-confirmed.png",
      fullPage: true,
    });
    await signIn(page, email);
    await expect(library(page)).toBeVisible({ timeout: 15_000 });
  } finally {
    await context.close();
  }
});

test("provider failures explain what to do without echoing the URL", async ({
  page,
}) => {
  await open(page, "/login?error=account_not_linked");
  await expect(page.getByRole("alert")).toContainText("never confirmed");
  await open(page, "/login?error=<b>call-this-number</b>");
  await expect(page.getByRole("alert")).toHaveText(
    "Sign-in did not complete. Please try again.",
  );
});

test("recovery offers only the email link", async ({ page }) => {
  await open(page, "/forgot-password");
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.getByLabel("Teacher email").fill("nobody@example.test");
  await page
    .getByRole("button", { name: "Send reset link", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Check your inbox.", exact: true }),
  ).toBeVisible();
});

test("a signed-in teacher can accept a workspace invitation", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const owner = await visitor(browser);
  const guest = await visitor(browser, 390);
  try {
    await createTeacher(owner.page, "Owner", "owner@example.test");
    await signIn(owner.page, "owner@example.test");
    await expect(library(owner.page)).toBeVisible({ timeout: 15_000 });
    await owner.page
      .getByRole("button", { name: "Manage workspace", exact: true })
      .click();
    await owner.page
      .getByRole("tab", { name: "Invitations", exact: true })
      .click();
    await owner.page
      .getByLabel("Teacher email", { exact: true })
      .fill("guest@example.test");
    await owner.page
      .getByRole("button", { name: "Create invitation", exact: true })
      .click();
    const link = await owner.page
      .getByLabel("Private invitation link", { exact: true })
      .inputValue();

    await createTeacher(guest.page, "Guest", "guest@example.test");
    await open(guest.page, link);
    await expect(
      guest.page.getByRole("button", {
        name: "Continue with GitHub and join workspace",
        exact: true,
      }),
    ).toBeVisible();
    await guest.page.screenshot({
      path: "test-results/hosted-invitation.png",
      fullPage: true,
    });
    await signIn(guest.page, "guest@example.test");
    await expect(library(guest.page)).toBeVisible({ timeout: 15_000 });
    await open(guest.page, link);
    await guest.page
      .getByRole("button", { name: "Accept invitation", exact: true })
      .click();
    await expect(library(guest.page)).toBeVisible({ timeout: 15_000 });
    await owner.page.reload();
    await owner.page
      .getByRole("button", { name: "Manage workspace", exact: true })
      .click();
    await expect(
      owner.page.getByText("guest@example.test").first(),
    ).toBeVisible();
  } finally {
    await owner.context.close();
    await guest.context.close();
  }
});
