import { expect, test } from "@playwright/test";
import { buffer } from "node:stream/consumers";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ZipFile } from "yazl";
import sharp from "sharp";

export function datasetTest() {
  test("imports files, folders and ZIPs, navigates a virtual gallery and restores selection", async ({
    page,
    request,
    baseURL,
  }, info) => {
    const count = Number(process.env.GALLERY_SIZE || 145);
    test.setTimeout(30000 + count * 50);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === baseURL)
        return route.continue();
      errors.push(route.request().url());
      return route.abort();
    });
    const { id } = await (
      await request.post("/api/projects", { data: { name: "Field survey" } })
    ).json();
    await page.goto("/#" + id);
    await expect(page.getByText("No images yet")).toBeVisible();
    const image = (i: number) =>
      sharp({
        create: {
          width: 32,
          height: 20,
          channels: 3,
          background: { r: i % 256, g: Math.floor(i / 256), b: 180 },
        },
      });
    const first = await image(0).jpeg().toBuffer();
    const picker = () => page.getByLabel("Choose images or ZIP");
    const upload = { name: "first.JPG", mimeType: "image/jpeg", buffer: first };
    await picker().setInputFiles(upload);
    const status = page.getByRole("status");
    await expect(status).toContainText("1 added");
    const preview = page.getByRole("img", { name: "first.JPG" });
    await expect(preview).toBeVisible();
    await expect
      .poll(() =>
        preview.evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBe(32);
    await picker().setInputFiles([
      upload,
      {
        name: "broken.png",
        mimeType: "image/png",
        buffer: Buffer.from("corrupt"),
      },
    ]);
    await expect(status).toContainText("1 duplicate");
    await expect(status).toContainText("1 skipped");
    const folder = info.outputPath("photos");
    await mkdir(join(folder, "nested"), { recursive: true });
    await writeFile(
      join(folder, "nested", "sample.webp"),
      await image(2).webp().toBuffer(),
    );
    await page.getByLabel("Choose folder").setInputFiles(folder);
    await expect(status).toContainText("1 added");
    await page.getByLabel("Next image").click();
    await expect(page.locator("footer")).toContainText(
      "photos/nested/sample.webp",
    );
    const archive = new ZipFile();
    const bytes = buffer(archive.outputStream);
    for (let i = 1; i <= count; i++)
      archive.addBuffer(
        await image(i).png().toBuffer(),
        "train/im-" + i + ".png",
      );
    archive.addBuffer(Buffer.from("labels"), "train/labels.txt");
    archive.end();
    const started = Date.now();
    await picker().setInputFiles({
      name: "gallery.zip",
      mimeType: "application/zip",
      buffer: await bytes,
    });
    await expect(status).toContainText(count + " added", {
      timeout: 15000 + count * 40,
    });
    const imported = Date.now();
    await expect(status).toContainText("1 skipped");
    await page.getByText(/Skipped files/).click();
    await expect(page.getByText(/labels.txt/)).toBeVisible();
    await page.getByLabel("Dismiss report").click();
    await expect(
      page
        .getByRole("navigation")
        .getByRole("button", { name: "Field survey" }),
    ).toContainText((count + 2).toLocaleString("en-US"));
    const gallery = page.getByTestId("gallery");
    expect(await gallery.locator("button").count()).toBeLessThan(30);
    await gallery.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await gallery.getByText("im-" + count + ".png", { exact: true }).click();
    const jumped = Date.now();
    await expect(page.getByLabel("Next image")).toBeDisabled();
    await expect(page.locator("footer")).toContainText("im-" + count + ".png");
    console.log({
      count,
      importMs: imported - started,
      selectionMs: Date.now() - jumped,
      renderedRows: await gallery.locator("button").count(),
    });
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator("footer")).toContainText(
      "im-" + (count - 1) + ".png",
    );
    await page.reload();
    await expect(page.locator("footer")).toContainText(
      "im-" + (count - 1) + ".png",
    );
    await expect
      .poll(() =>
        gallery
          .locator("button[aria-current=true] img")
          .evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBe(32);
    await page.screenshot({ path: "test-results/gallery.png" });
    await gallery.evaluate((el) => (el.scrollTop = 62 * 74));
    await gallery.getByText("im-62.png", { exact: true }).click();
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("footer")).toContainText("im-63.png");
    await page.setViewportSize({ width: 375, height: 680 });
    await page.reload();
    await page.getByLabel("Toggle gallery").click();
    await gallery.getByText("im-62.png", { exact: true }).click();
    await expect(page.locator("footer")).toContainText("im-62.png");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    expect(errors).toEqual([]);
  });
}
