import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { history, images, type Snapshot } from "../database/schema.js";
import type { Db } from "../database/open.js";
export type Stack = "undo" | "redo";
export function timeline(db: Db, imageId: string) {
  const where = (side: Stack) =>
    and(eq(history.imageId, imageId), eq(history.stack, side));
  function available(side: Stack) {
    return !!db
      .select({ id: history.id })
      .from(history)
      .where(where(side))
      .get();
  }
  // Only called inside the same immediate transaction as the annotation write.
  function advance(current: Snapshot, next: Snapshot | Stack) {
    const direction = next === "undo" ? "redo" : "undo";
    let target: Snapshot;
    if (typeof next === "string") {
      const row = db
        .select()
        .from(history)
        .where(where(next))
        .orderBy(desc(history.id))
        .get();
      if (!row) return;
      db.delete(history).where(eq(history.id, row.id)).run();
      target = row.snapshot;
    } else {
      db.delete(history).where(where("redo")).run();
      target = next;
    }
    db.insert(history)
      .values({
        imageId,
        stack: direction,
        createdAt: Date.now(),
        snapshot: { boxes: current.boxes, review: current.review },
      })
      .run();
    const excess = db
      .select({ id: history.id })
      .from(history)
      .where(where(direction))
      .orderBy(desc(history.id))
      .offset(100)
      .limit(1)
      .get();
    if (excess)
      db.delete(history)
        .where(and(where(direction), sql`${history.id}<=${excess.id}`))
        .run();
    return target;
  }
  return { available, advance };
}

// Removed classes must never be recreated implicitly by undo.
export function forgetClass(db: Db, projectId: string, classId: string) {
  db.delete(history)
    .where(
      and(
        inArray(
          history.imageId,
          db
            .select({ id: images.id })
            .from(images)
            .where(eq(images.projectId, projectId)),
        ),
        sql`exists (select 1 from json_each(${history.snapshot}, '$.boxes') entry where json_extract(entry.value, '$.classId') = ${classId})`,
      ),
    )
    .run();
}
