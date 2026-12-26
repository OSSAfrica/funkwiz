import { expect, test, type Locator } from "@playwright/test";
import { guest, hostControl, openRoom } from "./live.helpers";

/** Colors and outlines identify a face; its element IDs differ per copy. */
const shapes = (face: Locator) =>
  face.locator("path, rect, circle, ellipse").evaluateAll((parts) =>
    parts.map((part) =>
      ["d", "fill", "cx", "cy", "x", "y", "r"]
        .map((name) => part.getAttribute(name))
        .filter((value) => !value?.includes("url("))
        .join("|"),
    ),
  );

test("students get the same drawn avatar on every screen without contacting an avatar service", async ({
  page,
  browser,
  request,
}, info) => {
  const outside: string[] = [];
  page.on("request", (sent) => {
    if (/^https?:/.test(sent.url()) && !sent.url().includes("127.0.0.1"))
      outside.push(sent.url());
  });
  const { code } = await openRoom(request);
  const student = await guest(browser, code, "Curious Ada");
  try {
    await page.goto(`/host/${code}`);
    const face = page.locator(".lobby-player [data-avatar=generated] svg");
    await expect(face).toBeVisible();
    const own = student.page.locator(".student-avatar svg");
    await expect(own).toBeVisible();
    const drawn = await shapes(face);
    expect(drawn.length).toBeGreaterThan(0);
    expect(await shapes(own)).toEqual(drawn);
    await page.screenshot({
      path: `.playwright/avatars-host-${info.project.name}.png`,
    });
    await student.page.screenshot({
      path: `.playwright/avatars-student-${info.project.name}.png`,
    });
    await hostControl(request, code, { type: "start" });
    await hostControl(request, code, { type: "end" });
    for (const place of [".place-1 .podium-face", ".live-leaderboard li"]) {
      const placed = page.locator(place).locator("svg").first();
      await expect(placed).toBeVisible();
      expect(await shapes(placed)).toEqual(drawn);
    }
    await expect(
      student.page.locator(".live-leaderboard li [data-avatar] svg"),
    ).toBeVisible();
    await page.screenshot({
      path: `.playwright/avatars-results-${info.project.name}.png`,
      fullPage: true,
    });
  } finally {
    await student.context.close();
  }
  expect(outside).toEqual([]);
});

test("teachers keep a drawn avatar until they add their own picture", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const menu = page.getByRole("button", {
    name: "Teacher account",
    exact: true,
  });
  await expect(menu.locator("[data-avatar=generated] svg")).toBeVisible();
  await menu.click();
  await page
    .getByRole("menuitem", { name: "Account settings", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 300;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3366cc";
    context.fillRect(0, 0, 600, 300);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const picker = dialog.getByLabel("Choose your picture", { exact: true });
  await picker.setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a picture"),
  });
  await expect(dialog.getByText("Choose a JPEG, PNG or WebP")).toBeVisible();
  await picker.setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(dialog.locator("[data-avatar=photo] img")).toBeVisible();
  await page.screenshot({
    path: `.playwright/avatars-account-${info.project.name}.png`,
  });
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(menu.locator("[data-avatar=photo] img")).toHaveAttribute(
    "src",
    /^data:image\/jpeg;base64,/,
  );
  await menu.click();
  await page
    .getByRole("menuitem", { name: "Account settings", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Remove picture", exact: true })
    .click();
  await expect(dialog.locator("[data-avatar=generated] svg")).toBeVisible();
});
