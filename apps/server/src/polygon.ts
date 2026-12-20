import type { Vertex, Geometry } from "./database/schema.js";

// The bounding rectangle is derived, never an independent source of polygon coordinates.
export function polygon(points: Vertex[]): Geometry {
  let x = 1,
    y = 1,
    right = 0,
    bottom = 0;
  for (const p of points) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  return { x, y, width: right - x, height: bottom - y, points };
}
export function validPolygon(points: Vertex[]) {
  if (points.length < 3 || points.length > 10000) return false;
  let area = 0;
  const seen = new Set<string>();
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!,
      b = points[(i + 1) % points.length]!;
    if (!(a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1)) return false;
    seen.add(a.x + "," + a.y);
    area += a.x * b.y - b.x * a.y;
  }
  return seen.size === points.length && Math.abs(area) > 1e-12;
}
export function contains(points: Vertex[], p: Vertex) {
  let inside = false;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!,
      b = points[(i + 1) % points.length]!;
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}
