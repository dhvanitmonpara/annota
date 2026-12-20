import { posix } from "node:path";
import type { Geometry, Split } from "../database/schema.js";

export type Detection = { name: string; geometry: Geometry };
export type Sample = {
  path: string;
  width: number;
  height: number;
  split: Split | null;
  objects: Detection[];
};
export type FileSet = Map<string, string>;
export type Output = { name: string; sample: Sample };
export type Write = (path: string, data: string) => void;
export interface Adapter {
  decode(samples: Sample[], files: FileSet): string[];
  encode(images: Output[], names: string[], split: Split, write: Write): void;
}
export class DatasetError extends Error {}
export function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new DatasetError(reason);
}
export function className(value: unknown) {
  check(
    typeof value === "string" &&
      value.trim().length > 0 &&
      value.trim().length <= 80 &&
      !/[\x00-\x1f]/.test(value),
    "Invalid class name",
  );
  return value.trim();
}
export function splitOf(path: string): Split | null {
  const parts = path.toLowerCase().split("/").slice(0, -1).reverse();
  for (const part of parts) {
    if (["valid", "val", "validation", "val2017", "val2014"].includes(part))
      return "valid";
    if (["train", "train2017", "train2014"].includes(part)) return "train";
    if (["test", "test2017", "test2014"].includes(part)) return "test";
  }
  return null;
}
export function rect(
  x: number,
  y: number,
  width: number,
  height: number,
  source: string,
): Geometry {
  const epsilon = 1e-6;
  check(
    [x, y, width, height].every(Number.isFinite) &&
      x >= -epsilon &&
      y >= -epsilon &&
      width > 0 &&
      height > 0 &&
      x + width <= 1 + epsilon &&
      y + height <= 1 + epsilon &&
      x < 1 &&
      y < 1,
    "Invalid or out-of-bounds box in " + source,
  );
  x = Math.max(x, 0);
  y = Math.max(y, 0);
  return {
    x,
    y,
    width: Math.min(width, 1 - x),
    height: Math.min(height, 1 - y),
  };
}
export function stem(name: string) {
  return name.replace(/\.[^/.]+$/, "");
}
function canonical(path: string) {
  return stem(posix.normalize(path))
    .split("/")
    .filter(
      (p) =>
        !["images", "labels", "jpegimages", "annotations", "."].includes(
          p.toLowerCase(),
        ),
    )
    .join("/");
}
// Resolve the full relative path first. Only fall back to unique filenames.
export function matcher(samples: Sample[]) {
  const byKey = new Map<string, Sample[]>();
  for (const s of samples) {
    for (const k of new Set([
      s.path,
      canonical(s.path),
      posix.basename(s.path),
      stem(posix.basename(s.path)),
    ])) {
      const values = byKey.get(k) ?? [];
      values.push(s);
      byKey.set(k, values);
    }
  }
  const seen = new Set<Sample>();
  return (source: string, filename?: string) => {
    const ref = filename?.replaceAll("\\", "/").replace(/^\.\//, "");
    const candidates = ref
      ? [
          posix.join(posix.dirname(source), ref),
          ref,
          canonical(source),
          posix.basename(ref),
        ]
      : [canonical(source), stem(posix.basename(source))];
    const split = splitOf(source);
    for (const k of candidates) {
      const list = byKey
        .get(k)
        ?.filter(
          (s) =>
            (!split || !s.split || s.split === split) &&
            (!ref || posix.basename(s.path) === posix.basename(ref)),
        );
      if (!list?.length) continue;
      check(list.length === 1, "Ambiguous image reference in " + source);
      const s = list[0]!;
      check(!seen.has(s), "Multiple annotation files for " + s.path);
      seen.add(s);
      s.split ??= split;
      return s;
    }
    throw new DatasetError(
      "Missing image for " + (ref ?? source) + " in " + source,
    );
  };
}
// A split list references archive members only, never paths on the host.
export function readSplitLists(
  samples: Sample[],
  files: FileSet,
  format: "voc" | "yolo",
) {
  const find = matcher(samples);
  for (const [path, content] of files) {
    const key = posix.basename(path).toLowerCase();
    if (!/^(train|test|val|valid|validation)\.txt$/.test(key)) continue;
    if (
      format === "voc"
        ? !/(^|\/)ImageSets\/Main\//i.test(path)
        : /(^|\/)labels\//i.test(path) ||
          !/\.(png|jpe?g|webp)\s*$/i.test(content)
    )
      continue;
    const split = splitOf(stem(key) + "/list")!;
    for (const line of content.split(/\r?\n/)) {
      const ref = line.trim();
      if (!ref) continue;
      const s = format === "voc" ? find(ref + ".xml") : find(path, ref);
      check(
        !s.split || s.split === split,
        "Conflicting split in " + path + " for " + ref,
      );
      s.split = split;
    }
    files.delete(path);
  }
}
export function verifySize(s: Sample, w: number, h: number) {
  check(
    w === s.width && h === s.height,
    "Annotation dimensions disagree with " + s.path,
  );
}
export function classOrder(names: string[]) {
  const unique = new Set(names.map((n) => n.toLowerCase()));
  check(
    names.length === unique.size,
    "Duplicate class names, including case variants",
  );
  return names;
}
