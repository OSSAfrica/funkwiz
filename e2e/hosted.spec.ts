import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomInt, randomUUID } from "node:crypto";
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
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
function fixtureSql(sql: string) {
  execFileSync(
    "bunx",
    [
      "wrangler",
      "d1",
      "execute",
      "DB",
      "--local",
      "--config",
      "e2e/worker/hosted.jsonc",
      "--persist-to",
      ".wrangler/e2e-hosted-state",
      "--command",
      sql,
    ],
    { stdio: "pipe" },
  );
}
const library = (page: Page) =>
  page.getByRole("heading", { name: /Your quiz collection/ });

test("a teacher signs up with a password, confirms, and reaches a workspace", async ({
  browser,
}) => {
  // Runs first, while the server is still compiling its pages.
  test.setTimeout(90_000);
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
    await expect(inbox).toBeVisible({ timeout: 15_000 });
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
      .getByRole("link", { name: "Manage workspace", exact: true })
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
    await open(owner.page, "/workspace");
    await expect(
      owner.page.getByText("guest@example.test").first(),
    ).toBeVisible();
  } finally {
    await owner.context.close();
    await guest.context.close();
  }
});

test("a teacher sets up a school, and a colleague joins with its link", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const owner = await visitor(browser);
  const guest = await visitor(browser, 390);
  const workspace = (page: Page) =>
    page.getByRole("combobox", { name: "Active workspace", exact: true });
  const manage = async (page: Page, tab: string | RegExp) => {
    await page
      .getByRole("link", { name: "Manage workspace", exact: true })
      .click();
    await page.getByRole("tab", { name: tab }).click();
  };
  try {
    // The homepage link survives signing up and confirming the address.
    await open(owner.page, "/");
    await owner.page
      .getByRole("link", { name: "Set up a school or organization" })
      .click();
    await expect(owner.page).toHaveURL(/\/login\?create=true&next=/);
    await createTeacher(owner.page, "Head", "head@example.test");
    await open(
      owner.page,
      `${confirmationPath("head@example.test")}&next=%2Fnew-organization`,
    );
    await open(owner.page, "/login?next=%2Fnew-organization");
    await owner.page
      .getByLabel("Email address", { exact: true })
      .fill("head@example.test");
    await owner.page.getByLabel("Password", { exact: true }).fill(password);
    await owner.page
      .getByRole("button", { name: "Let’s go", exact: true })
      .click();
    const name = owner.page.getByLabel("School name", { exact: true });
    await expect(name).toBeEnabled({ timeout: 15_000 });
    await name.fill("www.hillside.example");
    await owner.page
      .getByRole("button", { name: "Create school", exact: true })
      .click();
    await expect(owner.page.getByRole("alert")).toContainText("name only");
    await name.fill("Hillside School");
    await owner.page.screenshot({
      path: "test-results/new-organization.png",
      fullPage: true,
    });
    await owner.page
      .getByRole("button", { name: "Create school", exact: true })
      .click();
    await expect(library(owner.page)).toBeVisible({ timeout: 15_000 });
    await expect(workspace(owner.page)).toHaveText("Hillside School");

    await manage(owner.page, "Joining");
    await owner.page
      .getByRole("button", { name: "Create join link", exact: true })
      .click();
    const link = await owner.page
      .getByLabel("Your join link", { exact: true })
      .inputValue();
    // The notice stays clear of the tabs, and nothing runs off a phone.
    const sizes = owner.page.viewportSize()!;
    for (const size of [sizes, { width: 390, height: 640 }]) {
      await owner.page.setViewportSize(size);
      const settings = owner.page.getByRole("main");
      const notice = await settings
        .getByText("can view every report in this workspace")
        .evaluate((node) => ({
          bottom: node.getBoundingClientRect().bottom,
          clipped: node.scrollHeight > node.clientHeight + 1,
        }));
      const tabs = (await settings.getByRole("tablist").boundingBox())!;
      expect(notice.clipped).toBe(false);
      expect(tabs.y).toBeGreaterThanOrEqual(notice.bottom);
      expect(await fits(owner.page)).toBe(true);
      await owner.page.screenshot({
        path: `test-results/joining-${size.width}.png`,
      });
    }
    await owner.page.setViewportSize(sizes);
    await owner.page.screenshot({ path: "test-results/joining.png" });

    // Signed out, then a new account, then back to the same link.
    await open(guest.page, link);
    await expect(
      guest.page.getByRole("heading", { name: "Join Hillside School" }),
    ).toBeVisible();
    await createTeacher(guest.page, "Kofi", "kofi@example.test");
    await open(guest.page, link);
    await guest.page
      .getByRole("link", { name: "I already have an account", exact: true })
      .click();
    await guest.page
      .getByLabel("Email address", { exact: true })
      .fill("kofi@example.test");
    await guest.page.getByLabel("Password", { exact: true }).fill(password);
    await guest.page
      .getByRole("button", { name: "Let’s go", exact: true })
      .click();
    await guest.page
      .getByRole("button", { name: "Ask to join", exact: true })
      .click();
    await expect(guest.page.getByText("Request sent.")).toBeVisible();
    await guest.page.screenshot({
      path: "test-results/join-team.png",
      fullPage: true,
    });
    expect(
      await guest.page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    await owner.page.reload();
    await owner.page.waitForLoadState("networkidle");
    await expect(owner.page.getByText("1 waiting to join")).toBeVisible();
    await open(owner.page, "/");
    await owner.page.getByRole("link", { name: "1 waiting to join" }).click();
    await owner.page
      .getByRole("button", { name: "Approve Kofi", exact: true })
      .click();
    await expect(owner.page.getByText("Nobody is waiting.")).toBeVisible();

    // Several invitations at once, with a refused one reported by itself.
    await owner.page.getByRole("tab", { name: "Invitations" }).click();
    await owner.page
      .getByLabel("Teacher email", { exact: true })
      .fill("one@example.test, two@example.test\nkofi@example.test");
    await owner.page
      .getByRole("button", { name: "Create invitation", exact: true })
      .click();
    await expect(
      owner.page.getByText("2 of 3 invitations created"),
    ).toBeVisible({ timeout: 15_000 });
    await owner.page.screenshot({ path: "test-results/invite-many.png" });

    // Signing in again returns to the school chosen last.
    await open(guest.page, "/");
    await workspace(guest.page).click();
    await guest.page.getByRole("option", { name: "Hillside School" }).click();
    await expect(workspace(guest.page)).toHaveText("Hillside School");
    await expect(
      guest.page.getByRole("link", { name: "Manage workspace" }),
    ).toHaveCount(0);
    await guest.context.clearCookies();
    await signIn(guest.page, "kofi@example.test");
    await expect(library(guest.page)).toBeVisible({ timeout: 15_000 });
    await expect(workspace(guest.page)).toHaveText("Hillside School");
  } finally {
    await owner.context.close();
    await guest.context.close();
  }
});

test("a teacher deletes their account and can no longer sign in", async ({
  browser,
}) => {
  const { context, page } = await visitor(browser, 390);
  const email = "leaving@example.test";
  try {
    await createTeacher(page, "Leaving Teacher", email);
    await signIn(page, email);
    await expect(library(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    const dialog = page.getByRole("dialog");
    const openDeletion = async () => {
      await page.getByRole("button", { name: "Teacher account" }).click();
      await page.getByRole("menuitem", { name: "Account settings" }).click();
      await dialog.getByRole("button", { name: "Delete my account…" }).click();
    };
    await openDeletion();
    const field = dialog.getByLabel(`Type ${email} to confirm`);
    const confirmDelete = dialog.getByRole("button", {
      name: "Delete my account forever",
    });
    await field.fill("someone@example.test");
    await confirmDelete.click();
    await expect(dialog.getByText(/doesn’t match/)).toBeVisible();
    await dialog
      .getByRole("button", { name: "Save password" })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: "test-results/hosted-delete.png" });

    // An old sign-in, such as an unattended computer, must not be enough.
    const age = (hours: number) =>
      execFileSync(
        "bunx",
        [
          "wrangler",
          "d1",
          "execute",
          "DB",
          "--local",
          "--config",
          "e2e/worker/hosted.jsonc",
          "--persist-to",
          ".wrangler/e2e-hosted-state",
          "--command",
          `UPDATE session SET created_at = ${Date.now() - hours * 3_600_000} WHERE user_id = (SELECT id FROM user WHERE email = '${email}')`,
        ],
        {
          stdio: "pipe",
          env: {
            ...process.env,
            WRANGLER_LOG_PATH: "/tmp/funkwiz-hosted-seed.log",
          },
        },
      );
    age(2);
    await field.fill(email);
    await confirmDelete.click();
    await expect(
      dialog.getByRole("button", { name: "Sign in again" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Keep my account" }).click();
    await dialog.getByRole("button", { name: "Delete my account…" }).click();
    age(0);
    await field.fill(email);
    await confirmDelete.click();
    await expect(page).toHaveURL(/\/login/);
    await open(page, "/");
    await expect(
      page.getByRole("heading", { level: 1, name: /Great questions/ }),
    ).toBeVisible();
    await open(page, "/login");
    await signIn(page, email);
    await expect(page.getByRole("alert")).not.toBeEmpty();
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await context.close();
  }
});

test("privacy and terms stay marked as drafts until adopted", async ({
  browser,
}) => {
  const { context, page } = await visitor(browser, 390);
  try {
    await open(page, "/login");
    await expect(page.getByRole("link", { name: "Terms" })).toHaveCount(0);
    for (const [path, title] of [
      ["/terms", "Terms of use"],
      ["/privacy", "Privacy notice"],
    ]) {
      await open(page, path);
      await expect(
        page.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      await expect(page.getByRole("note")).toContainText("Draft.");
    }
    await page.screenshot({
      path: "test-results/hosted-privacy.png",
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});

for (const width of [1440, 390])
  test(`visitors can try, join or sign up from the homepage at ${width}px`, async ({
    browser,
  }) => {
    const { context, page } = await visitor(browser, width);
    try {
      await open(page, "/");
      await expect(page).toHaveTitle(/free to use/);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        "index, follow",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(0);

      const sample = page.getByRole("region", {
        name: "Try a sample question",
      });
      const status = sample.getByRole("status");
      await sample.getByRole("button", { name: "Niger" }).click();
      await expect(status).toContainText("Not quite.");
      await expect(sample.getByLabel("Correct answer")).toBeVisible();
      await sample.getByRole("button", { name: "Next question" }).click();
      await sample.getByRole("button", { name: "₦800" }).click();
      await expect(status).toContainText("Correct!");
      await sample.getByRole("button", { name: "Next question" }).click();
      await sample.getByRole("button", { name: "Kilimanjaro" }).click();
      await expect(status).toContainText("You got 2 of 3.");
      await sample.getByRole("button", { name: "Play again" }).click();
      await expect(sample.getByText("1 of 3")).toBeVisible();

      await page.getByText("Do students need an account?").click();
      await expect(page.getByText("Only the teacher signs in.")).toBeVisible();
      for (const name of ["Help", "Privacy", "Terms"])
        await expect(
          page.getByRole("contentinfo").getByRole("link", { name }),
        ).toBeVisible();

      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Join a game" })
        .click();
      await expect(page).toHaveURL(/\/join/);
      await open(page, "/");
      await page
        .getByRole("link", { name: "Create a free account" })
        .first()
        .click();
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByLabel("Your name")).toBeVisible();
    } finally {
      await context.close();
    }
  });

test("a teacher connects an AI app, opens the quiz it made, and disconnects it", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await visitor(browser, 390);
  const callback = "http://127.0.0.1:45871/callback";
  const email = "ai-apps@example.test";
  const post = async (path: string, data: object, headers = {}) => {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify(data),
    });
    return { status: response.status, text: await response.text() };
  };
  try {
    await createTeacher(page, "Abena", email);
    await signIn(page, email);
    await expect(library(page)).toBeVisible({ timeout: 15_000 });
    await open(page, "/new-organization");
    await page
      .getByLabel("School name", { exact: true })
      .fill("Abena’s School");
    await page
      .getByRole("button", { name: "Create school", exact: true })
      .click();
    const workspace = page.getByRole("combobox", {
      name: "Active workspace",
      exact: true,
    });
    await expect(workspace).toHaveText("Abena’s School", { timeout: 15_000 });
    await context.clearCookies();
    const app = await post("/api/auth/oauth2/register", {
      redirect_uris: [callback],
      client_name: "Test agent",
    });
    const { client_id } = JSON.parse(app.text) as { client_id: string };
    const verifier = "a-made-up-verifier-that-is-long-enough-for-this-test";
    const asked = new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: callback,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      state: "a+b/c=",
      scope: "quizzes:read quizzes:change offline_access",
      resource: `${base}/mcp`,
    });
    await open(page, `/api/auth/oauth2/authorize?${asked}`);
    await expect(page).toHaveURL(/\/connect\?request=/);
    await page.getByRole("link", { name: "Sign in to continue" }).click();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Email address", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Let’s go", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: /into your Funkwiz account/ }),
    ).toBeVisible();
    await expect(page.getByText(`signed in as ${email}`)).toBeVisible();
    await expect(
      page.getByRole("radio", { name: /Read and change/ }),
    ).toBeChecked();
    await expect(
      page.getByLabel("Save its new quizzes in", { exact: true }),
    ).toHaveText("Abena’s School");
    await page.screenshot({
      path: "test-results/hosted-connect.png",
      fullPage: true,
    });

    // The app itself isn't running, so answer in its place.
    await page.route(`${callback}**`, (route) =>
      route.fulfill({ body: "Connected" }),
    );
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await page.waitForURL(`${callback}**`);
    const back = new URL(page.url());
    expect(back.searchParams.get("state")).toBe("a+b/c=");
    const passes = await fetch(`${base}/api/auth/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id,
        code: back.searchParams.get("code")!,
        redirect_uri: callback,
        code_verifier: verifier,
        resource: `${base}/mcp`,
      }),
    });
    const { access_token } = (await passes.json()) as { access_token: string };
    const call = (params: object) =>
      post(
        "/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params },
        { Authorization: `Bearer ${access_token}` },
      );
    const made = await call({
      name: "create_quiz",
      arguments: {
        title: "Made in a chat",
        questions: [
          {
            prompt: "What do plants absorb?",
            correctAnswer: "Light",
            wrongAnswers: ["Sand", "Iron", "Glass"],
          },
        ],
      },
    });
    expect(made.status).toBe(200);
    const id = /\?quiz=([0-9a-f-]{36})/.exec(made.text)![1];

    // The link finds it from another workspace too.
    await open(page, "/");
    await workspace.click();
    await page.getByRole("option", { name: "Abena's classroom" }).click();
    await expect(workspace).toHaveText("Abena's classroom");
    await open(page, `/?quiz=${id}`);
    await expect(page.getByLabel("Quiz title", { exact: true })).toHaveValue(
      "Made in a chat",
      { timeout: 15_000 },
    );
    await page.keyboard.press("Escape");
    await expect(workspace).toHaveText("Abena’s School");
    await page
      .getByRole("button", { name: "Teacher account", exact: true })
      .click();
    await page
      .getByRole("menuitem", { name: "Account settings", exact: true })
      .click();
    const apps = page.getByRole("region", { name: "AI apps" });
    await expect(apps.locator("code")).toHaveText(`${base}/mcp`);
    await expect(apps.getByText("Can read and change")).toBeVisible();
    await expect(
      apps.getByRole("combobox", { name: /^Where Test agent/ }),
    ).toHaveText("Abena’s School");
    await apps.scrollIntoViewIfNeeded();
    await page.screenshot({ path: "test-results/hosted-ai-apps.png" });
    await apps
      .getByRole("button", { name: "Disconnect Test agent (on a computer)" })
      .click();
    await expect(apps.getByText("Nothing yet.")).toBeVisible();
    expect((await call({ name: "list_quizzes", arguments: {} })).status).toBe(
      401,
    );
  } finally {
    await context.close();
  }
});

test("a quiz link asks a signed-out teacher to sign in first", async ({
  page,
}) => {
  const link = `/?quiz=${randomUUID()}`;
  await open(page, link);
  await expect(page).toHaveURL(/\/login\?next=/);
  await open(page, "/login?next=https://evil.test/");
  await expect(page).not.toHaveURL(/evil/);
});

test("the homepage answers, shows who it is for, and recovers a lost page", async ({
  page,
}) => {
  await open(page, "/");
  const sample = page.getByRole("region", { name: "Try a sample question" });
  await sample.getByRole("button", { name: "Nile", exact: true }).click();
  await expect(sample.getByRole("status")).toContainText("Correct!");

  // The class answers once the example game is on screen.
  const game = page.getByRole("img", { name: /question on the teacher/ });
  await game.scrollIntoViewIfNeeded();
  await expect(game).toContainText("24/ 24 answers in", { timeout: 15_000 });

  const audiences = page.locator("#who");
  await expect(audiences.getByRole("heading", { level: 3 })).toHaveText([
    "Teachers",
    "Students",
    "Schools and organizations",
    "Clubs, trainers and events",
  ]);
  await expect(
    audiences.getByRole("link", { name: "Join a game" }),
  ).toHaveAttribute("href", "/join");

  // One dropped connection is retried without asking.
  let dropped = 0;
  await page.route("**/_serverFn/**", (route) =>
    dropped++ ? route.continue() : route.abort(),
  );
  await audiences.getByRole("link", { name: "Set up your team" }).click();
  await expect(
    page.getByRole("heading", { name: "Create your teacher account" }),
  ).toBeVisible({ timeout: 15_000 });
  expect(dropped).toBeGreaterThan(1);
});

test("the homepage is complete and still with reduced motion", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3103",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await open(page, "/");
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
  await expect(page.locator(".landing-screens")).toContainText(
    "21/ 24 answers in",
  );
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    ),
  ).toBe(0);
  await context.close();
});

test("an owner runs a school from its first logo to closing it", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const owner = await visitor(browser);
  const guest = await visitor(browser, 390);
  const workspace = (page: Page) =>
    page.getByRole("combobox", { name: "Active workspace", exact: true });
  const tab = (name: string) =>
    owner.page.getByRole("tab", { name, exact: true }).click();
  const press = (page: Page, name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  try {
    await createTeacher(owner.page, "Principal", "principal@example.test");
    await signIn(owner.page, "principal@example.test");
    await expect(library(owner.page)).toBeVisible({ timeout: 15_000 });
    await open(owner.page, "/new-organization");
    await owner.page
      .getByLabel("School name", { exact: true })
      .fill("Lakeside");
    await press(owner.page, "Create school");
    await expect(workspace(owner.page)).toHaveText("Lakeside", {
      timeout: 15_000,
    });
    await open(owner.page, "/workspace?tab=joining");
    await owner.page.getByLabel("An Admin approves each person first").click();
    await expect(
      owner.page.getByText("joins at once as a Teacher"),
    ).toBeVisible();
    await press(owner.page, "Create join link");
    const link = await owner.page
      .getByLabel("Your join link", { exact: true })
      .inputValue();

    await createTeacher(guest.page, "Esi", "esi@example.test");
    await signIn(guest.page, "esi@example.test");
    await expect(library(guest.page)).toBeVisible({ timeout: 15_000 });
    await open(guest.page, link);
    await press(guest.page, "Join now");
    await expect(workspace(guest.page)).toHaveText("Lakeside", {
      timeout: 15_000,
    });

    // Name and logo.
    await open(owner.page, "/workspace?tab=settings");
    await owner.page
      .getByLabel("Name", { exact: true })
      .fill("see evil.example");
    await press(owner.page, "Save name");
    await expect(owner.page.getByRole("alert")).toContainText("name only");
    await owner.page.getByLabel("Name", { exact: true }).fill("Lakeside High");
    await press(owner.page, "Save name");
    await expect(
      owner.page.getByRole("heading", { level: 1, name: "Lakeside High" }),
    ).toBeVisible();
    await owner.page
      .getByLabel("Choose a logo", { exact: true })
      .setInputFiles("public/og/teacher-v2.png");
    await expect(
      owner.page.getByRole("button", { name: "Change logo", exact: true }),
    ).toBeVisible();
    await owner.page.screenshot({
      path: "test-results/workspace-settings.png",
      fullPage: true,
    });
    await owner.page.setViewportSize({ width: 390, height: 844 });
    expect(await fits(owner.page)).toBe(true);
    await owner.page.screenshot({
      path: "test-results/workspace-settings-390.png",
      fullPage: true,
    });
    await owner.page.setViewportSize({ width: 1280, height: 900 });

    // A pause sends Esi back to their own classroom and says why.
    await tab("Members");
    await press(owner.page, "Pause Esi");
    await press(owner.page, "Pause access");
    await expect(
      owner.page.getByRole("button", { name: "Let back in Esi", exact: true }),
    ).toBeVisible();
    await open(guest.page, "/");
    await expect(library(guest.page)).toBeVisible();
    await expect(guest.page.getByText("is paused. Ask an Admin")).toBeVisible();
    await expect(workspace(guest.page)).not.toHaveText("Lakeside High");
    await press(owner.page, "Let back in Esi");
    await expect(
      owner.page.getByRole("button", { name: "Pause Esi", exact: true }),
    ).toBeVisible();

    // Esi leaves, then comes back with the same link.
    await guest.page.reload();
    await guest.page.waitForLoadState("networkidle");
    await expect(workspace(guest.page)).toHaveText("Lakeside High");
    await guest.page
      .getByRole("link", { name: "Workspace details", exact: true })
      .click();
    await expect(
      guest.page.getByRole("heading", { name: "Leave Lakeside High" }),
    ).toBeVisible();
    await expect(guest.page.getByRole("tablist")).toHaveCount(0);
    expect(await fits(guest.page)).toBe(true);
    await guest.page.screenshot({
      path: "test-results/workspace-teacher-390.png",
      fullPage: true,
    });
    await press(guest.page, "Leave…");
    await press(guest.page, "Leave now");
    await expect(library(guest.page)).toBeVisible();
    await expect(workspace(guest.page)).not.toHaveText("Lakeside High");
    await open(guest.page, link);
    await press(guest.page, "Join now");
    await expect(workspace(guest.page)).toHaveText("Lakeside High", {
      timeout: 15_000,
    });

    // The remove question offers who takes over, and can be cancelled.
    await owner.page.reload();
    await owner.page.waitForLoadState("networkidle");
    await press(owner.page, "Remove Esi");
    await expect(
      owner.page.getByLabel("Who takes over their shared quizzes", {
        exact: false,
      }),
    ).toHaveText("Principal (you)");
    await owner.page.screenshot({
      path: "test-results/workspace-members.png",
      fullPage: true,
    });
    await press(owner.page, "Cancel");
    await tab("Activity");
    await expect(
      owner.page.getByText("Principal · paused someone’s access: Esi"),
    ).toBeVisible();
    await expect(owner.page.getByText("Esi · left")).toBeVisible();
    await owner.page.screenshot({
      path: "test-results/workspace-activity.png",
      fullPage: true,
    });

    // Closing: announced to everyone, stopped, then started again.
    await tab("Settings");
    const close = async () => {
      await press(owner.page, "Close this school…");
      await owner.page
        .getByLabel("Type Lakeside High to confirm")
        .fill("Lakeside High");
      await press(owner.page, "Close in 14 days");
    };
    await close();
    const notice = /Lakeside High closes on/;
    await expect(owner.page.getByText(notice)).toBeVisible();
    await guest.page.reload();
    await expect(guest.page.getByText(notice)).toBeVisible();
    expect(await fits(guest.page)).toBe(true);
    await guest.page.screenshot({ path: "test-results/closing-390.png" });
    await press(owner.page, "Keep it open");
    await expect(owner.page.getByText(notice)).toHaveCount(0);
    await close();
    await expect(owner.page.getByText(notice)).toBeVisible();

    // Ownership moves to Esi, and the settings only an owner has go away.
    await owner.page.getByLabel("New owner", { exact: true }).click();
    await owner.page.getByRole("option", { name: "Esi" }).click();
    await press(owner.page, "Continue");
    await press(owner.page, "Transfer ownership");
    await expect(
      owner.page.getByRole("heading", { name: "Name and logo" }),
    ).toHaveCount(0);

    // The hourly job deletes it once the two weeks are over.
    const runJob = async () => {
      const ran = await owner.page.request.get("/cdn-cgi/handler/scheduled");
      expect(ran.ok()).toBe(true);
    };
    await runJob();
    await guest.page.reload();
    await expect(workspace(guest.page)).toHaveText("Lakeside High");
    fixtureSql("UPDATE workspace_closing SET closes_at = 1;");
    await runJob();
    for (const { page } of [owner, guest]) {
      await open(page, "/");
      await expect(library(page)).toBeVisible();
      await expect(workspace(page)).not.toHaveText("Lakeside High");
      await expect(page.getByText(notice)).toHaveCount(0);
    }
  } finally {
    await owner.context.close();
    await guest.context.close();
  }
});
