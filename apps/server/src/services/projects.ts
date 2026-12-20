import { randomUUID } from "node:crypto";
import { and, desc, eq, getTableColumns } from "drizzle-orm";
import {
  projects,
  images,
  exportJobs,
  pendingCleanup,
} from "../database/schema.js";
import { unlink } from "node:fs/promises";
import { assetPath } from "./imports.js";
import { exportPath } from "./datasetExport.js";
import type { Db } from "../database/open.js";

export function projectService(db: Db) {
  return {
    rename: (id: string, name: string) =>
      db
        .update(projects)
        .set({ name })
        .where(eq(projects.id, id))
        .returning()
        .get(),
    remove: (id: string, name: string) =>
      db.transaction((tx) => {
        const match = and(eq(projects.id, id), eq(projects.name, name));
        if (!tx.select().from(projects).where(match).get()) return;
        const owned = eq(images.projectId, id);
        const job = {
          id,
          imageIds: tx
            .select({ id: images.id })
            .from(images)
            .where(owned)
            .all()
            .map((row) => row.id),
          exportIds: tx
            .select({ id: exportJobs.id })
            .from(exportJobs)
            .where(eq(exportJobs.projectId, id))
            .all()
            .map((row) => row.id),
        };
        tx.insert(pendingCleanup).values(job).run();
        // Remove annotations via images before the restricted class references.
        tx.delete(images).where(owned).run();
        tx.delete(projects).where(match).run();
        return job;
      }),
    list: () =>
      db
        .select({
          ...getTableColumns(projects),
          imageCount: db.$count(images, eq(images.projectId, projects.id)),
        })
        .from(projects)
        .orderBy(desc(projects.createdAt), desc(projects.id))
        .all(),
    create: (name: string) => ({
      ...db
        .insert(projects)
        .values({ id: randomUUID(), name, createdAt: Date.now() })
        .returning()
        .get(),
      imageCount: 0,
    }),
  };
}

export async function cleanFiles(
  db: Db,
  root: string,
  job: typeof pendingCleanup.$inferSelect,
) {
  const paths = job.imageIds.flatMap((id) => [
    assetPath(root, id, "original"),
    assetPath(root, id, "thumbnail"),
  ]);
  for (const id of job.exportIds) {
    const zip = exportPath(root, id);
    paths.push(zip, zip + ".part");
  }
  let complete = true;
  for (let i = 0; i < paths.length; i += 32) {
    await Promise.all(
      paths.slice(i, i + 32).map((path) =>
        unlink(path).catch((err: NodeJS.ErrnoException) => {
          if (err.code !== "ENOENT") complete = false;
        }),
      ),
    );
  }
  if (complete)
    db.delete(pendingCleanup).where(eq(pendingCleanup.id, job.id)).run();
  return complete;
}
