import { test, expect } from "@playwright/test";
import { createWriteStream, openAsBlob } from "node:fs";
import { pipeline } from "node:stream/promises";
import { randomBytes } from "node:crypto";
import { ZipFile } from "yazl";
import sharp from "sharp";

export function performanceTest(count: number) {
  test("full HD annotated dataset benchmark", async ({
    page,
    request,
    baseURL,
  }, info) => {
    test.setTimeout(120000 + count * 250);
    const zip = new ZipFile();
    const path = info.outputPath("hd.zip");
    const done = pipeline(zip.outputStream, createWriteStream(path));
    zip.addBuffer(Buffer.from("names: [object]\nnc: 1"), "data.yaml");
    for (let i = 0; i < count; i++) {
      zip.addReadStreamLazy(
        "train/images/" + i + ".jpg",
        { compress: false },
        (cb) => {
          const frame = sharp(randomBytes(480 * 270 * 3), {
            raw: { width: 480, height: 270, channels: 3 },
          })
            .resize(1920, 1080)
            .jpeg({ quality: 80 });
          cb(null, frame);
        },
      );
      zip.addBuffer(
        Buffer.from("0 0.5 0.5 0.25 0.25"),
        "train/labels/" + i + ".txt",
      );
    }
    zip.end();
    await done;
    const file = await openAsBlob(path, { type: "application/octet-stream" });
    const { id } = await (
      await request.post("/api/projects", { data: { name: "HD benchmark" } })
    ).json();
    const root = baseURL + "/api/projects/" + id;
    const start = Date.now();
    const response = await fetch(root + "/datasets?format=yolo&name=hd.zip", {
      method: "POST",
      body: file,
    });
    expect(await response.json()).toMatchObject({
      added: count,
      annotations: count,
    });
    const imported = Date.now();
    const external: string[] = [];
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === baseURL)
        return route.continue();
      external.push(route.request().url());
      return route.abort();
    });
    await page.goto("/#" + id);
    const gallery = page.getByTestId("gallery");
    await expect(page.getByText("1 box", { exact: true })).toBeVisible();
    await gallery.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const last = count - 1 + ".jpg";
    await gallery.getByText(last, { exact: true }).click();
    const preview = page.getByRole("img", { name: last, exact: true });
    await expect
      .poll(() =>
        preview.evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBe(1920);
    expect(await gallery.locator("button").count()).toBeLessThan(30);
    expect(external).toEqual([]);
    const exporting = Date.now();
    const job = await request.post(root + "/exports", {
      data: { format: "coco" },
      timeout: 120000,
    });
    expect(await job.json()).toMatchObject({
      status: "completed",
      summary: { images: count, annotations: count },
    });
    console.log({
      count,
      bytes: file.size,
      importMs: imported - start,
      browseMs: exporting - imported,
      exportMs: Date.now() - exporting,
    });
  });
}
