import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import sharp from "sharp";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../database/open.js";
import {
  images,
  classes,
  annotations,
  exportJobs,
  formats,
  splits,
  type Split,
  type ExportSummary,
} from "../database/schema.js";
import { adapters } from "../adapters/index.js";
import {
  check,
  DatasetError,
  rect,
  stem,
  type Output,
} from "../adapters/common.js";
import { yamlManifest } from "../adapters/yolo.js";
import { assetPath } from "./imports.js";

const percent = z.int().min(0).max(100);
export const exportOptions = z.strictObject({
  format: z.enum(formats),
  convertPolygons: z.boolean().default(false),
  ratios: z
    .strictObject({ train: percent, valid: percent, test: percent })
    .refine((r) => r.train + r.valid + r.test === 100)
    .optional(),
});
type Options = z.infer<typeof exportOptions>;
export const exportPath = (root: string, id: string) =>
  join(root, "exports", id + ".zip");

// Distribute rounding remainders so every image is assigned exactly once.
export function partition(
  total: number,
  ratios: NonNullable<Options["ratios"]>,
) {
  const counts = { train: 0, valid: 0, test: 0 };
  let remaining = total;
  for (const split of splits) {
    counts[split] = Math.floor((total * ratios[split]) / 100);
    remaining -= counts[split];
  }
  const order = [...splits].sort(
    (a, b) => ((total * ratios[b]) % 100) - ((total * ratios[a]) % 100),
  );
  for (const key of order.slice(0, remaining)) counts[key]++;
  return counts;
}
type Item = Output & { id: string; bytes: number; format: string };
function snapshot(db: Db, projectId: string, options: Options) {
  const labels = db
    .select()
    .from(classes)
    .where(eq(classes.projectId, projectId))
    .orderBy(classes.position)
    .all();
  const byClass = new Map(labels.map((c) => [c.id, c.name]));
  const rows = db
    .select()
    .from(images)
    .where(eq(images.projectId, projectId))
    .orderBy(images.hash)
    .all();
  check(rows.length, "Add images before exporting");
  check(
    labels.length || options.format !== "yolo",
    "YOLO requires at least one class",
  );
  const summary: ExportSummary = {
    images: rows.length,
    annotations: 0,
    converted: 0,
    unannotated: 0,
    splits: { train: 0, valid: 0, test: 0 },
    warnings: [],
  };
  const groups: Record<Split, Item[]> = { train: [], valid: [], test: [] };
  const indexed = new Map<string, Item>();
  const counts = options.ratios ? partition(rows.length, options.ratios) : null;
  const paths = new Set<string>();
  let collisions = 0,
    oversize = 0,
    bytes = 0;
  for (const [i, r] of rows.entries()) {
    const split = counts
      ? i < counts.train
        ? "train"
        : i < counts.train + counts.valid
          ? "valid"
          : "test"
      : (r.split ?? "train");
    check(
      !/[\\/\x00-\x1f]/.test(r.filename) &&
        !!stem(r.filename) &&
        !/^[A-Za-z]:/.test(r.filename),
      "Unsafe export filename " + r.filename,
    );
    const key = split + "/" + stem(r.filename).toLowerCase();
    const name = paths.has(key) ? r.id + "/" + r.filename : r.filename;
    if (name !== r.filename) collisions++;
    paths.add(key);
    const item: Item = {
      name,
      id: r.id,
      bytes: r.bytes,
      format: r.format,
      sample: {
        path: r.sourcePath,
        split,
        width: r.width,
        height: r.height,
        objects: [],
      },
    };
    indexed.set(r.id, item);
    groups[split].push(item);
    summary.splits[split]++;
    if (r.width > 16384 || r.height > 16384 || r.bytes > 30000000) oversize++;
    bytes += r.bytes;
  }
  for (const a of db
    .select({
      classId: annotations.classId,
      imageId: annotations.imageId,
      geometry: sql<string>`json_set(json_remove(${annotations.geometry}, '$.points'), '$.polygon', json_type(${annotations.geometry}, '$.points') is not null)`,
    })
    .from(annotations)
    .innerJoin(images, eq(annotations.imageId, images.id))
    .where(eq(images.projectId, projectId))
    .orderBy(annotations.imageId, annotations.position)
    .all()) {
    const item = indexed.get(a.imageId),
      name = byClass.get(a.classId);
    check(item && name, "Missing image or class reference");
    const g = JSON.parse(a.geometry) as {
      x: number;
      y: number;
      width: number;
      height: number;
      polygon: number;
    };
    if (g.polygon) summary.converted++;
    item.sample.objects.push({
      name,
      geometry: rect(g.x, g.y, g.width, g.height, item.name),
    });
    summary.annotations++;
  }
  check(
    !summary.converted || options.convertPolygons,
    summary.converted +
      " polygon(s) cannot be represented by detection boxes without conversion. Enable enclosing boxes to proceed. Originals will stay unchanged.",
  );
  for (const item of indexed.values())
    if (!item.sample.objects.length) summary.unannotated++;
  if (collisions)
    summary.warnings.push(
      collisions + " filename collisions placed in separate subfolders.",
    );
  if (oversize)
    summary.warnings.push(
      oversize + " images may exceed Roboflow image limits.",
    );
  if (bytes > 8e9 || rows.length * 2 + 3 > 100000)
    summary.warnings.push(
      "This archive may exceed Roboflow ZIP upload limits.",
    );
  if (options.format === "voc")
    summary.warnings.push(
      "VOC uses whole-pixel bounds and lists only classes used by objects.",
    );
  return { summary, groups, names: labels.map((c) => c.name) };
}

async function writeArchive(
  root: string,
  id: string,
  options: Options,
  data: ReturnType<typeof snapshot>,
) {
  await mkdir(join(root, "exports"), { recursive: true });
  const path = exportPath(root, id),
    tmp = path + ".part";
  const zip = new ZipFile();
  const output = createWriteStream(tmp, { flags: "wx" });
  zip.on("error", (error) => output.destroy(error));
  const write = (name: string, text: string) =>
    zip.addBuffer(Buffer.from(text), name);
  const present = splits.filter((k) => data.groups[k].length);
  if (options.format === "yolo") yamlManifest(data.names, present, write);
  for (const split of present) {
    const group = data.groups[split];
    adapters[options.format].encode(group, data.names, split, write);
    for (const item of group) {
      const path = assetPath(root, item.id, "original");
      const target =
        split + (options.format === "yolo" ? "/images/" : "/") + item.name;
      zip.addReadStreamLazy(target, { compress: false }, (cb) => {
        // At most one original file is decoded or streamed at a time.
        async function open() {
          check(
            (await stat(path)).size === item.bytes,
            "Changed original: " + item.name,
          );
          const meta = await sharp(path).metadata();
          check(
            meta.autoOrient.width === item.sample.width &&
              meta.autoOrient.height === item.sample.height,
            "Image dimensions changed: " + item.name,
          );
          return meta.orientation && meta.orientation !== 1
            ? sharp(path).autoOrient().toFormat(meta.format)
            : createReadStream(path);
        }
        open().then(
          (stream) => {
            stream.on("error", (err: Error) => output.destroy(err));
            cb(null, stream);
          },
          () =>
            output.destroy(
              new DatasetError(
                "Cannot export missing or invalid original: " + item.name,
              ),
            ),
        );
      });
    }
  }
  try {
    const done = pipeline(zip.outputStream, output);
    zip.end();
    await done;
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

export async function exportDataset(
  db: Db,
  root: string,
  projectId: string,
  options: Options,
) {
  const id = randomUUID();
  db.insert(exportJobs)
    .values({
      id,
      projectId,
      format: options.format,
      status: "running",
      createdAt: Date.now(),
    })
    .run();
  try {
    const data = db.transaction(() => snapshot(db, projectId, options));
    await writeArchive(root, id, options, data);
    return db
      .update(exportJobs)
      .set({ summary: data.summary, status: "completed" })
      .where(eq(exportJobs.id, id))
      .returning()
      .get();
  } catch (err) {
    const error =
      err instanceof DatasetError
        ? err.message
        : "ZIP generation failed. Check file permissions and disk space.";
    db.update(exportJobs)
      .set({ status: "failed", error })
      .where(eq(exportJobs.id, id))
      .run();
    throw new DatasetError(error);
  }
}
