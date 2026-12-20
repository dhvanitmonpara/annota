import { it, expect } from "vitest";
import { adapters } from "./index.js";
import type { Sample } from "./common.js";
function sample(path: string): Sample {
  return { path, width: 100, height: 80, split: null, objects: [] };
}
it("matches YOLO image lists without depending on ZIP order", () => {
  const images = [sample("images/a.png"), sample("images/b.png")];
  const names = adapters.yolo.decode(
    images,
    new Map([
      ["labels/a.txt", "1 .5 .5 .2 .2"],
      ["data.yaml", "names: {0: dog, 1: cat}"],
      ["train.txt", "./images/b.png"],
      ["val.txt", "images/a.png"],
    ]),
  );
  expect(names).toEqual(["dog", "cat"]);
  expect(images.map((i) => i.split)).toEqual(["valid", "train"]);
  expect(images[0]?.objects[0]?.name).toBe("cat");
});
it("loads VOC ImageSets and rejects conflicting memberships", () => {
  const a = sample("VOC/JPEGImages/frame.jpg");
  const xml =
    "<annotation><filename>frame.jpg</filename><size><width>100</width><height>80</height></size></annotation>";
  adapters.voc.decode(
    [a],
    new Map([
      ["VOC/ImageSets/Main/test.txt", "frame"],
      ["VOC/Annotations/frame.xml", xml],
    ]),
  );
  expect(a.split).toBe("test");
  expect(() =>
    adapters.voc.decode(
      [a],
      new Map([
        ["VOC/ImageSets/Main/train.txt", "frame"],
        ["VOC/Annotations/frame.xml", xml],
      ]),
    ),
  ).toThrow(/Conflicting split/);
});
