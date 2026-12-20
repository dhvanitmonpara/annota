import { test, expect } from "@playwright/test";
import { ZipFile } from "yazl";
import { fromBufferPromise } from "yauzl";
import { buffer } from "node:stream/consumers";
import { readFile } from "node:fs/promises";
import sharp from "sharp";

export function exchangeTest() {
  test("imports annotated YOLO, downloads a COCO split and reopens its local archive", async ({
    page,
    request,
    baseURL,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === baseURL)
        return route.continue();
      errors.push(route.request().url());
      return route.abort();
    });
    const create = async (name: string) =>
      (await (await request.post("/api/projects", { data: { name } })).json())
        .id;
    const id = await create("Local exchange");
    const zip = new ZipFile();
    const bytes = buffer(zip.outputStream);
    zip.addBuffer(Buffer.from("names: [fruit]\nnc: 1"), "data.yaml");
    for (const color of ["green", "orange"]) {
      const image = await sharp({
        create: { width: 200, height: 150, channels: 3, background: color },
      })
        .jpeg()
        .toBuffer();
      zip.addBuffer(image, "train/images/" + color + ".jpg");
      zip.addBuffer(
        Buffer.from("0 0.5 0.5 0.2 0.4"),
        "train/labels/" + color + ".txt",
      );
    }
    zip.end();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const upload = async (data: Buffer, format: string) => {
      await button("Dataset ZIP").click();
      await page.getByLabel("Dataset format").selectOption(format);
      await page
        .getByLabel("Dataset archive")
        .setInputFiles({
          name: "labeled.zip",
          mimeType: "application/zip",
          buffer: data,
        });
      await button("Import dataset").click();
      await expect(page.getByText("Import complete")).toBeVisible();
      await button("Done").click();
      await expect(page.getByText("1 box", { exact: true })).toBeVisible();
      await expect(button("Use fruit")).toBeVisible();
    };
    await page.goto("/#" + id);
    await upload(await bytes, "yolo");
    await button("Export").click();
    await page.getByLabel("Dataset format").selectOption("coco");
    await page.getByLabel("Dataset splits").selectOption("custom");
    await page.getByLabel("Train %").fill("50");
    await expect(button("Create ZIP")).toBeDisabled();
    await page.getByLabel("Validation %").fill("50");
    await page.getByLabel("Test %").fill("0");
    await page.screenshot({ path: "test-results/exchange.png" });
    await button("Create ZIP").click();
    await expect(
      page.getByText(/Train 1 · Validation 1 · Test 0/),
    ).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download ZIP" }).click();
    const file = await download;
    const downloaded = await readFile(await file.path());
    const archive = await fromBufferPromise(downloaded);
    const paths: string[] = [];
    try {
      for await (const entry of archive.eachEntry()) paths.push(entry.fileName);
    } finally {
      archive.close();
    }
    expect(paths).toEqual(
      expect.arrayContaining([
        "train/_annotations.coco.json",
        "valid/_annotations.coco.json",
      ]),
    );
    await page.reload();
    await button("Export").click();
    await expect(page.getByText("Recent exports")).toBeVisible();
    await button("Close dataset dialog").click();
    const target = await create("Round trip");
    await page.goto("/#" + target);
    await page.reload();
    await upload(downloaded, "coco");
    expect(errors).toEqual([]);
  });
}
