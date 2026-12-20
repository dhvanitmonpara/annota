import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { Db } from "../database/open.js";
import { cleanFiles, projectService } from "../services/projects.js";
import { pendingCleanup } from "../database/schema.js";

const input = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\u0000-\u001f]+$/),
});
export function projectRoutes(
  app: FastifyInstance,
  db: Db,
  root: string,
  busy: (id: string) => boolean,
) {
  const service = projectService(db);
  app.addHook("onReady", async () => {
    for (const job of db.select().from(pendingCleanup).all()) {
      if (!(await cleanFiles(db, root, job)))
        console.warn("Project file cleanup still pending", job.id);
    }
  });
  const path = "/api/projects/:id";
  type Route = { Params: { id: string } };
  app.patch<Route>(path, async (req, reply) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: "Check the project name." });
    return (
      service.rename(req.params.id, parsed.data.name) ??
      reply.code(404).send({ message: "Project not found." })
    );
  });
  app.delete<Route>(path, async (req, reply) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: "Confirm the project name." });
    const { id } = req.params;
    if (busy(id))
      return reply
        .code(409)
        .send({ message: "Wait for the import or export to finish." });
    const job = service.remove(id, parsed.data.name);
    if (!job)
      return reply
        .code(409)
        .send({
          message: "Project changed or missing. Reload before retrying.",
        });
    return { cleaned: await cleanFiles(db, root, job) };
  });
  app.get("/api/projects", () => service.list());
  app.post("/api/projects", async (req, reply) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({
        message: "Enter a project name of 1–80 printable characters.",
      });
    return reply.code(201).send(service.create(parsed.data.name));
  });
}
