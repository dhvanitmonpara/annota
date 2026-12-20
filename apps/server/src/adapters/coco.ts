import {
  check,
  className,
  classOrder,
  matcher,
  rect,
  verifySize,
  type Adapter,
} from "./common.js";
import { z } from "zod";
const id = z.int().nonnegative();
const schema = z.object({
  images: z.array(
    z.object({
      id,
      file_name: z.string().min(1),
      width: z.int().positive(),
      height: z.int().positive(),
    }),
  ),
  categories: z.array(z.object({ id, name: z.string() })),
  annotations: z.array(
    z.object({
      id,
      image_id: id,
      category_id: id,
      bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
      iscrowd: z.number().optional(),
      ignore: z.number().optional(),
      segmentation: z.unknown().optional(),
      keypoints: z.unknown().optional(),
    }),
  ),
});
export const coco: Adapter = {
  decode(samples, files) {
    const find = matcher(samples);
    const names = new Set<string>();
    let documents = 0;
    for (const [path, content] of files) {
      if (!/\.json$/i.test(path)) continue;
      const result = schema.safeParse(JSON.parse(content));
      check(result.success, "Invalid COCO detection data in " + path);
      const d = result.data;
      documents++;
      const categories = new Map(
        d.categories.map((c) => [c.id, className(c.name)]),
      );
      check(
        categories.size === d.categories.length,
        "Duplicate category ID in " + path,
      );
      classOrder([...categories.values()]).forEach((n) => names.add(n));
      const images = new Map(
        d.images.map((i) => {
          const sample = find(path, i.file_name);
          verifySize(sample, i.width, i.height);
          return [i.id, sample] as const;
        }),
      );
      check(images.size === d.images.length, "Duplicate image ID in " + path);
      const seen = new Set<number>();
      for (const a of d.annotations) {
        const s = images.get(a.image_id),
          name = categories.get(a.category_id);
        check(
          s && name && !seen.has(a.id),
          "Invalid category, image or repeated annotation ID in " + path,
        );
        seen.add(a.id);
        check(
          !a.iscrowd &&
            !a.ignore &&
            [a.segmentation, a.keypoints].every(
              (v) => v == null || (Array.isArray(v) && v.length === 0),
            ),
          "Unsupported COCO segmentation, keypoints or crowd/ignore regions in " +
            path +
            " annotation " +
            a.id,
        );
        const [x, y, w, h] = a.bbox;
        s.objects.push({
          name,
          geometry: rect(
            x / s.width,
            y / s.height,
            w / s.width,
            h / s.height,
            path,
          ),
        });
      }
      files.delete(path);
    }
    check(documents, "No COCO JSON found");
    return classOrder([...names]);
  },
  encode(samples, names, split, write) {
    const categories = names.map((name, i) => ({
      id: i + 1,
      name,
      supercategory: "object",
    }));
    const ids = new Map(categories.map((c) => [c.name, c.id]));
    const images = samples.map(({ name, sample: s }, i) => ({
      id: i + 1,
      file_name: name,
      width: s.width,
      height: s.height,
    }));
    let id = 0;
    const annotations = samples.flatMap(({ sample: s }, i) =>
      s.objects.map(({ name, geometry: g }) => {
        const bbox = [
          g.x * s.width,
          g.y * s.height,
          g.width * s.width,
          g.height * s.height,
        ];
        return {
          id: ++id,
          image_id: i + 1,
          category_id: ids.get(name),
          bbox,
          area: bbox[2]! * bbox[3]!,
          iscrowd: 0,
          segmentation: [],
        };
      }),
    );
    write(
      split + "/_annotations.coco.json",
      JSON.stringify({
        info: { description: "Annota detection dataset" },
        licenses: [],
        categories,
        images,
        annotations,
      }),
    );
  },
};
