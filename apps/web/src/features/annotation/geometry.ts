import type { Box, Geometry } from "../../../../server/src/database/schema";
import { polygon, contains } from "../../../../server/src/polygon";
export { polygon, validPolygon } from "../../../../server/src/polygon";
export type { Box, Geometry };
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type View = { center: Point; scale: number | null };
export const fit: View = { center: { x: 0.5, y: 0.5 }, scale: null };
export function clamp(v: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, v));
}

// One transform for both the original image and its normalized overlay.
// Scale is CSS pixels per oriented image pixel. Null means automatic fit.
export function frame(size: Size, image: Size, view: View) {
  const fitScale = Math.max(
    0.001,
    Math.min(
      (size.width - 40) / image.width,
      (size.height - 40) / image.height,
    ),
  );
  const scale = view.scale ?? fitScale;
  const width = image.width * scale,
    height = image.height * scale;
  return {
    width,
    height,
    scale,
    fitScale,
    x: size.width / 2 - view.center.x * width,
    y: size.height / 2 - view.center.y * height,
  };
}
export function project(p: Point, f: Geometry) {
  return { x: f.x + p.x * f.width, y: f.y + p.y * f.height };
}
export function inverse(p: Point, f: Geometry) {
  return { x: (p.x - f.x) / f.width, y: (p.y - f.y) / f.height };
}
export function zoom(
  f: ReturnType<typeof frame>,
  size: Size,
  anchor: Point,
  factor: number,
): View {
  const scale = clamp(
    f.scale * factor,
    Math.min(0.1, f.fitScale / 8),
    Math.max(16, f.fitScale * 16),
  );
  const p = inverse(anchor, f);
  return {
    scale,
    center: {
      x: p.x - ((anchor.x - size.width / 2) * f.scale) / (f.width * scale),
      y: p.y - ((anchor.y - size.height / 2) * f.scale) / (f.height * scale),
    },
  };
}
export function rectangle(a: Point, b: Point): Geometry {
  const x = clamp(Math.min(a.x, b.x)),
    y = clamp(Math.min(a.y, b.y));
  return {
    x,
    y,
    width: clamp(Math.max(a.x, b.x)) - x,
    height: clamp(Math.max(a.y, b.y)) - y,
  };
}
export function handles(g: Geometry) {
  const { x, y, width: w, height: h } = g;
  return {
    nw: { x, y },
    ne: { x: x + w, y },
    sw: { x, y: y + h },
    se: { x: x + w, y: y + h },
    n: { x: x + w / 2, y },
    s: { x: x + w / 2, y: y + h },
    w: { x, y: y + h / 2 },
    e: { x: x + w, y: y + h / 2 },
  };
}
export type Handle = keyof ReturnType<typeof handles>;
export function resize(g: Geometry, h: Handle, p: Point): Geometry {
  return rectangle(
    { x: h.includes("w") ? p.x : g.x, y: h.includes("n") ? p.y : g.y },
    {
      x: h.includes("e") ? p.x : g.x + g.width,
      y: h.includes("s") ? p.y : g.y + g.height,
    },
  );
}
export function move(boxes: Box[], ids: string[], delta: Point) {
  const selected = new Set(ids);
  let { x, y } = delta;
  for (const b of boxes) {
    if (!selected.has(b.id)) continue;
    const g = b.geometry;
    x = clamp(x, -g.x, 1 - g.width - g.x);
    y = clamp(y, -g.y, 1 - g.height - g.y);
  }
  return boxes.map((b) =>
    selected.has(b.id)
      ? {
          ...b,
          geometry: b.geometry.points
            ? polygon(
                b.geometry.points.map((p) => ({
                  x: clamp(p.x + x),
                  y: clamp(p.y + y),
                })),
              )
            : {
                ...b.geometry,
                x: clamp(b.geometry.x + x),
                y: clamp(b.geometry.y + y),
              },
        }
      : b,
  );
}
export function hit(boxes: Box[], p: Point) {
  return boxes.findLast(
    ({ geometry: g }) =>
      p.x >= g.x &&
      p.x <= g.x + g.width &&
      p.y >= g.y &&
      p.y <= g.y + g.height &&
      (!g.points || contains(g.points, p)),
  );
}
export function handleAt(b: Box, p: Point, f: Geometry) {
  if (b.geometry.points) return;
  const points = handles(b.geometry);
  for (const key of Object.keys(points) as Handle[]) {
    const pt = project(points[key], f);
    if (Math.abs(pt.x - p.x) <= 7 && Math.abs(pt.y - p.y) <= 7) return key;
  }
}

export function vertexAt(points: Point[], p: Point, f: Geometry) {
  return points.findIndex((v) => {
    const q = project(v, f);
    return Math.hypot(q.x - p.x, q.y - p.y) <= 8;
  });
}
export function midpoints(points: Point[]) {
  return points.map((p, i) => {
    const next = points[(i + 1) % points.length]!;
    return { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
  });
}
export function editVertex(points: Point[], i: number, p: Point) {
  return polygon(
    points.map((old, n) => (n === i ? { x: clamp(p.x), y: clamp(p.y) } : old)),
  );
}
