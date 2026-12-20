import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, eq, count, exists as hasRows, notExists } from "drizzle-orm";
import type { Db } from "../database/open.js";
import {
  images,
  projects,
  annotations,
  classes,
  reviews,
  type GalleryPage,
} from "../database/schema.js";
import {
  archiveLimit,
  imageLimit,
  assetPath,
  importSource,
} from "../services/imports.js";

const pagination = z.object({
  status: z.enum(["annotated", "unannotated"]).optional(),
  review: z.enum(reviews).optional(),
  classId: z.uuid().optional(),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(64),
});
const upload = z.object({
  name: z
    .string()
    .min(1)
    .max(2048)
    .regex(/^[^\0]+\.(?:zip|jpe?g|png|webp)$/i),
});
type Params = { project: string };
export function imageRoutes(app: FastifyInstance, db: Db, root: string) {
  const base = "/api/projects/:project/images";
  const exists = (id: string) =>
    db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, id))
      .get();
  const active = new Map<object, string>();
  app.addContentTypeParser("application/octet-stream", (_req, stream, done) =>
    done(null, stream),
  );
  app.post<{ Params: Params; Body: Readable }>(base, async (req, reply) => {
    const id = req.params.project;
    if (!exists(id))
      return reply.code(404).send({ message: "Project not found" });
    const query = upload.safeParse(req.query);
    if (
      !query.success ||
      req.headers["content-type"] !== "application/octet-stream"
    )
      return reply
        .code(400)
        .send({ message: "Expected JPG, PNG, WebP or ZIP" });
    const { name } = query.data;
    const size = Number(req.headers["content-length"]);
    const zip = /\.zip$/i.test(name);
    if (
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > (zip ? archiveLimit : imageLimit)
    )
      return reply.code(413).send({
        message: zip
          ? "ZIP must be nonempty and at most 2 GiB"
          : "Image must be nonempty and at most 64 MiB",
      });
    if (active.size >= 4)
      return reply
        .code(429)
        .send({ message: "Import busy. Try again shortly." });
    active.set(req, id);
    try {
      return await importSource(db, root, id, name, req.body);
    } finally {
      active.delete(req);
    }
  });
  app.get<{ Params: Params }>(base, async (req, reply) => {
    const id = req.params.project;
    if (!exists(id))
      return reply.code(404).send({ message: "Project not found" });
    const query = pagination.safeParse(req.query);
    if (!query.success)
      return reply.code(400).send({ message: "Invalid page" });
    const { offset, limit, status, review, classId } = query.data;
    const linked = eq(annotations.imageId, images.id);
    const any = db
      .select({ id: annotations.id })
      .from(annotations)
      .where(linked);
    const where = and(
      eq(images.projectId, id),
      review && eq(images.review, review),
      status === "annotated"
        ? hasRows(any)
        : status === "unannotated"
          ? notExists(any)
          : undefined,
      classId
        ? hasRows(
            db
              .select({ id: annotations.id })
              .from(annotations)
              .where(and(linked, eq(annotations.classId, classId))),
          )
        : undefined,
    );
    const total = db.select({ n: count() }).from(images).where(where).get()!.n;
    const { filename, sourcePath, format, width, height, bytes } = images;
    const items = db
      .select({
        id: images.id,
        annotationCount: db.$count(annotations, linked),
        review: images.review,
        split: images.split,
        filename,
        sourcePath,
        format,
        width,
        height,
        bytes,
      })
      .from(images)
      .where(where)
      .orderBy(images.sequence)
      .limit(limit)
      .offset(offset)
      .all();
    const labels = db
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(eq(classes.projectId, id))
      .orderBy(classes.position)
      .all();
    return { total, items, labels } satisfies GalleryPage;
  });
  app.get<{ Params: Params & { image: string; kind: string } }>(
    base + "/:image/:kind",
    async (req, reply) => {
      const { image, project, kind } = req.params;
      if (kind !== "original" && kind !== "thumbnail")
        return reply.code(404).send();
      const row = db
        .select({ format: images.format })
        .from(images)
        .where(and(eq(images.id, image), eq(images.projectId, project)))
        .get();
      if (!row) return reply.code(404).send();
      const path = assetPath(root, image, kind);
      const info = await stat(path).catch(() => null);
      if (!info)
        return reply
          .code(404)
          .send({ message: "File missing from local storage" });
      return reply
        .type(kind === "thumbnail" ? "image/webp" : "image/" + row.format)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "private, max-age=31536000, immutable")
        .header("Content-Length", info.size)
        .send(createReadStream(path));
    },
  );
  return (id: string) => [...active.values()].includes(id);
}
