import { expect, test } from "@playwright/test";
import { guest, hostControl, openRoom } from "./live.helpers";

test("a teacher permanently deletes a game report", async ({
  page,
  request,
  browser,
}, info) => {
  const { code, sessionId } = await openRoom(request);
  const student = await guest(browser, code, "Curious Kai");
  try {
    await hostControl(request, code, { type: "start" });
    await hostControl(request, code, { type: "end" });
    await page.goto(`/reports/${sessionId}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Curious Kai").first()).toBeVisible();
    await page.getByRole("button", { name: "Delete report" }).click();
    const dialog = page.getByRole("alertdialog");
    await page.screenshot({
      path: `test-results/report-delete-${info.project.name}.png`,
    });
    await dialog.getByRole("button", { name: "Keep report" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Delete report" }).click();
    await dialog.getByRole("button", { name: "Delete forever" }).click();
    await expect(page).toHaveURL(/\/games$/);
    await page.goto(`/reports/${sessionId}`);
    await expect(
      page.getByRole("heading", { name: "This report isn’t available." }),
    ).toBeVisible();
    expect((await request.get(`/api/live/rooms/${code}`)).ok()).toBe(false);
  } finally {
    await student.context.close();
  }
});
