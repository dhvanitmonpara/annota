import { test, expect } from "@playwright/test";
import sharp from "sharp";
import type { EditorState } from "../apps/server/src/database/schema";

export function polygonTest() {
  test("draws and moves polygons, persists history and filters by class, review and annotation status", async ({
    page,
    request,
    baseURL,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === baseURL)
        return route.continue();
      errors.push(route.request().url());
      return route.abort();
    });
    const { id } = await (
      await request.post("/api/projects", { data: { name: "Outline" } })
    ).json();
    const root = "/api/projects/" + id;
    for (const name of ["navy", "green"]) {
      const data = await sharp({
        create: { width: 600, height: 400, channels: 3, background: name },
      })
        .png()
        .toBuffer();
      await request.post(root + "/images?name=" + name + ".png", {
        data,
        headers: { "content-type": "application/octet-stream" },
      });
    }
    const image = (await (await request.get(root + "/images")).json()).items[0];
    const read = async (): Promise<EditorState> =>
      (await request.get(root + "/editor?image=" + image.id)).json();
    const saved = async (n: number) => {
      await expect.poll(async () => (await read()).revision).toBe(n);
      await expect(page.getByText("Saved", { exact: true })).toBeVisible();
      return read();
    };
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const canvas = page.getByTestId("annotation-canvas");
    const img = canvas.locator("img");
    const point = async (x: number, y: number) => {
      const r = (await img.boundingBox())!;
      return [r.x + x * r.width, r.y + y * r.height] as const;
    };
    const click = async (x: number, y: number) =>
      page.mouse.click(...(await point(x, y)));
    async function drag(x: number, y: number, u: number, v: number) {
      await page.mouse.move(...(await point(x, y)));
      await page.mouse.down();
      await page.mouse.move(...(await point(u, v)), { steps: 5 });
      await page.mouse.up();
    }
    await page.goto("/#" + id);
    await btn("Draw polygon (P)").click();
    await page.getByLabel("Class name").fill("Region");
    await btn("Create class").click();
    await expect(btn("Draw polygon (P)")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.locator("canvas").first()).toBeVisible();
    await click(0.2, 0.2);
    await click(0.6, 0.2);
    await click(0.6, 0.6);
    await page.reload();
    await expect(page.getByText(/3 vertices/)).toBeVisible();
    await expect(canvas.locator("canvas").first()).toBeVisible();
    await click(0.2, 0.6);
    await click(0.2, 0.2);
    expect((await saved(1)).boxes[0]?.geometry.points).toHaveLength(4);
    await drag(0.2, 0.2, 0.25, 0.1);
    expect((await saved(2)).boxes[0]?.geometry.points?.[0]?.y).toBeCloseTo(
      0.1,
      2,
    );
    await drag(0.4, 0.4, 0.5, 0.5);
    expect((await saved(3)).boxes[0]?.geometry.points?.[0]?.y).toBeCloseTo(
      0.2,
      2,
    );
    await page.getByLabel("Review status").selectOption("approved");
    expect((await saved(4)).review).toBe("approved");
    await page.screenshot({ path: "test-results/polygon.png" });
    await page.keyboard.press("Delete");
    expect((await saved(5)).boxes).toHaveLength(0);
    await page.keyboard.press("Control+z");
    expect((await saved(6)).review).toBe("approved");
    await page.reload();
    await btn("Redo").click();
    expect((await saved(7)).boxes).toHaveLength(0);
    await btn("Undo").click();
    await saved(8);
    await page.getByLabel("Annotation filter").selectOption("annotated");
    await expect(page.getByText("1 / 1", { exact: true })).toBeVisible();
    await page.getByLabel("Review filter").selectOption("approved");
    await expect(page.getByText("1 / 1", { exact: true })).toBeVisible();
    await page.getByLabel("Class filter").selectOption({ label: "Region" });
    await expect(img).toHaveAttribute("alt", "navy.png");
    await page.getByLabel("Annotation filter").selectOption("unannotated");
    await expect(page.getByText("No matching images")).toBeVisible();
    await btn("Clear filters").click();
    await page.getByLabel("Annotation filter").selectOption("unannotated");
    await expect(img).toHaveAttribute("alt", "green.png");
    await btn("Clear filters").click();
    await expect(img).toHaveAttribute("alt", "navy.png");
    await expect(canvas.locator("canvas").first()).toBeVisible();
    await page.keyboard.press("p");
    await click(0.3, 0.3);
    await click(0.7, 0.4);
    await click(0.4, 0.7);
    await page.keyboard.press("Enter");
    const newState = await saved(9);
    expect(newState.boxes).toHaveLength(2);
    expect(newState.review).toBe("unreviewed");
    expect(newState.canRedo).toBe(false);
    await drag(0.5, 0.35, 0.5, 0.2);
    expect((await saved(10)).boxes[1]?.geometry.points).toHaveLength(4);
    await page.keyboard.down("Alt");
    await click(0.5, 0.2);
    await page.keyboard.up("Alt");
    expect((await saved(11)).boxes[1]?.geometry.points).toHaveLength(3);
    // The server commits the edit, but the browser never receives the response.
    await page.route(
      "**/editor?image=*",
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await page.getByLabel("Review status").selectOption("changes");
    await expect(page.getByRole("alert")).toContainText("Unsaved changes");
    await btn("Retry save").click();
    expect((await saved(12)).review).toBe("changes");
    await btn("Undo").click();
    expect((await saved(13)).review).toBe("unreviewed");
    expect(errors).toEqual([]);
  });
}
