import { it, expect } from "vitest";
import {
  mkdtemp,
  rm,
  mkdir,
  readFile,
  writeFile,
  copyFile,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { buildApp } from "./app.js";
import type { EditorState, GalleryPage } from "./database/schema.js";
import type { Edit } from "./services/editor.js";

it("upgrades an existing gallery without changing image identities", async () => {
  const dir = await mkdtemp(join(tmpdir(), "upgrade-"));
  try {
    const previous = join(dir, "previous");
    await mkdir(join(previous, "meta"), { recursive: true });
    const source = fileURLToPath(new URL("../migrations/", import.meta.url));
    const journal = JSON.parse(
      await readFile(join(source, "meta/_journal.json"), "utf8"),
    );
    journal.entries = journal.entries.slice(0, 2);
    await writeFile(
      join(previous, "meta/_journal.json"),
      JSON.stringify(journal),
    );
    for (const entry of journal.entries)
      await copyFile(
        join(source, entry.tag + ".sql"),
        join(previous, entry.tag + ".sql"),
      );
    const old = new Database(join(dir, "annota.sqlite"));
    const id = randomUUID();
    try {
      migrate(drizzle(old), { migrationsFolder: previous });
      old.exec(
        "INSERT INTO projects VALUES ('p','Existing',1); INSERT INTO dataset_imports VALUES ('i','p','photo.jpg',1,NULL);",
      );
      old
        .prepare(
          "INSERT INTO images VALUES (1,?,'p','i','photo.jpg','photo.jpg','hash','jpeg',640,480,123)",
        )
        .run(id);
    } finally {
      old.close();
    }
    const app = buildApp(dir);
    try {
      expect(
        (await app.inject("/api/projects/p/images")).json().items[0].id,
      ).toBe(id);
      expect(
        (await app.inject("/api/projects/p/editor?image=" + id)).json(),
      ).toEqual({
        labels: [],
        boxes: [],
        revision: 0,
        classRevision: 0,
        review: "unreviewed",
        lastEdit: null,
        canUndo: false,
        canRedo: false,
      });
    } finally {
      await app.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("saves normalized boxes with stable class IDs, prevents lost updates and protects used classes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "editor-"));
  let app = buildApp(dir);
  try {
    async function project(name: string) {
      const { id } = (
        await app.inject({
          url: "/api/projects",
          method: "POST",
          payload: { name },
        })
      ).json();
      return "/api/projects/" + id;
    }
    const p = await project("A"),
      q = await project("B");
    async function photo(color: string) {
      const payload = await sharp({
        create: { width: 100, height: 50, background: color, channels: 3 },
      })
        .png()
        .toBuffer();
      await app.inject({
        url: p + "/images?name=pic.png",
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        payload,
      });
      return (await app.inject(p + "/images")).json<GalleryPage>().items.at(-1)!
        .id;
    }
    const image = await photo("blue"),
      other = await photo("red");
    const url = p + "/editor?image=" + image;
    async function read() {
      return (await app.inject(url)).json<EditorState>();
    }
    async function put(
      s: EditorState,
      action: Edit["action"],
      status = 200,
      where = url,
    ) {
      const res = await app.inject({
        url: where,
        method: "PUT",
        payload: {
          revision: s.revision,
          classRevision: s.classRevision,
          action,
        },
      });
      expect(res.statusCode, res.body).toBe(status);
      return res.json<EditorState>();
    }
    const create = { type: "create", name: "Plant", color: "#00aa11" } as const;
    const empty = await read();
    const foreign = (await put(empty, create, 200, q + "/editor")).labels[0]!;
    const initial = await put(empty, create);
    const plant = initial.labels[0]!;
    expect((await app.inject(q + "/editor?image=" + image)).statusCode).toBe(
      404,
    );
    await put(initial, { ...create, name: "plant" }, 409);
    const box = {
      id: randomUUID(),
      classId: plant.id,
      geometry: { x: 0.25, y: 0.2, width: 0.25, height: 0.6 },
    };
    await put(
      initial,
      { type: "boxes", boxes: [{ ...box, classId: foreign.id }] },
      400,
    );
    await put(
      initial,
      {
        type: "boxes",
        boxes: [{ ...box, geometry: { ...box.geometry, width: 0.8 } }],
      },
      400,
    );
    const saved = await put(initial, { type: "boxes", boxes: [box] });
    expect(saved.labels[0]?.count).toBe(1);
    await put(initial, { type: "boxes", boxes: [] }, 409);
    await put(saved, { type: "delete", id: plant.id }, 409);
    const second = p + "/editor?image=" + other;
    await put(
      (await app.inject(second)).json(),
      { type: "boxes", boxes: [box] },
      409,
      second,
    );
    expect((await app.inject(second)).json().revision).toBe(0);
    const changed = await put(saved, {
      type: "edit",
      id: plant.id,
      name: "Seedling",
      color: "#9988FF",
    });
    const more = await put(changed, { ...create, name: "Tree" });
    const ordered = await put(more, { type: "move", id: plant.id, step: 1 });
    expect(ordered.labels[1]).toMatchObject({
      id: plant.id,
      name: "Seedling",
      count: 1,
    });
    await app.close();
    app = buildApp(dir);
    expect(await read()).toEqual(ordered);
    expect(ordered.boxes).toEqual([box]);
    await put(
      ordered,
      {
        type: "boxes",
        boxes: [
          {
            ...box,
            geometry: {
              ...box.geometry,
              points: [
                { x: 0, y: 0 },
                { x: 1, y: 0 },
                { x: 0.5, y: 0 },
              ],
            },
          },
        ],
      },
      400,
    );
    const outlined = await put(ordered, {
      type: "boxes",
      boxes: [
        {
          ...box,
          geometry: {
            ...box.geometry,
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 0.5, y: 1 },
            ],
          },
        },
      ],
    });
    expect(outlined.boxes[0]?.geometry).toMatchObject({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });
    const reviewed = await put(outlined, {
      type: "review",
      review: "approved",
    });
    const filtered = async (query: string) =>
      (await app.inject(p + "/images?" + query)).json<GalleryPage>();
    expect(
      (await filtered("review=approved&status=annotated&classId=" + plant.id))
        .items[0],
    ).toMatchObject({ id: image, review: "approved", annotationCount: 1 });
    expect(
      (await filtered("status=unannotated")).items.map((item) => item.id),
    ).toEqual([other]);
    expect((await filtered("classId=" + foreign.id)).total).toBe(0);
    const reverted = await put(reviewed, { type: "undo" });
    await app.close();
    app = buildApp(dir);
    expect(await read()).toEqual(reverted);
    const again = await put(reverted, { type: "redo" });
    expect(again.review).toEqual("approved");
    const cleared = await put(again, { type: "boxes", boxes: [] });
    expect(
      (await put(cleared, { type: "delete", id: plant.id })).labels,
    ).toHaveLength(1);
    const after = await read();
    expect((await put(after, { type: "undo" })).boxes).toEqual([]);
    expect((await read()).canUndo).toBe(false);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
