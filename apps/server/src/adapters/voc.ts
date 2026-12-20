import { XMLBuilder, XMLParser, XMLValidator } from "fast-xml-parser";
import { posix } from "node:path";
import { z } from "zod";
import {
  check,
  className,
  classOrder,
  matcher,
  readSplitLists,
  rect,
  stem,
  verifySize,
  type Adapter,
} from "./common.js";
const integer = z.string().regex(/^\d+$/).transform(Number);
const scalar = z
  .string()
  .regex(/^[+-]?\d+(\.\d+)?$/)
  .transform(Number);
const object = z
  .object({
    name: z.string(),
    bndbox: z
      .object({ xmin: scalar, ymin: scalar, xmax: scalar, ymax: scalar })
      .strict(),
    pose: z.string().optional(),
    truncated: integer.optional(),
    difficult: integer.optional(),
    occluded: integer.optional(),
  })
  .strict();
const document = z.object({
  annotation: z.object({
    filename: z.string().min(1),
    size: z.object({ width: integer, height: integer }),
    object: z.array(object).default([]),
    segmented: integer.optional(),
  }),
});
export const voc: Adapter = {
  decode(samples, files) {
    readSplitLists(samples, files, "voc");
    const find = matcher(samples),
      names = new Set<string>();
    const parser = new XMLParser({
      parseTagValue: false,
      isArray: (_, path) => path === "annotation.object",
    });
    let count = 0;
    for (const [path, content] of files) {
      if (!/\.xml$/i.test(path)) continue;
      check(
        !/<!DOCTYPE|<!ENTITY/i.test(content) &&
          XMLValidator.validate(content) === true,
        "Unsafe or malformed XML in " + path,
      );
      const parsed = document.safeParse(parser.parse(content));
      check(
        parsed.success,
        "Invalid VOC XML or unsupported object attributes in " + path,
      );
      const a = parsed.data.annotation;
      check(!a.segmented, "VOC segmentation is unsupported in " + path);
      const s = find(path, a.filename);
      verifySize(s, a.size.width, a.size.height);
      for (const o of a.object) {
        check(
          !o.difficult &&
            !o.occluded &&
            !o.truncated &&
            (!o.pose || o.pose.toLowerCase() === "unspecified"),
          "Unsupported VOC object flags in " + path,
        );
        const name = className(o.name);
        names.add(name);
        const { xmin, ymin, xmax, ymax } = o.bndbox;
        const x = xmin === 0 ? 0 : xmin - 1,
          y = ymin === 0 ? 0 : ymin - 1;
        s.objects.push({
          name,
          geometry: rect(
            x / s.width,
            y / s.height,
            (xmax - x) / s.width,
            (ymax - y) / s.height,
            path,
          ),
        });
      }
      files.delete(path);
      count++;
    }
    check(count, "No Pascal VOC XML found");
    return classOrder([...names]);
  },
  encode(images, names, split, write) {
    const builder = new XMLBuilder({ format: true });
    for (const { name, sample: s } of images) {
      const objects = s.objects.map(({ name, geometry: g }) => ({
        name,
        pose: "Unspecified",
        truncated: 0,
        difficult: 0,
        bndbox: {
          xmin: Math.floor(g.x * s.width + 1e-9) + 1,
          ymin: Math.floor(g.y * s.height + 1e-9) + 1,
          xmax: Math.ceil((g.x + g.width) * s.width - 1e-9),
          ymax: Math.ceil((g.y + g.height) * s.height - 1e-9),
        },
      }));
      write(
        split + "/" + stem(name) + ".xml",
        builder.build({
          annotation: {
            folder: split,
            filename: posix.basename(name),
            size: { width: s.width, height: s.height, depth: 3 },
            segmented: 0,
            object: objects,
          },
        }),
      );
    }
  },
};
