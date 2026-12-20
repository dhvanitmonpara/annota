import { it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readdir, mkdir, writeFile, stat } from "node:fs/promises";
import { assetPath } from "./services/imports.js";
import { exportPath } from "./services/datasetExport.js";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { buffer } from "node:stream/consumers";
import { ZipFile } from "yazl";
import { fromBufferPromise } from "yauzl";
import sharp from "sharp";
import { buildApp } from "./app.js";
import type {
  GalleryPage,
  EditorState,
  Format,
  ExportJob,
} from "./database/schema.js";
import { partition } from "./services/datasetExport.js";

let app: ReturnType<typeof buildApp>, root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "exchange-"));
  app = buildApp(root);
});
afterEach(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
});
async function project() {
  return (
    "/api/projects/" +
    (
      await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { name: randomUUID() },
      })
    ).json().id
  );
}
const picture = (background = "green") =>
  sharp({ create: { width: 100, height: 80, channels: 3, background } })
    .png()
    .toBuffer();
async function archive(files: Record<string, Buffer | string>) {
  const zip = new ZipFile();
  const data = buffer(zip.outputStream);
  for (const [name, content] of Object.entries(files))
    zip.addBuffer(Buffer.from(content), name);
  zip.end();
  return data;
}
async function unpack(bytes: Buffer) {
  const zip = await fromBufferPromise(bytes);
  const files = new Map<string, Buffer>();
  try {
    for await (const e of zip.eachEntry())
      files.set(e.fileName, await buffer(await zip.openReadStreamPromise(e)));
  } finally {
    zip.close();
  }
  return files;
}
const send = (p: string, format: Format, payload: Buffer) =>
  app.inject({
    method: "POST",
    url: p + "/datasets?name=data.zip&format=" + format,
    payload,
    headers: { "content-type": "application/octet-stream" },
  });
const list = async (p: string) =>
  (await app.inject(p + "/images")).json<GalleryPage>();
const read = async (p: string, image: string) =>
  (await app.inject(p + "/editor?image=" + image)).json<EditorState>();
const generate = (p: string, format: Format, options = {}) =>
  app.inject({
    method: "POST",
    url: p + "/exports",
    payload: { format, ...options },
  });
const coco = {
  images: [{ id: 99, file_name: "frame.png", width: 100, height: 80 }],
  categories: [{ id: 7, name: "Red & Blue" }],
  annotations: [
    { id: 38, image_id: 99, category_id: 7, bbox: [10, 20, 40, 40] },
  ],
};
const voc =
  "<annotation><filename>frame.png</filename><size><width>100</width><height>80</height></size><object><name>Red &amp; Blue</name><bndbox><xmin>11</xmin><ymin>21</ymin><xmax>50</xmax><ymax>60</ymax></bndbox></object></annotation>";
const fixtures: Record<Format, Record<string, string>> = {
  yolo: {
    "data.yaml": "nc: 1\nnames: ['Red & Blue']",
    "valid/labels/frame.txt": "0 0.3 0.5 0.4 0.5",
  },
  coco: { "valid/_annotations.coco.json": JSON.stringify(coco) },
  voc: { "valid/frame.xml": voc },
};
it("guards deletion, isolates projects and retries interrupted cleanup on restart", async () => {
  const p = await project(),
    q = await project();
  const source = await archive({
    ...fixtures.yolo,
    "valid/images/frame.png": await picture(),
  });
  for (const target of [p, q])
    expect((await send(target, "yolo", source)).statusCode).toBe(200);
  const image = (await list(p)).items[0];
  const other = (await list(q)).items[0];
  const job = (await generate(p, "coco")).json<ExportJob>();
  const change = (method: "PATCH" | "DELETE", name: string) =>
    app.inject({ method, url: p, payload: { name } });
  expect((await change("PATCH", " ")).statusCode).toBe(400);
  expect((await change("PATCH", "  New  ")).json().name).toBe("New");
  expect((await change("DELETE", "Old")).statusCode).toBe(409);
  expect((await read(p, image.id)).boxes).toHaveLength(1);
  const thumbnail = assetPath(root, image.id, "thumbnail");
  await rm(thumbnail);
  await mkdir(thumbnail);
  expect((await change("DELETE", "New")).json()).toEqual({ cleaned: false });
  expect((await app.inject(p + "/images")).statusCode).toBe(404);
  for (const path of [
    assetPath(root, image.id, "original"),
    exportPath(root, job.id),
  ])
    await expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });
  await app.close();
  await rm(thumbnail, { recursive: true });
  await writeFile(thumbnail, "retry");
  app = buildApp(root);
  await app.ready();
  await expect(stat(thumbnail)).rejects.toMatchObject({ code: "ENOENT" });
  expect((await read(q, other.id)).boxes).toHaveLength(1);
  expect(
    (await stat(assetPath(root, other.id, "original"))).size,
  ).toBeGreaterThan(0);
  expect((await change("DELETE", "New")).statusCode).toBe(409);
});

it.each(["yolo", "coco", "voc"] as const)(
  "imports an independent %s fixture and round trips a detection ZIP",
  async (format) => {
    const p = await project(),
      q = await project();
    const raw = await picture();
    const input = await archive({
      ...fixtures[format],
      "valid/images/frame.png": raw,
      "train/empty.png": await picture("pink"),
    });
    const res = await send(p, format, input);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      added: 2,
      annotations: 1,
      classes: 1,
      unannotated: 1,
    });
    const before = await list(p);
    const first = before.items.find((i) => i.filename === "frame.png")!;
    expect(first.split).toBe("valid");
    const job = await generate(p, format);
    expect(job.statusCode, job.body).toBe(200);
    const { id, summary } = job.json<ExportJob>();
    expect(summary?.splits).toEqual({ train: 1, valid: 1, test: 0 });
    const saved = await app.inject(p + "/exports/" + id);
    expect(saved.headers["content-type"]).toContain("application/zip");
    expect((await app.inject(q + "/exports/" + id)).statusCode).toBe(404);
    const contents = await unpack(saved.rawPayload);
    expect(
      contents
        .get(format === "yolo" ? "valid/images/frame.png" : "valid/frame.png")
        ?.equals(raw),
    ).toBe(true);
    if (format === "yolo") {
      expect(contents.get("data.yaml")?.toString()).toContain("Red & Blue");
      expect(
        contents
          .get("valid/labels/frame.txt")
          ?.toString()
          .trim()
          .split(" ")
          .map(Number),
      ).toEqual([0, 0.3, 0.5, 0.4, 0.5]);
    } else if (format === "coco") {
      const data = JSON.parse(
        contents.get("valid/_annotations.coco.json")!.toString(),
      );
      expect(data.annotations[0].bbox).toEqual([10, 20, 40, 40]);
      expect(data.categories[0].name).toEqual("Red & Blue");
    } else
      expect(contents.get("valid/frame.xml")?.toString()).toContain(
        "<xmin>11</xmin>",
      );
    const imported = await send(q, format, saved.rawPayload);
    expect(imported.statusCode, imported.body).toBe(200);
    for (const project of [p, q]) {
      const image = (await list(project)).items.find(
        (i) => i.filename === "frame.png",
      )!;
      const state = await read(project, image.id);
      expect(state.labels[0]?.name).toBe("Red & Blue");
      expect(state.boxes[0]?.classId).toBe(state.labels[0]?.id);
      const g = state.boxes[0]!.geometry;
      expect(g.x).toBeCloseTo(0.1);
      expect(g.y).toBeCloseTo(0.25);
      expect(g.width).toBeCloseTo(0.4);
      expect(g.height).toBeCloseTo(0.5);
    }
    expect((await list(p)).items).toEqual(before.items);
    expect((await send(p, format, input)).statusCode).toBe(422);
    expect((await list(p)).items).toEqual(before.items);
  },
);
it("rejects malformed and unsupported geometry without importing partial files", async () => {
  const p = await project(),
    raw = await picture();
  for (const [format, metadata] of [
    ["yolo", { "data.yaml": "names: [plant]", "frame.txt": "0 0 1 0 0 1 1" }],
    ["yolo", { "classes.txt": "plant", "frame.txt": "2 0.4 0.4 1 1" }],
    [
      "coco",
      {
        "a.json": JSON.stringify({
          ...coco,
          annotations: [
            { ...coco.annotations[0], segmentation: [[0, 0, 1, 0, 1, 1]] },
          ],
        }),
      },
    ],
    ["voc", { "frame.xml": voc.replace("100", "999") }],
    ["voc", { "frame.xml": "<!DOCTYPE xml>" + voc }],
  ] as const) {
    const result = await send(
      p,
      format,
      await archive({ "frame.png": raw, ...metadata }),
    );
    expect(result.statusCode, result.body).toBe(422);
    expect(await list(p)).toEqual({ labels: [], items: [], total: 0 });
  }
  expect(
    (await readdir(join(root, "original"), { recursive: true })).filter(
      (name) => name.includes("/"),
    ),
  ).toHaveLength(0);
});
it("reuses an unedited image by hash, validates percentages and requires polygon opt-in", async () => {
  const p = await project(),
    raw = await picture();
  await app.inject({
    url: p + "/images?name=frame.png",
    method: "POST",
    payload: raw,
    headers: { "content-type": "application/octet-stream" },
  });
  const id = (await list(p)).items[0]!.id;
  const created = (
    await app.inject({
      url: p + "/editor",
      method: "PUT",
      payload: {
        revision: 0,
        classRevision: 0,
        action: { type: "create", name: "red & blue", color: "#123456" },
      },
    })
  ).json<EditorState>();
  const result = await send(
    p,
    "coco",
    await archive({ "valid/frame.png": raw, ...fixtures.coco }),
  );
  expect(result.json()).toMatchObject({ added: 0, reused: 1 });
  const state = await read(p, id);
  expect(state.labels).toHaveLength(1);
  expect(state.labels[0]?.id).toBe(created.labels[0]?.id);
  const box = state.boxes[0]!;
  const points = [
    { x: 0.1, y: 0.25 },
    { x: 0.5, y: 0.25 },
    { x: 0.5, y: 0.75 },
  ];
  const edit = await app.inject({
    url: p + "/editor?image=" + id,
    method: "PUT",
    payload: {
      revision: state.revision,
      classRevision: state.classRevision,
      action: {
        type: "boxes",
        boxes: [{ ...box, geometry: { ...box.geometry, points } }],
      },
    },
  });
  expect(edit.statusCode).toBe(200);
  expect((await generate(p, "yolo")).statusCode).toBe(422);
  expect(
    (await generate(p, "yolo", { ratios: { train: 3, valid: 7, test: 10 } }))
      .statusCode,
  ).toBe(400);
  expect(
    (
      await generate(p, "yolo", {
        convertPolygons: true,
        ratios: { train: 0, valid: 0, test: 100 },
      })
    ).json().summary,
  ).toMatchObject({ converted: 1, splits: { test: 1 } });
  expect((await read(p, id)).boxes[0]?.geometry.points).toEqual(points);
  expect(partition(11, { train: 80, valid: 10, test: 10 })).toEqual({
    train: 9,
    valid: 1,
    test: 1,
  });
});
it("retains duplicate basenames and applies EXIF orientation in exported copies", async () => {
  const p = await project();
  for (const color of ["orange", "purple"]) {
    const payload = await sharp({
      create: { width: 300, height: 500, channels: 3, background: color },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    await app.inject({
      method: "POST",
      url: p + "/images?name=frame.jpg",
      payload,
      headers: { "content-type": "application/octet-stream" },
    });
  }
  const job = (await generate(p, "coco")).json<ExportJob>();
  const zip = await unpack(
    (await app.inject(p + "/exports/" + job.id)).rawPayload,
  );
  const names = Array.from(zip.keys()).filter((n) => n.endsWith("/frame.jpg"));
  expect(names).toHaveLength(2);
  for (const name of names)
    expect(await sharp(zip.get(name)!).metadata()).toMatchObject({
      width: 500,
      height: 300,
    });
  const files = (await list(p)).items;
  expect(files[0]?.filename).toBe("frame.jpg");
  await rm(join(root, "original", files[0]!.id.slice(0, 2), files[0]!.id));
  expect((await generate(p, "coco")).statusCode).toBe(422);
  expect(
    (await readdir(join(root, "exports"))).filter((n) => n.endsWith(".part")),
  ).toEqual([]);
});
