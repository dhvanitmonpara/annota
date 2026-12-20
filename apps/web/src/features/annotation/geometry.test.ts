import { it, expect } from "vitest";
import {
  frame,
  fit,
  inverse,
  project,
  zoom,
  move,
  rectangle,
  resize,
  handles,
  hit,
  editVertex,
  polygon,
  validPolygon,
  vertexAt,
} from "./geometry";
it("hits concave outlines and clips polygon edits and group moves", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0.6, y: 0 },
    { x: 0.2, y: 0.2 },
    { x: 0, y: 0.6 },
  ];
  const box = { id: "p", classId: "c", geometry: polygon(points) };
  expect(validPolygon(points)).toBe(true);
  expect(validPolygon([...points, points[0]!])).toBe(false);
  expect(
    validPolygon([
      { x: 0, y: 0 },
      { x: 0.2, y: 0.2 },
      { x: 0.3, y: 0.3 },
    ]),
  ).toBe(false);
  expect(hit([box], { x: 0.1, y: 0.1 })).toBe(box);
  expect(hit([box], { x: 0.45, y: 0.45 })).toBeUndefined();
  const f = { x: 12, y: -19, width: 233, height: 111 };
  expect(vertexAt(points, project(points[2]!, f), f)).toBe(2);
  expect(editVertex(points, 1, { x: 5, y: -4 }).points?.[1]).toEqual({
    x: 1,
    y: 0,
  });
  expect(move([box], ["p"], { x: 2, y: 2 })[0]?.geometry.points?.[1]).toEqual({
    x: 1,
    y: 0.4,
  });
});
it("round trips normalized points across portrait, landscape, zoom, pan and viewport resize", () => {
  for (const image of [
    { width: 500, height: 3000 },
    { width: 4000, height: 200 },
  ])
    for (const size of [
      { width: 320, height: 640 },
      { width: 1478, height: 924 },
    ])
      for (const view of [fit, { scale: 2.5, center: { x: 0.8, y: 0.1 } }]) {
        const f = frame(size, image, view);
        for (const p of [
          { x: 0, y: 1 },
          { x: 0.734, y: 0.235 },
        ]) {
          const result = inverse(project(p, f), f);
          expect(result.x).toBeCloseTo(p.x, 10);
          expect(result.y).toBeCloseTo(p.y, 10);
        }
        const anchor = { x: 123, y: 178 };
        const after = frame(size, image, zoom(f, size, anchor, 1.8));
        const projected = project(inverse(anchor, f), after);
        expect(projected.x).toBeCloseTo(anchor.x, 8);
        expect(projected.y).toBeCloseTo(anchor.y, 8);
      }
});
it("clips reversed drags, resizes from all eight handles and clamps group movement", () => {
  const g = rectangle({ x: 0.75, y: 0.75 }, { x: -1, y: 0.25 });
  expect(g).toEqual({ x: 0, y: 0.25, width: 0.75, height: 0.5 });
  const points = handles(g);
  for (const h of Object.keys(points) as (keyof typeof points)[])
    expect(resize(g, h, points[h])).toEqual(g);
  expect(resize(g, "se", { x: 2, y: 1 })).toEqual({
    x: 0,
    y: 0.25,
    width: 1,
    height: 0.75,
  });
  const boxes = [
    { id: "a", classId: "c", geometry: g },
    { id: "b", classId: "c", geometry: { ...g, x: 0.125 } },
  ];
  const moved = move(boxes, ["a", "b"], { x: 5, y: -1 });
  expect(moved.map((b) => b.geometry.x)).toEqual([0.125, 0.25]);
  expect(moved[0]?.geometry.y).toBe(0);
  expect(boxes[0]?.geometry.x).toBe(0);
});
