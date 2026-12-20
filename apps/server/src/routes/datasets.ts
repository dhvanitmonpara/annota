import type { FastifyInstance } from "fastify";
import { and, desc, eq } from "drizzle-orm";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import { z } from "zod";
import { projects, formats, exportJobs } from "../database/schema.js";
import type { Db } from "../database/open.js";
import { DatasetError } from "../adapters/common.js";
import { archiveLimit } from "../services/imports.js";
import { importDataset } from "../services/datasetImport.js";
import {
  exportDataset,
  exportOptions,
  exportPath,
} from "../services/datasetExport.js";

type Params = { project: string };
export function datasetRoutes(app: FastifyInstance, db: Db, root: string) {
  const base = "/api/projects/:project";
  const exists = (id: string) =>
    db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, id))
      .get();
  const busy = new Set<string>();
  app.post<{ Params: Params; Body: Readable }>(
    base + "/datasets",
    async (req, reply) => {
      const { project } = req.params;
      if (!exists(project))
        return reply.code(404).send({ message: "Project not found" });
      const query = z
        .strictObject({
          format: z.enum(formats),
          name: z
            .string()
            .max(512)
            .regex(/\.zip$/i),
        })
        .safeParse(req.query);
      const size = Number(req.headers["content-length"]);
      if (
        !query.success ||
        req.headers["content-type"] !== "application/octet-stream" ||
        !Number.isSafeInteger(size) ||
        size < 1 ||
        size > archiveLimit
      )
        return reply.code(400).send({
          message: "Choose a detection format and a ZIP up to 2 GiB.",
        });
      if (busy.has(project))
        return reply
          .code(409)
          .send({ message: "Dataset job already running." });
      busy.add(project);
      try {
        return await importDataset(
          db,
          root,
          project,
          query.data.format,
          query.data.name,
          req.body,
        );
      } catch (e) {
        return reply.code(422).send({
          message:
            e instanceof DatasetError
              ? e.message
              : "Cannot import this ZIP. Check file integrity, paths, storage and concurrent uploads.",
        });
      } finally {
        busy.delete(project);
      }
    },
  );
  app.post<{ Params: Params }>(base + "/exports", async (req, reply) => {
    const { project } = req.params;
    if (!exists(project))
      return reply.code(404).send({ message: "Project not found" });
    const options = exportOptions.safeParse(req.body);
    if (!options.success)
      return reply.code(400).send({
        message: "Choose a format and whole split percentages totaling 100.",
      });
    if (busy.has(project))
      return reply.code(409).send({ message: "Dataset job already running." });
    busy.add(project);
    try {
      return await exportDataset(db, root, project, options.data);
    } catch (e) {
      if (e instanceof DatasetError)
        return reply.code(422).send({ message: e.message });
      throw e;
    } finally {
      busy.delete(project);
    }
  });
  app.get<{ Params: Params }>(base + "/exports", async (req) =>
    db
      .select()
      .from(exportJobs)
      .where(eq(exportJobs.projectId, req.params.project))
      .orderBy(desc(exportJobs.createdAt))
      .limit(20)
      .all(),
  );
  app.get<{ Params: Params & { job: string } }>(
    base + "/exports/:job",
    async (req, reply) => {
      const job = db
        .select()
        .from(exportJobs)
        .where(
          and(
            eq(exportJobs.projectId, req.params.project),
            eq(exportJobs.id, req.params.job),
          ),
        )
        .get();
      if (!job || job.status !== "completed")
        return reply.code(404).send({ message: "Export not available" });
      const path = exportPath(root, job.id);
      const info = await stat(path).catch(() => null);
      if (!info)
        return reply
          .code(404)
          .send({ message: "ZIP missing from local storage" });
      return reply
        .type("application/zip")
        .header("Content-Length", info.size)
        .header(
          "Content-Disposition",
          'attachment; filename="annota-' + job.format + "-" + job.id + '.zip"',
        )
        .send(createReadStream(path));
    },
  );
  return (id: string) => busy.has(id);
}
