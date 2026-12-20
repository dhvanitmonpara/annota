import { useLayoutEffect, useRef, useState } from "react";
import { Stage, Layer, Rect, Text, Group, Line, Circle } from "react-konva";
import { Button } from "../../components/ui/button";
import type { ImageInfo } from "../../../../server/src/database/schema";
import { endpoint } from "../datasets/imports";
import type { Label } from "./useEditor";
import {
  frame,
  zoom,
  inverse,
  project,
  handles,
  handleAt,
  vertexAt,
  polygon,
  midpoints,
  editVertex,
  validPolygon,
  hit,
  rectangle,
  resize,
  move,
  type Point,
  type Box,
  type View,
  type Size,
  type Handle,
} from "./geometry";

export type Tool = "select" | "box" | "pan" | "polygon";
type Gesture =
  | {
      start: Point;
      at: Point;
      origin: ReturnType<typeof frame>;
      kind: "vertex";
      index: number;
      box: Box;
    }
  | {
      start: Point;
      at: Point;
      origin: ReturnType<typeof frame>;
      kind: "pan";
      center: Point;
    }
  | {
      start: Point;
      at: Point;
      origin: ReturnType<typeof frame>;
      kind: "draw";
      box: Box;
    }
  | {
      start: Point;
      at: Point;
      origin: ReturnType<typeof frame>;
      kind: "move";
      ids: string[];
    }
  | {
      start: Point;
      at: Point;
      origin: ReturnType<typeof frame>;
      kind: "resize";
      handle: Handle;
      box: Box;
    };
type Props = {
  vertices: Point[];
  addPoint: (p: Point) => void;
  finishPolygon: () => void;
  id: string;
  image: ImageInfo;
  boxes: Box[];
  labels: Label[];
  tool: Tool;
  active: string;
  selected: string[];
  select: (ids: string[]) => void;
  commit: (boxes: Box[], selection: string[]) => void;
  visible: boolean;
  locked: boolean;
  size: Size;
  measure: (s: Size) => void;
  view: View;
  update: (v: View) => void;
};

export function Canvas({
  vertices,
  addPoint,
  finishPolygon,
  id,
  image,
  boxes,
  labels,
  tool,
  active,
  selected,
  select,
  commit,
  visible,
  locked,
  size,
  measure,
  view,
  update,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [preview, setPreview] = useState<Box[]>();
  const [cursor, setCursor] = useState("default");
  const [hover, setHover] = useState<Point>();
  const drag = useRef<Gesture | null>(null);
  const f = frame(size, image, view);
  const chosen =
    selected.length === 1 ? boxes.find((b) => b.id === selected[0]) : undefined;
  const byId = new Map(labels.map((l) => [l.id, l]));
  function cancel() {
    drag.current = null;
    setPreview(undefined);
  }
  // Measure tool-dependent layout before the first pointer event, even if
  // ResizeObserver has not delivered the new canvas height yet.
  useLayoutEffect(() => {
    const { width, height } = host.current!.getBoundingClientRect();
    if (width !== size.width || height !== size.height)
      measure({ width, height });
  }, [measure, tool, vertices.length, labels.length]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      cancel();
      measure({ width, height });
    });
    observer.observe(host.current!);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    return () => {
      observer.disconnect();
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
    };
  }, [measure]);
  function point(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function down(e: React.PointerEvent<HTMLDivElement>) {
    if (locked || loading !== "ready" || drag.current || e.button > 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = point(e),
      at = inverse(start, f);
    const base = { start, at, origin: f };
    if (tool === "pan" || e.button === 1) {
      drag.current = { ...base, kind: "pan", center: view.center };
      return;
    }
    if (!visible) return;
    if (tool === "polygon") {
      if (vertices.length >= 3 && vertexAt([vertices[0]!], start, f) === 0) {
        finishPolygon();
        return;
      }
      if (active && at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1)
        addPoint(at);
      return;
    }
    if (tool === "box") {
      if (at.x < 0 || at.x > 1 || at.y < 0 || at.y > 1 || !active) return;
      const box = {
        id: crypto.randomUUID(),
        classId: active,
        geometry: rectangle(at, at),
      };
      drag.current = { ...base, kind: "draw", box };
      select([]);
      return;
    }
    if (chosen?.geometry.points) {
      const points = chosen.geometry.points;
      const index = vertexAt(points, start, f);
      if (index !== -1) {
        if (e.altKey) {
          const kept = points.filter((_, i) => i !== index);
          if (validPolygon(kept))
            commit(
              boxes.map((b) =>
                b === chosen ? { ...b, geometry: polygon(kept) } : b,
              ),
              [chosen.id],
            );
          return;
        }
        drag.current = { ...base, kind: "vertex", index, box: chosen };
        return;
      }
      const mids = midpoints(points);
      const edge = vertexAt(mids, start, f);
      if (edge >= 0 && points.length < 10000) {
        const inserted = points.slice();
        inserted.splice(edge + 1, 0, mids[edge]!);
        const box = { ...chosen, geometry: polygon(inserted) };
        drag.current = { ...base, kind: "vertex", index: edge + 1, box };
        return;
      }
    }
    const handle = chosen && handleAt(chosen, start, f);
    if (chosen && handle) {
      drag.current = { ...base, kind: "resize", handle, box: chosen };
      return;
    }
    const target = hit(boxes, at);
    if (!target) {
      select([]);
      return;
    }
    const included = selected.includes(target.id);
    if (e.shiftKey) {
      select(
        included
          ? selected.filter((i) => i !== target.id)
          : [...selected, target.id],
      );
      return;
    }
    const ids = included ? selected : [target.id];
    select(ids);
    drag.current = { ...base, kind: "move", ids };
  }
  function track(e: React.PointerEvent<HTMLDivElement>, finish: boolean) {
    const d = drag.current;
    const pt = point(e);
    if (!d) {
      if (tool === "polygon") setHover(pt);
      if (tool === "select" && visible) {
        const handle = chosen && handleAt(chosen, pt, f);
        setCursor(
          chosen?.geometry.points &&
            vertexAt(chosen.geometry.points, pt, f) !== -1
            ? "crosshair"
            : handle
              ? handle + "-resize"
              : hit(boxes, inverse(pt, f))
                ? "move"
                : "default",
        );
      }
      return;
    }
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const p = inverse(pt, d.origin);
    const delta = { x: p.x - d.at.x, y: p.y - d.at.y };
    if (d.kind === "pan") {
      update({
        scale: view.scale,
        center: { x: d.center.x - delta.x, y: d.center.y - delta.y },
      });
      if (finish) cancel();
      return;
    }
    let result: Box[];
    if (d.kind === "move") result = move(boxes, d.ids, delta);
    else {
      const geometry =
        d.kind === "draw"
          ? rectangle(d.at, p)
          : d.kind === "vertex"
            ? editVertex(d.box.geometry.points!, d.index, p)
            : resize(d.box.geometry, d.handle, p);
      if (finish && geometry.points && !validPolygon(geometry.points)) {
        cancel();
        return;
      }
      const next = { ...d.box, geometry };
      result =
        d.kind === "draw"
          ? [...boxes, next]
          : boxes.map((b) => (b.id === next.id ? next : b));
      if (
        finish &&
        (geometry.width * f.width < 2 || geometry.height * f.height < 2)
      ) {
        cancel();
        return;
      }
    }
    if (!finish) {
      setPreview(result);
      return;
    }
    cancel();
    if (!locked && Math.hypot(pt.x - d.start.x, pt.y - d.start.y) > 1)
      commit(result, d.kind === "move" ? d.ids : [d.box.id]);
  }
  return (
    <div
      data-testid="annotation-canvas"
      ref={host}
      className="relative grow min-h-0 overflow-hidden touch-none select-none"
      style={{
        cursor:
          tool === "pan"
            ? "grab"
            : tool === "box" || tool === "polygon"
              ? "crosshair"
              : cursor,
      }}
      onPointerDown={down}
      onPointerMove={(e) => track(e, false)}
      onPointerUp={(e) => track(e, true)}
      onPointerCancel={cancel}
      onPointerLeave={() => setHover(undefined)}
      onLostPointerCapture={cancel}
      onWheel={(e) => {
        if (!drag.current)
          update(zoom(f, size, point(e), Math.exp(-e.deltaY * 0.002)));
      }}
    >
      {loading === "error" ? (
        <div className="absolute inset-0 flex items-center justify-center">
          Image unavailable
          <Button variant="ghost" onClick={() => setLoading("loading")}>
            Retry
          </Button>
        </div>
      ) : (
        <img
          src={endpoint(id) + "/" + image.id + "/original"}
          alt={image.filename}
          draggable={false}
          className="absolute max-w-none pointer-events-none"
          style={{ left: f.x, top: f.y, width: f.width, height: f.height }}
          onLoad={() => setLoading("ready")}
          onError={() => setLoading("error")}
        />
      )}
      {loading === "ready" && visible && size.width > 0 && (
        <div className="absolute inset-0 pointer-events-none">
          <Stage width={size.width} height={size.height}>
            <Layer listening={false}>
              {(preview ?? boxes).map((b) => {
                const label = byId.get(b.classId);
                if (!label) return null;
                const { x, y } = project(b.geometry, f);
                const width = b.geometry.width * f.width,
                  height = b.geometry.height * f.height;
                const focused = selected.includes(b.id);
                const title =
                  label.name.length > 24
                    ? label.name.slice(0, 23) + "…"
                    : label.name;
                return (
                  <Group key={b.id}>
                    {b.geometry.points ? (
                      <Line
                        points={b.geometry.points.flatMap((p) => {
                          const q = project(p, f);
                          return [q.x, q.y];
                        })}
                        closed
                        stroke={label.color}
                        strokeWidth={focused ? 3 : 2}
                        fill={label.color + (focused ? "38" : "16")}
                      />
                    ) : (
                      <Rect
                        x={x}
                        y={y}
                        width={width}
                        height={height}
                        stroke={label.color}
                        strokeWidth={focused ? 3 : 2}
                        fill={label.color + (focused ? "38" : "16")}
                      />
                    )}
                    <Text
                      x={x + 2}
                      y={y >= 21 ? y - 21 : y + 2}
                      text={title}
                      fontStyle="bold"
                      fontSize={13}
                      fill={label.color}
                      stroke="#111217"
                      strokeWidth={3}
                      fillAfterStrokeEnabled
                      padding={3}
                    />
                    {focused &&
                      selected.length === 1 &&
                      tool === "select" &&
                      b.geometry.points &&
                      midpoints(b.geometry.points).map((v, i) => (
                        <Circle
                          key={"mid" + i}
                          {...project(v, f)}
                          radius={3.5}
                          fill={label.color}
                          stroke="white"
                          strokeWidth={1}
                        />
                      ))}
                    {focused &&
                      selected.length === 1 &&
                      tool === "select" &&
                      (b.geometry.points
                        ? b.geometry.points.map((v, i) => (
                            <Circle
                              key={i}
                              {...project(v, f)}
                              radius={5}
                              stroke={label.color}
                              strokeWidth={2}
                              fill="white"
                            />
                          ))
                        : Object.entries(handles(b.geometry)).map(
                            ([key, h]) => {
                              const pos = project(h, f);
                              return (
                                <Rect
                                  key={key}
                                  x={pos.x - 4}
                                  y={pos.y - 4}
                                  width={8}
                                  height={8}
                                  fill="white"
                                  stroke={label.color}
                                  strokeWidth={1.5}
                                />
                              );
                            },
                          ))}
                  </Group>
                );
              })}
              {vertices.length > 0 && (
                <Group>
                  <Line
                    points={[
                      ...vertices.map((p) => project(p, f)),
                      ...(hover && tool === "polygon" ? [hover] : []),
                    ].flatMap((p) => [p.x, p.y])}
                    stroke={byId.get(active)?.color}
                    strokeWidth={2}
                    closed={vertices.length >= 2}
                    fill={(byId.get(active)?.color ?? "#ffffff") + "22"}
                  />
                  {vertices.map((v, i) => (
                    <Circle
                      key={i}
                      {...project(v, f)}
                      radius={i === 0 ? 6 : 4}
                      strokeWidth={2}
                      stroke={byId.get(active)?.color}
                      fill={i === 0 ? "white" : "#191921"}
                    />
                  ))}
                </Group>
              )}
            </Layer>
          </Stage>
        </div>
      )}
    </div>
  );
}
