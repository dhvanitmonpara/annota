import { test, expect } from "@playwright/test";
import sharp from "sharp";
import type { EditorState } from "../apps/server/src/database/schema";

export function editorTest() {
  test("edits classes and boxes with zoom, pan, selection and durable saves", async ({
    page,
    request,
    baseURL,
  }) => {
    const failures: string[] = [];
    page.on("pageerror", (e) => failures.push(e.message));
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === baseURL)
        return route.continue();
      failures.push(route.request().url());
      return route.abort();
    });
    const { id } = await (
      await request.post("/api/projects", { data: { name: "Measurements" } })
    ).json();
    const root = "/api/projects/" + id;
    const photo = await sharp({
      create: { width: 800, height: 500, channels: 3, background: "#284d69" },
    })
      .png()
      .toBuffer();
    await request.post(root + "/images?name=survey.png", {
      data: photo,
      headers: { "content-type": "application/octet-stream" },
    });
    const image = (await (await request.get(root + "/images")).json()).items[0];
    const read = async (): Promise<EditorState> =>
      (await request.get(root + "/editor?image=" + image.id)).json();
    const revision = async (n: number) => {
      await expect.poll(async () => (await read()).revision).toBe(n);
      await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    };
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.route("**/original", (route) => route.fulfill({ status: 404 }));
    await page.goto("/#" + id);
    await expect(page.getByText("Image unavailable")).toBeVisible();
    await page.unroute("**/original");
    await button("Retry").click();
    await button("Draw box (R)").click();
    const field = page.getByLabel("Class name");
    await field.fill("Building");
    await button("Create class").click();
    await expect(button("Use Building")).toBeVisible();
    const canvas = page.getByTestId("annotation-canvas");
    await expect(canvas.locator("canvas").first()).toBeVisible();
    const original = page.getByRole("img", { name: "survey.png" });
    const bounds = async () => {
      const rect = await original.boundingBox();
      if (!rect) throw Error("No image");
      return rect;
    };
    async function drag(x: number, y: number, u: number, v: number) {
      const r = await bounds();
      await page.mouse.move(r.x + x * r.width, r.y + y * r.height);
      await page.mouse.down();
      await page.mouse.move(r.x + u * r.width, r.y + v * r.height, {
        steps: 6,
      });
      await page.mouse.up();
    }
    await drag(0.2, 0.2, 0.5, 0.6);
    await revision(1);
    expect((await read()).boxes[0]?.geometry.x).toBeCloseTo(0.2, 2);
    await drag(0.5, 0.6, 0.6, 0.7);
    await revision(2);
    expect((await read()).boxes[0]?.geometry.width).toBeCloseTo(0.4, 2);
    await button("Zoom in").click();
    await button("Pan (H)").click();
    const before = await bounds();
    await drag(0.4, 0.4, 0.45, 0.45);
    expect((await bounds()).x).toBeGreaterThan(before.x + 5);
    await button("Select (V)").click();
    await drag(0.4, 0.4, 0.5, 0.45);
    await revision(3);
    const box = (await read()).boxes[0]!;
    expect(box.geometry.x).toBeCloseTo(0.3, 2);
    expect(box.geometry.y).toBeCloseTo(0.25, 2);
    await button("Fit image").click();
    await button("Add class").click();
    await field.fill("Tree");
    await button("Create class").click();
    await button("Move Tree up").click();
    await expect(button("Move Tree up")).toBeDisabled();
    await page.getByLabel("Selected class").selectOption({ label: "Tree" });
    await revision(4);
    await button("Edit Tree").click();
    await expect(button("Delete class")).toBeDisabled();
    await field.fill("Oak");
    await page.getByLabel("Class color").fill("#66ee99");
    await button("Save class").click();
    await expect(button("Use Oak")).toBeVisible();
    const oak = (await read()).labels[0]!;
    expect(oak).toMatchObject({ name: "Oak", color: "#66ee99", count: 1 });
    expect((await read()).boxes[0]?.classId).toBe(oak.id);
    await button("Duplicate selection").click();
    await revision(5);
    await page.keyboard.down("Shift");
    const r = await bounds();
    await page.mouse.click(r.x + 0.31 * r.width, r.y + 0.26 * r.height);
    await page.keyboard.up("Shift");
    await expect(page.getByText("2 selected")).toBeVisible();
    await drag(0.5, 0.5, 0.6, 0.55);
    await revision(6);
    await button("Hide boxes").click();
    await expect(canvas.locator("canvas")).toHaveCount(0);
    await button("Show boxes").click();
    await button("Reset zoom").click();
    expect((await bounds()).width).toBe(800);
    await page.keyboard.press("f");
    await page.reload();
    await expect(page.getByText("2 boxes", { exact: true })).toBeVisible();
    await expect(canvas.locator("canvas").first()).toBeVisible();
    await page.getByRole("button", { name: /#1.*Oak/ }).click();
    await page.screenshot({ path: "test-results/editor.png" });
    await page.keyboard.press("Delete");
    await revision(7);
    expect((await read()).boxes).toHaveLength(1);
    await button("Edit Building").click();
    page.once("dialog", (dialog) => dialog.accept());
    await button("Delete class").click();
    await expect(button("Use Building")).toHaveCount(0);
    // Lose a PUT before it reaches the server and recover the unsaved box.
    await page.route("**/editor?image=*", (route) => route.abort(), {
      times: 1,
    });
    await button("Draw box (R)").click();
    await drag(0.1, 0.15, 0.25, 0.4);
    await expect(page.getByRole("alert")).toContainText("Unsaved changes");
    await button("Delete project").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Project name").fill("Measurements");
    await dialog.getByRole("button", { name: "Delete project" }).click();
    await expect(dialog.getByRole("alert")).toContainText("unconfirmed edits");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect((await read()).boxes).toHaveLength(1);
    await button("Home").click();
    await page.reload();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Measurements", exact: true })
      .click();
    await button("Retry save").click();
    await revision(8);
    expect((await read()).boxes).toHaveLength(2);
    await page.setViewportSize({ width: 375, height: 680 });
    await page.reload();
    await expect(canvas.locator("canvas").first()).toBeVisible();
    await page.keyboard.press("r");
    await drag(0.3, 0.3, 0.6, 0.7);
    await revision(9);
    expect((await read()).boxes[2]?.geometry.width).toBeCloseTo(0.3, 2);
    expect(failures).toEqual([]);
  });
}
