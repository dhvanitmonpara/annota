import { createHash, randomUUID } from "node:crypto";
import { crc32 } from "node:zlib";
import { createWriteStream } from "node:fs";
import { mkdir, rename, mkdtemp, rm } from "node:fs/promises";
import { join, posix } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { openPromise } from "yauzl";
import type { Db } from "../database/open.js";
import { images, imports, type ImportReport } from "../database/schema.js";

const MiB = 1024 * 1024;
export const imageLimit = 64 * MiB;
export const archiveLimit = 2 * 1024 * MiB;
const maxEntries = 50000;
const maxExpanded = 20 * 1024 * MiB;

export function assetPath(
  root: string,
  id: string,
  kind: "original" | "thumbnail",
) {
  return join(root, kind, id.slice(0, 2), id);
}

class Invalid extends Error {}
export async function stage(
  input: Readable,
  path: string,
  limit: number,
  expectedCRC?: number,
) {
  const digest = createHash("sha256");
  let bytes = 0,
    checksum = 0;
  const verify = new Transform({
    transform(chunk: Buffer, _, done) {
      bytes += chunk.length;
      if (bytes > limit) return done(new Invalid("File exceeds size limit"));
      digest.update(chunk);
      if (expectedCRC !== undefined) checksum = crc32(chunk, checksum);
      done(null, chunk);
    },
  });
  await pipeline(input, verify, createWriteStream(path, { flags: "wx" }));
  if (expectedCRC !== undefined && checksum !== expectedCRC)
    throw new Invalid("ZIP checksum mismatch");
  return { hash: digest.digest("hex"), bytes };
}

export async function prepareImage(
  staged: string,
  original: string,
  thumbnail: string,
) {
  const decoder = sharp(staged, {
    limitInputPixels: 100_000_000,
    failOn: "warning",
  });
  const meta = await decoder.metadata();
  if (!["jpeg", "png", "webp"].includes(meta.format) || (meta.pages ?? 1) > 1)
    throw new Invalid("Unsupported format or animated image");
  const { width, height } = meta.autoOrient;
  await mkdir(join(original, ".."), { recursive: true });
  await mkdir(join(thumbnail, ".."), { recursive: true });
  await decoder
    .autoOrient()
    .resize(256, 256, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(thumbnail);
  await rename(staged, original);
  return { width, height, format: meta.format };
}
export async function importSource(
  db: Db,
  root: string,
  projectId: string,
  source: string,
  input: Readable,
) {
  const report: ImportReport = {
    added: 0,
    duplicates: 0,
    skipped: 0,
    issues: [],
  };
  const importId = randomUUID();
  db.insert(imports)
    .values({ id: importId, projectId, source, createdAt: Date.now() })
    .run();
  const temp = await mkdtemp(join(root, "upload-"));
  function skip(path: string, message: string) {
    report.skipped++;
    if (report.issues.length < 10)
      report.issues.push(path.slice(0, 256) + ": " + message);
  }
  async function ingest(
    path: string,
    read: () => Promise<Readable>,
    crc?: number,
  ) {
    if (!/\.(?:jpe?g|png|webp)$/i.test(path)) {
      skip(
        path,
        "Skipped by image import. Use Dataset ZIP to import annotations.",
      );
      return;
    }
    const id = randomUUID();
    const staged = join(temp, id);
    const original = assetPath(root, id, "original");
    const thumbnail = assetPath(root, id, "thumbnail");
    let saved = false;
    try {
      const { hash, bytes } = await stage(
        await read(),
        staged,
        imageLimit,
        crc,
      );
      if (
        db
          .select({ id: images.id })
          .from(images)
          .where(and(eq(images.projectId, projectId), eq(images.hash, hash)))
          .get()
      ) {
        report.duplicates++;
        return;
      }
      const { width, height, format } = await prepareImage(
        staged,
        original,
        thumbnail,
      );
      // The unique index resolves simultaneous uploads of identical bytes.
      const result = db
        .insert(images)
        .values({
          projectId,
          importId,
          id,
          filename: posix.basename(path),
          sourcePath: path,
          hash,
          bytes,
          width,
          height,
          format,
        })
        .onConflictDoNothing({ target: [images.projectId, images.hash] })
        .run();
      saved = result.changes === 1;
      if (saved) report.added++;
      else report.duplicates++;
    } catch (error) {
      skip(
        path,
        error instanceof Invalid
          ? error.message
          : "Unreadable image, pixel limit exceeded or local storage error",
      );
    } finally {
      if (!saved)
        await Promise.all(
          [staged, original, thumbnail].map((file) =>
            rm(file, { force: true }),
          ),
        );
    }
  }
  async function archive() {
    const path = join(temp, "archive.zip");
    await stage(input, path, archiveLimit);
    const zip = await openPromise(path, {
      autoClose: false,
      strictFileNames: true,
    });
    try {
      if (zip.entryCount > maxEntries)
        throw new Invalid("ZIP exceeds 50,000 entries");
      let expanded = 0,
        files = 0;
      for await (const entry of zip.eachEntry()) {
        const name = entry.fileName;
        if (name.endsWith("/")) continue;
        files++;
        expanded += entry.uncompressedSize;
        if (expanded > maxExpanded)
          throw new Invalid(
            "Stopped at 20 GiB expanded size. Remaining entries were not imported.",
          );
        if (
          entry.uncompressedSize > imageLimit ||
          entry.isEncrypted() ||
          name.length > 2048 ||
          name.includes("\0") ||
          ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000
        ) {
          skip(name, "Oversized, encrypted, invalid or symbolic-link entry");
          continue;
        }
        await ingest(name, () => zip.openReadStreamPromise(entry), entry.crc32);
      }
      if (!files) skip(source, "ZIP contains no files");
    } finally {
      zip.close();
    }
  }
  try {
    if (/\.zip$/i.test(source)) await archive();
    else await ingest(source, async () => input);
  } catch (error) {
    skip(
      source,
      error instanceof Invalid
        ? error.message
        : "Import interrupted. Check ZIP integrity, paths and disk space. Remaining files were not imported.",
    );
  } finally {
    await rm(temp, { force: true, recursive: true });
    db.update(imports).set({ report }).where(eq(imports.id, importId)).run();
  }
  return report;
}
