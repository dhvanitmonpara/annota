import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { polygon, validPolygon } from "../polygon.js";
import { timeline, forgetClass } from "./history.js";
import {
  annotations,
  classes,
  images,
  projects,
  reviews,
  type EditorState,
} from "../database/schema.js";
import type { Db } from "../database/open.js";

const unit = z.number().min(0).max(1);
const geometry = z
  .strictObject({
    x: unit,
    y: unit,
    width: unit.positive(),
    height: unit.positive(),
    points: z
      .array(z.strictObject({ x: unit, y: unit }))
      .max(10000)
      .refine(validPolygon)
      .optional(),
  })
  .refine((g) => g.x + g.width <= 1 + 1e-12 && g.y + g.height <= 1 + 1e-12)
  .transform((g) => (g.points ? polygon(g.points) : g));
const label = {
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\x00-\x1f]+$/),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
};
export const editSchema = z.strictObject({
  mutationId: z.uuid().optional(),
  revision: z.int().nonnegative(),
  classRevision: z.int().nonnegative(),
  action: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("undo") }),
    z.strictObject({ type: z.literal("redo") }),
    z.strictObject({ type: z.literal("review"), review: z.enum(reviews) }),
    z.strictObject({ type: z.literal("create"), ...label }),
    z.strictObject({ type: z.literal("edit"), id: z.uuid(), ...label }),
    z.strictObject({ type: z.literal("delete"), id: z.uuid() }),
    z.strictObject({
      type: z.literal("move"),
      id: z.uuid(),
      step: z.literal(-1).or(z.literal(1)),
    }),
    z.strictObject({
      type: z.literal("boxes"),
      boxes: z
        .array(z.strictObject({ id: z.uuid(), classId: z.uuid(), geometry }))
        .max(10000),
    }),
  ]),
});
export type Edit = z.infer<typeof editSchema>;
export class EditError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function editorService(db: Db, projectId: string, imageId?: string) {
  function read(): EditorState {
    const project = db
      .select({ classRevision: projects.classRevision })
      .from(projects)
      .where(eq(projects.id, projectId))
      .get();
    if (!project) throw new EditError(404, "Project not found");
    const image = imageId
      ? db
          .select({
            revision: images.revision,
            review: images.review,
            lastEdit: images.lastEdit,
          })
          .from(images)
          .where(and(eq(images.id, imageId), eq(images.projectId, projectId)))
          .get()
      : undefined;
    if (imageId && !image) throw new EditError(404, "Image not found");
    const labels = db
      .select({
        id: classes.id,
        name: classes.name,
        color: classes.color,
        count: db.$count(annotations, eq(annotations.classId, classes.id)),
      })
      .from(classes)
      .where(eq(classes.projectId, projectId))
      .orderBy(classes.position)
      .all();
    const boxes = imageId
      ? db
          .select({
            id: annotations.id,
            classId: annotations.classId,
            geometry: annotations.geometry,
          })
          .from(annotations)
          .where(eq(annotations.imageId, imageId))
          .orderBy(annotations.position)
          .all()
      : [];
    const stack = imageId ? timeline(db, imageId) : null;
    return {
      ...project,
      revision: image?.revision ?? 0,
      labels,
      boxes,
      review: image?.review ?? "unreviewed",
      lastEdit: image?.lastEdit ?? null,
      canUndo: stack?.available("undo") ?? false,
      canRedo: stack?.available("redo") ?? false,
    };
  }
  function change({ revision, classRevision, action, mutationId }: Edit) {
    const state = read();
    if (mutationId && mutationId === state.lastEdit) return state;
    if (state.revision !== revision || state.classRevision !== classRevision)
      throw new EditError(
        409,
        "Another tab changed this project. Reload the editor to see the latest version.",
      );
    const { labels } = state;
    if (
      action.type === "boxes" ||
      action.type === "review" ||
      action.type === "undo" ||
      action.type === "redo"
    ) {
      if (!imageId) throw new EditError(400, "Choose an image");
      const next = timeline(db, imageId).advance(
        state,
        action.type === "boxes"
          ? { boxes: action.boxes, review: "unreviewed" }
          : action.type === "review"
            ? { boxes: state.boxes, review: action.review }
            : action.type,
      );
      if (!next) throw new EditError(409, "No more history for this image");
      const allowed = new Set(labels.map((l) => l.id));
      if (
        next.boxes.some((b) => !allowed.has(b.classId)) ||
        new Set(next.boxes.map((b) => b.id)).size !== next.boxes.length
      )
        throw new EditError(400, "Invalid class or duplicate annotation ID");
      if (action.type !== "review") {
        db.delete(annotations).where(eq(annotations.imageId, imageId)).run();
        for (let i = 0; i < next.boxes.length; i += 100) {
          const batch = next.boxes
            .slice(i, i + 100)
            .map((b, j) => ({ ...b, imageId, position: i + j }));
          const result = db
            .insert(annotations)
            .values(batch)
            .onConflictDoNothing()
            .run();
          if (result.changes !== batch.length)
            throw new EditError(409, "Annotation ID belongs to another image");
        }
      }
      db.update(images)
        .set({
          revision: revision + 1,
          review: next.review,
          lastEdit: mutationId ?? null,
        })
        .where(eq(images.id, imageId))
        .run();
    } else {
      if (
        "name" in action &&
        labels.some(
          (l) =>
            l.name.toLowerCase() === action.name.toLowerCase() &&
            (action.type === "create" || action.id !== l.id),
        )
      )
        throw new EditError(409, "That class name already exists");
      if (action.type === "create") {
        db.insert(classes)
          .values({
            projectId,
            id: randomUUID(),
            position: labels.length,
            name: action.name,
            color: action.color,
          })
          .run();
      } else {
        const i = labels.findIndex((l) => l.id === action.id);
        const current = labels[i];
        if (!current) throw new EditError(404, "Class not found");
        const where = eq(classes.id, current.id);
        if (action.type === "delete") {
          if (current.count)
            throw new EditError(
              409,
              "Reassign or remove the boxes using this class first",
            );
          forgetClass(db, projectId, current.id);
          db.delete(classes).where(where).run();
          db.update(classes)
            .set({ position: sql`${classes.position}-1` })
            .where(
              and(
                eq(classes.projectId, projectId),
                sql`${classes.position} > ${i}`,
              ),
            )
            .run();
        } else if (action.type === "edit") {
          db.update(classes)
            .set({ name: action.name, color: action.color })
            .where(where)
            .run();
        } else {
          const other = labels[i + action.step];
          if (!other) throw new EditError(400, "Invalid class position");
          db.update(classes)
            .set({ position: i })
            .where(eq(classes.id, other.id))
            .run();
          db.update(classes)
            .set({ position: i + action.step })
            .where(where)
            .run();
        }
      }
      db.update(projects)
        .set({ classRevision: classRevision + 1 })
        .where(eq(projects.id, projectId))
        .run();
    }
    return read();
  }
  return {
    load: () => db.transaction(read),
    save: (edit: Edit) =>
      db.transaction(() => change(edit), { behavior: "immediate" }),
  };
}
