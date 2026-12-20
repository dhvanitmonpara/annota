import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const projects = sqliteTable(
  "projects",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    classRevision: integer("class_revision").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("projects_created").on(t.createdAt),
    check("project_name_length", sql`length(trim(${t.name})) between 1 and 80`),
  ],
);
export type Project = typeof projects.$inferSelect;

// Committed with project deletion so interrupted file cleanup can resume.
export const pendingCleanup = sqliteTable("pending_cleanup", {
  id: text().primaryKey(),
  imageIds: text("image_ids", { mode: "json" }).$type<string[]>().notNull(),
  exportIds: text("export_ids", { mode: "json" }).$type<string[]>().notNull(),
});

export type ImportReport = {
  added: number;
  duplicates: number;
  skipped: number;
  issues: string[];
};

export const imports = sqliteTable(
  "dataset_imports",
  {
    id: text().primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    source: text().notNull(),
    createdAt: integer("created_at").notNull(),
    report: text({ mode: "json" }).$type<ImportReport>(),
  },
  (t) => [index("imports_project").on(t.projectId, t.createdAt)],
);

export const reviews = ["unreviewed", "approved", "changes"] as const;
export type Review = (typeof reviews)[number];
export const splits = ["train", "valid", "test"] as const;
export type Split = (typeof splits)[number];
export const formats = ["yolo", "coco", "voc"] as const;
export type Format = (typeof formats)[number];
export type ExportSummary = {
  images: number;
  annotations: number;
  converted: number;
  unannotated: number;
  splits: Record<Split, number>;
  warnings: string[];
};
export const exportJobs = sqliteTable(
  "export_jobs",
  {
    id: text().primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    format: text({ enum: formats }).notNull(),
    status: text({ enum: ["running", "completed", "failed"] }).notNull(),
    summary: text({ mode: "json" }).$type<ExportSummary>(),
    error: text(),
  },
  (t) => [index("exports_project").on(t.projectId, t.createdAt)],
);
export type ExportJob = typeof exportJobs.$inferSelect;
export const images = sqliteTable(
  "images",
  {
    sequence: integer().primaryKey({ autoIncrement: true }),
    id: text().notNull().unique(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    importId: text("import_id")
      .notNull()
      .references(() => imports.id),
    filename: text().notNull(),
    sourcePath: text("source_path").notNull(),
    hash: text().notNull(),
    format: text().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    bytes: integer().notNull(),
    revision: integer().notNull().default(0),
    review: text({ enum: reviews }).notNull().default("unreviewed"),
    lastEdit: text("last_edit"),
    split: text({ enum: splits }),
  },
  (t) => [
    index("images_project_sequence").on(t.projectId, t.sequence),
    index("images_project_review").on(t.projectId, t.review, t.sequence),
    uniqueIndex("images_project_hash").on(t.projectId, t.hash),
    index("images_import").on(t.importId),
  ],
);
export type ImageInfo = Pick<
  typeof images.$inferSelect,
  | "id"
  | "filename"
  | "sourcePath"
  | "format"
  | "width"
  | "height"
  | "bytes"
  | "split"
> & { review: Review; annotationCount: number };
export type GalleryPage = {
  total: number;
  items: ImageInfo[];
  labels: { id: string; name: string }[];
};

export const classes = sqliteTable(
  "classes",
  {
    id: text().primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text().notNull(),
    color: text().notNull(),
    position: integer().notNull(),
  },
  (t) => [
    index("classes_project_position").on(t.projectId, t.position),
    uniqueIndex("classes_project_name").on(t.projectId, t.name),
  ],
);

export type Vertex = { x: number; y: number };
export type Geometry = {
  x: number;
  y: number;
  width: number;
  height: number;
  points?: Vertex[];
};
export const annotations = sqliteTable(
  "annotations",
  {
    id: text().primaryKey(),
    imageId: text("image_id")
      .notNull()
      .references(() => images.id, { onDelete: "cascade" }),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "restrict" }),
    geometry: text({ mode: "json" }).$type<Geometry>().notNull(),
    position: integer().notNull(),
  },
  (t) => [
    index("annotations_image_position").on(t.imageId, t.position),
    index("annotations_class").on(t.classId),
  ],
);

export type Box = Pick<
  typeof annotations.$inferSelect,
  "id" | "classId" | "geometry"
>;
export type Label = Pick<
  typeof classes.$inferSelect,
  "id" | "name" | "color"
> & { count: number };
export type EditorState = {
  review: Review;
  canUndo: boolean;
  canRedo: boolean;
  lastEdit: string | null;
  classRevision: number;
  revision: number;
  boxes: Box[];
  labels: Label[];
};

export type Snapshot = Pick<EditorState, "review" | "boxes">;
export const history = sqliteTable(
  "annotation_history",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    imageId: text("image_id")
      .notNull()
      .references(() => images.id, { onDelete: "cascade" }),
    stack: text({ enum: ["undo", "redo"] }).notNull(),
    snapshot: text({ mode: "json" }).$type<Snapshot>().notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("history_image_stack").on(t.imageId, t.stack, t.id)],
);
