import Fastify from "fastify";
import serveStatic from "@fastify/static";
import { openDatabase } from "./database/open.js";
import { projectRoutes } from "./routes/projects.js";
import { imageRoutes } from "./routes/images.js";
import { editorRoutes } from "./routes/editor.js";
import { datasetRoutes } from "./routes/datasets.js";
export function buildApp(dataDir: string, webRoot?: string) {
  const app = Fastify({ bodyLimit: 16384 });
  const db = openDatabase(dataDir);
  app.addHook("onClose", async () => {
    db.$client.close();
  });
  app.addHook("onRequest", async (req, reply) => {
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(req.hostname) ||
      (req.headers.origin && req.headers.origin !== "http://" + req.host)
    ) {
      return reply.code(403).send({ message: "Local requests only" });
    }
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
  });
  app.get("/api/health", () => ({ ok: true }));
  const importing = imageRoutes(app, db, dataDir);
  editorRoutes(app, db);
  const exchanging = datasetRoutes(app, db, dataDir);
  projectRoutes(app, db, dataDir, (id) => importing(id) || exchanging(id));
  if (webRoot) app.register(serveStatic, { root: webRoot });
  return app;
}
