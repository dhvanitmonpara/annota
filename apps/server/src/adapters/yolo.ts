import { parse, stringify } from "yaml";
import { posix } from "node:path";
import {
  className,
  classOrder,
  check,
  matcher,
  readSplitLists,
  rect,
  stem,
  type Adapter,
  type Write,
} from "./common.js";
import type { Split } from "../database/schema.js";

export function yamlManifest(names: string[], splits: Split[], write: Write) {
  const paths = Object.fromEntries(
    splits.map((s) => [s === "valid" ? "val" : s, "./" + s + "/images"]),
  );
  write("data.yaml", stringify({ ...paths, nc: names.length, names }));
}
function yamlNames(content: string) {
  const config = parse(content, { maxAliasCount: 0, schema: "core" });
  const raw = config?.names;
  check(raw && typeof raw === "object", "Expected names in YOLO YAML");
  const names = Array.isArray(raw)
    ? raw
    : Object.keys(raw).map((_, i) => raw[i]);
  check(
    config.nc == null || config.nc === names.length,
    "YOLO class count mismatch",
  );
  return names.map(className);
}
export const yolo: Adapter = {
  decode(samples, files) {
    readSplitLists(samples, files, "yolo");
    const orders: string[][] = [];
    for (const [path, data] of files) {
      if (/\.ya?ml$/i.test(path)) orders.push(yamlNames(data));
      else if (
        !/(^|\/)labels\//i.test(path) &&
        /^(?:_?classes\.txt|obj\.names)$/i.test(posix.basename(path))
      )
        orders.push(data.trim().split(/\r?\n/).map(className));
      else continue;
      files.delete(path);
    }
    const names = orders[0];
    check(
      names && names.length,
      "YOLO requires a data.yaml names list or classes.txt",
    );
    check(
      orders.every((a) => JSON.stringify(a) === JSON.stringify(names)),
      "Conflicting YOLO class lists",
    );
    const find = matcher(samples);
    for (const [path, data] of files) {
      if (!/\.txt$/i.test(path)) continue;
      const sample = find(path);
      for (const [i, line] of data.split(/\r?\n/).entries()) {
        if (!line.trim()) continue;
        const source = path + " line " + (i + 1);
        const parts = line.trim().split(/\s+/);
        check(
          parts.length === 5 &&
            parts.every((n) =>
              /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(n),
            ),
          "Expected five YOLO detection fields in " +
            source +
            ". Segmentation, confidence and rotated boxes are unsupported.",
        );
        const [id, x, y, w, h] = parts.map(Number) as [
          number,
          number,
          number,
          number,
          number,
        ];
        const name = names[id];
        check(Number.isInteger(id) && name, "Unknown YOLO class in " + source);
        sample.objects.push({
          name,
          geometry: rect(x - w / 2, y - h / 2, w, h, source),
        });
      }
      files.delete(path);
    }
    return classOrder(names);
  },
  encode(images, names, split, write) {
    const ids = new Map(names.map((n, i) => [n, i]));
    for (const { name, sample } of images) {
      const lines = sample.objects.map(({ name, geometry: g }) =>
        [
          ids.get(name),
          g.x + g.width / 2,
          g.y + g.height / 2,
          g.width,
          g.height,
        ].join(" "),
      );
      write(
        split + "/labels/" + stem(name) + ".txt",
        lines.length ? lines.join("\n") + "\n" : "",
      );
    }
  },
};
