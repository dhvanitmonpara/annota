import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../database/open.js";
import { editorService, editSchema, EditError } from "../services/editor.js";

export function editorRoutes(app: FastifyInstance, db: Db) {
  app.route<{ Params: { project: string } }>({
    url: "/api/projects/:project/editor",
    method: ["GET", "PUT"],
    bodyLimit: 4 * 1024 * 1024,
    async handler(req, reply) {
      const query = z
        .strictObject({ image: z.uuid().optional() })
        .safeParse(req.query);
      if (!query.success)
        return reply.code(400).send({ message: "Invalid image" });
      const service = editorService(db, req.params.project, query.data.image);
      try {
        if (req.method === "GET") return service.load();
        const parsed = editSchema.safeParse(req.body);
        if (!parsed.success)
          return reply
            .code(400)
            .send({ message: "Invalid class or box geometry" });
        return service.save(parsed.data);
      } catch (error) {
        if (error instanceof EditError)
          return reply.code(error.status).send({ message: error.message });
        throw error;
      }
    },
  });
}
