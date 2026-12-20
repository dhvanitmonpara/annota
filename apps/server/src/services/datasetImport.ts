import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join, posix } from "node:path";
import type { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { crc32 } from "node:zlib";
import { openPromise } from "yauzl";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../database/open.js";
import {
  images,
  classes,
  imports,
  annotations,
  projects,
  type Format,
} from "../database/schema.js";
import { adapters } from "../adapters/index.js";
import {
  check,
  DatasetError,
  splitOf,
  type Sample,
} from "../adapters/common.js";
import {
  stage,
  prepareImage,
  assetPath,
  archiveLimit,
  imageLimit,
} from "./imports.js";

type Candidate = Sample & {
  id: string;
  hash: string;
  format: string;
  bytes: number;
  existing: boolean;
};
const palette = [
  "#a68bff",
  "#39d6ad",
  "#ff9464",
  "#66bcff",
  "#ff709e",
  "#facc5c",
];

export async function importDataset(
  db: Db,
  root: string,
  projectId: string,
  format: Format,
  source: string,
  input: Readable,
) {
  const previous = new Map(
    db
      .select({
        hash: images.hash,
        id: images.id,
        width: images.width,
        height: images.height,
        format: images.format,
      })
      .from(images)
      .where(eq(images.projectId, projectId))
      .all()
      .map((i) => [i.hash, i]),
  );
  const temp = await mkdtemp(join(root, "dataset-"));
  const archive = join(temp, "archive.zip");
  const cleanup: string[] = [];
  const samples: Candidate[] = [];
  const files = new Map<string, string>();
  const ignored: string[] = [];
  const hashes = new Set<string>();
  const paths = new Set<string>();
  let committed = false;
  try {
    await stage(input, archive, archiveLimit);
    const zip = await openPromise(archive, {
      autoClose: false,
      strictFileNames: true,
    }).catch(() => {
      throw new DatasetError("Unable to open dataset ZIP");
    });
    let expanded = 0,
      metadata = 0;
    try {
      check(zip.entryCount <= 50000, "ZIP exceeds 50,000 entries");
      for await (const entry of zip.eachEntry()) {
        const path = entry.fileName.replace(/^\.\//, "");
        if (path.endsWith("/")) continue;
        expanded += entry.uncompressedSize;
        check(expanded <= 20 * 1024 ** 3, "ZIP exceeds 20 GiB expanded");
        check(
          !entry.isEncrypted() &&
            entry.uncompressedSize <= imageLimit &&
            path.length <= 2048 &&
            !/[\x00-\x1f]/.test(path) &&
            !paths.has(path) &&
            ((entry.externalFileAttributes >>> 16) & 0xf000) !== 0xa000,
          "Unsafe, duplicate, encrypted or oversized entry " +
            path.slice(0, 100),
        );
        paths.add(path);
        if (
          !/(^|\/)labels\//i.test(path)&&/(^|\/)(__MACOSX\/|\.DS_Store$|README(?:\.roboflow|\.dataset)?\.(?:md|txt)$)/i.test(
            path,
          )
        ) {
          ignored.push(path);
          continue;
        }
        if (!/\.(png|webp|jpe?g)$/i.test(path)) {
          check(
            /\.(xml|json|txt|names|ya?ml)$/i.test(path),
            "Unsupported dataset entry " + path,
          );
          metadata += entry.uncompressedSize;
          check(
            metadata <= 128 * 1024 ** 2,
            "Annotation metadata exceeds 128 MiB",
          );
          const data = await buffer(await zip.openReadStreamPromise(entry));
          check(
            crc32(data) === entry.crc32,
            "ZIP checksum mismatch for " + path,
          );
          files.set(
            path,
            new TextDecoder("utf-8", { fatal: true }).decode(data),
          );
          continue;
        }
        const id = randomUUID(),
          staged = join(temp, id);
        const { hash, bytes } = await stage(
          await zip.openReadStreamPromise(entry),
          staged,
          imageLimit,
          entry.crc32,
        );
        check(
          !hashes.has(hash),
          "Repeated image content in dataset: " +
            path +
            ". Remove duplicates to avoid conflicting labels or splits.",
        );
        hashes.add(hash);
        const known = previous.get(hash);
        const original = assetPath(root, id, "original"),
          thumb = assetPath(root, id, "thumbnail");
        if (!known) cleanup.push(original, thumb);
        const info =
          known ??
          (await prepareImage(staged, original, thumb).catch(() => {
            throw new DatasetError(
              "Cannot decode " + path + " or write its thumbnail",
            );
          }));
        if (known) await rm(staged);
        samples.push({
          path,
          id: known?.id ?? id,
          hash,
          bytes,
          existing: !!known,
          width: info.width,
          height: info.height,
          format: info.format,
          split: splitOf(path),
          objects: [],
        });
      }
    } finally {
      zip.close();
    }
    check(samples.length, "No supported images in dataset ZIP");
    let names: string[];
    try {
      names = adapters[format].decode(samples, files);
    } catch (err) {
      if (err instanceof DatasetError) throw err;
      throw new DatasetError(
        "Malformed " +
          format.toUpperCase() +
          " annotation file. Check the selected format and syntax.",
      );
    }
    check(
      !files.size,
      "Unrecognized or mixed annotation files, starting with " +
        files.keys().next().value,
    );
    const result = commitDataset(
      db,
      projectId,
      source,
      samples,
      names,
      ignored,
    );
    committed = true;
    return result;
  } finally {
    if (!committed)
      for (let i = 0; i < cleanup.length; i += 32)
        await Promise.all(
          cleanup.slice(i, i + 32).map((file) => rm(file, { force: true })),
        );
    await rm(temp, { recursive: true, force: true });
  }
}
function commitDataset(
  db: Db,
  projectId: string,
  source: string,
  samples: Candidate[],
  names: string[],
  ignored: string[],
) {
  return db.transaction(
    () => {
      const importId = randomUUID();
      const labels = db
        .select()
        .from(classes)
        .where(eq(classes.projectId, projectId))
        .orderBy(classes.position)
        .all();
      const mapped = new Map(labels.map((c) => [c.name.toLowerCase(), c.id]));
      const existingCount = mapped.size;
      for (const name of names) {
        const key = name.toLowerCase();
        if (mapped.has(key)) continue;
        const id = randomUUID(),
          position = mapped.size;
        db.insert(classes)
          .values({
            id,
            name,
            projectId,
            position,
            color: palette[position % palette.length]!,
          })
          .run();
        mapped.set(key, id);
      }
      if (existingCount !== mapped.size)
        db.update(projects)
          .set({ classRevision: sql`${projects.classRevision}+1` })
          .where(eq(projects.id, projectId))
          .run();
      const duplicates = samples.filter((s) => s.existing).length;
      const added = samples.length - duplicates;
      db.insert(imports)
        .values({
          id: importId,
          projectId,
          createdAt: Date.now(),
          source,
          report: {
            added,
            duplicates,
            skipped: ignored.length,
            issues: ignored.slice(0, 10),
          },
        })
        .run();
      let objectCount = 0;
      for (const s of samples) {
        check(
          s.objects.length <= 10000,
          "Over 10,000 annotations for " + s.path,
        );
        if (s.existing) {
          const row = db.select().from(images).where(eq(images.id, s.id)).get();
          check(
            row &&
              row.revision === 0 &&
              row.review === "unreviewed" &&
              !db
                .select({ id: annotations.id })
                .from(annotations)
                .where(eq(annotations.imageId, s.id))
                .get(),
            "Image already has annotations or edit history: " +
              s.path +
              ". Import into a new project to keep both versions.",
          );
          check(
            !row.split || !s.split || row.split === s.split,
            "Conflicting split for " + s.path,
          );
          db.update(images)
            .set({ revision: 1, split: s.split ?? row.split })
            .where(eq(images.id, s.id))
            .run();
        } else {
          db.insert(images)
            .values({
              id: s.id,
              projectId,
              importId,
              filename: posix.basename(s.path),
              sourcePath: s.path,
              hash: s.hash,
              width: s.width,
              height: s.height,
              bytes: s.bytes,
              format: s.format,
              split: s.split,
            })
            .run();
        }
        for (let i = 0; i < s.objects.length; i += 100)
          db.insert(annotations)
            .values(
              s.objects
                .slice(i, i + 100)
                .map(({ name, geometry }, j) => ({
                  id: randomUUID(),
                  imageId: s.id,
                  classId: mapped.get(name.toLowerCase())!,
                  geometry,
                  position: i + j,
                })),
            )
            .run();
        objectCount += s.objects.length;
      }
      return {
        added,
        reused: duplicates,
        annotations: objectCount,
        classes: names.length,
        unannotated: samples.filter((s) => !s.objects.length).length,
        ignored: ignored.length,
      };
    },
    { behavior: "immediate" },
  );
}
