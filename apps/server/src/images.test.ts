import { expect, it } from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import sharp from "sharp";
import { ZipFile } from "yazl";
import { buildApp } from "./app.js";
import type { GalleryPage } from "./database/schema.js";

function picture(background: string) {
  return sharp({
    create: { width: 520, height: 300, channels: 3, background },
  });
}
async function zip(entries: Record<string, Buffer>) {
  const file = new ZipFile();
  const data = buffer(file.outputStream);
  for (const [name, bytes] of Object.entries(entries))
    file.addBuffer(bytes, name);
  file.end();
  return data;
}

it("streams images, handles duplicate races, rotates thumbnails and pages independent projects after restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "gallery-"));
  let app = buildApp(root);
  try {
    async function project(name: string) {
      const res = await app.inject({
        url: "/api/projects",
        method: "POST",
        payload: { name },
      });
      return "/api/projects/" + res.json().id + "/images";
    }
    const base = await project("A"),
      second = await project("B");
    const send = async (name: string, payload: Buffer, url = base) =>
      app.inject({
        url: url + "?name=" + encodeURIComponent(name),
        method: "POST",
        payload,
        headers: { "content-type": "application/octet-stream" },
      });
    const jpeg = await picture("red")
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const pair = await Promise.all([send("ü.JPG", jpeg), send("ü.JPG", jpeg)]);
    expect(pair.map((r) => r.json().added).sort()).toEqual([0, 1]);
    expect(pair.map((r) => r.json().duplicates).sort()).toEqual([0, 1]);
    expect((await send("ü.JPG", jpeg, second)).json().added).toBe(1);
    const archive = await zip({
      "train/images/a.png": await picture("blue").png().toBuffer(),
      "train/images/b.webp": await picture("green").webp().toBuffer(),
      "valid/images/ü.JPG": jpeg,
      "bad.jpg": Buffer.from("bad"),
      "train/labels/a.txt": Buffer.from("annotation"),
    });
    const imported = await send("data.zip", archive);
    expect(imported.json()).toMatchObject({
      added: 2,
      duplicates: 1,
      skipped: 2,
    });
    expect(imported.json().issues.join(" ")).toContain("labels/a.txt");
    const page = async (query = "") =>
      (await app.inject(base + query)).json<GalleryPage>();
    const before = await page();
    expect(before.total).toBe(3);
    const first = before.items[0]!;
    expect(first).toMatchObject({ width: 300, height: 520, filename: "ü.JPG" });
    const path = "/" + first.id;
    expect(
      (await app.inject(base + path + "/original")).rawPayload.equals(jpeg),
    ).toBe(true);
    const thumb = await app.inject(base + path + "/thumbnail");
    expect(thumb.headers["cache-control"]).toContain("immutable");
    expect(await sharp(thumb.rawPayload).metadata()).toMatchObject({
      height: 256,
      width: 148,
      format: "webp",
    });
    expect((await app.inject(second + path + "/thumbnail")).statusCode).toBe(
      404,
    );
    expect((await app.inject(base + "?limit=500")).statusCode).toBe(400);
    expect((await page("?offset=1&limit=1")).items).toEqual([before.items[1]]);
    expect(before.items[1]?.sourcePath).toBe("train/images/a.png");
    expect((await send("bad.zip", Buffer.from("bad"))).json().skipped).toBe(1);
    const unsafe = await zip({
      "aa/a.png": await picture("purple").png().toBuffer(),
    });
    for (
      let i = unsafe.indexOf("aa/a.png");
      i >= 0;
      i = unsafe.indexOf("aa/a.png")
    )
      unsafe.write("../a.png", i);
    expect((await send("unsafe.zip", unsafe)).json().skipped).toBe(1);
    expect((await readdir(root)).some((f) => f.startsWith("upload-"))).toBe(
      false,
    );
    await app.close();
    app = buildApp(root);
    expect(await page()).toEqual(before);
    expect((await app.inject("/api/projects")).json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "A", imageCount: 3 }),
        expect.objectContaining({ name: "B", imageCount: 1 }),
      ]),
    );
    expect(
      (await app.inject(base + path + "/original")).rawPayload.equals(jpeg),
    ).toBe(true);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
