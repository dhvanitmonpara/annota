import { lazy, Suspense, useEffect, useState } from "react";
import {
  MousePointer2,
  Hand,
  Scan,
  Copy,
  Trash2,
  Eye,
  EyeOff,
  Minus,
  Plus,
  SquareDashed,
  PanelRight,
  Check,
  Pentagon,
  Undo2,
  Redo2,
} from "lucide-react";
import type { ImageInfo, Review } from "../../../../server/src/database/schema";
import { Button } from "../../components/ui/button";
import { Classes } from "../classes/Classes";
import { useEditor } from "./useEditor";
import type { Tool } from "./Canvas";
import {
  fit,
  frame,
  move,
  zoom,
  validPolygon,
  polygon,
  type Point,
  type Box,
  type View,
} from "./geometry";

const Canvas = lazy(async () => ({
  default: (await import("./Canvas")).Canvas,
}));
type Session = ReturnType<typeof useEditor>;
function Problem({ session: s }: { session: Session }) {
  if (!s.error) return null;
  return (
    <div role="alert" className="text-amber-200 p-2 text-xs bg-amber-950/80">
      {s.draft ? "Unsaved changes. " : ""}
      {s.error}
      {s.draft && (
        <Button
          variant="ghost"
          onClick={() => s.draft && void s.save(s.draft.edit.action)}
        >
          Retry save
        </Button>
      )}
      <Button variant="ghost" onClick={s.reload}>
        Reload editor
      </Button>
      {!s.draft && s.state && (
        <Button variant="ghost" onClick={s.clear}>
          Dismiss
        </Button>
      )}
    </div>
  );
}

export function ProjectClasses({ id }: { id: string }) {
  const session = useEditor(id);
  const [active, setActive] = useState("");
  return (
    <div className="w-64 max-w-full mx-auto mt-5 border-t border-line pt-3 text-left">
      <Problem session={session} />
      {session.state && (
        <Classes
          labels={session.state.labels}
          save={session.save}
          busy={session.busy}
          active={active}
          choose={(value) => {
            setActive(value);
            localStorage.setItem("label-" + id, value);
          }}
        />
      )}
    </div>
  );
}

export function Editor({
  id,
  image,
  modal,
}: {
  id: string;
  image: ImageInfo;
  modal: boolean;
}) {
  const session = useEditor(id, image.id);
  const { state, save, busy, draft } = session;
  const pathKey = "polygon-" + image.id;
  const [vertices, setVertices] = useState<Point[]>(() =>
    JSON.parse(sessionStorage.getItem(pathKey) ?? "[]"),
  );
  const [tool, setTool] = useState<Tool>(
    vertices.length ? "polygon" : "select",
  );
  const [invalid, setInvalid] = useState(false);
  function draw(points: Point[]) {
    setInvalid(false);
    setVertices(points);
    if (points.length) sessionStorage.setItem(pathKey, JSON.stringify(points));
    else sessionStorage.removeItem(pathKey);
  }
  const [selected, select] = useState<string[]>([]);
  const [visible, setVisible] = useState(true);
  const [show, setShow] = useState(() => window.innerWidth >= 1150);
  const [active, setActive] = useState(
    () => localStorage.getItem("label-" + id) ?? "",
  );
  const [size, measure] = useState({ width: 0, height: 0 });
  const [view, update] = useState<View>(fit);
  const [prompt, setPrompt] = useState<Tool | null>(null);
  const f = frame(size, image, view);
  const labels = state?.labels ?? [];
  const boxes = state?.boxes ?? [];
  const label = labels.find((l) => l.id === active) ?? labels[0];
  const chosen = boxes.filter((b) => selected.includes(b.id));
  const single = chosen.length === 1 ? chosen[0] : undefined;
  const locked = busy || !!draft;
  const hasPolygons = boxes.some((b) => b.geometry.points);
  function finishPolygon() {
    if (!label || locked) return;
    if (!validPolygon(vertices)) {
      setInvalid(true);
      return;
    }
    const shape = {
      id: crypto.randomUUID(),
      classId: label.id,
      geometry: polygon(vertices),
    };
    commit([...boxes, shape], [shape.id]);
    draw([]);
  }
  function history(type: "undo" | "redo") {
    if (locked) return;
    if (vertices.length) {
      if (type === "undo") draw(vertices.slice(0, -1));
      return;
    }
    if (type === "undo" ? !state?.canUndo : !state?.canRedo) return;
    changeTool("select");
    select([]);
    void save({ type });
  }
  function choose(value: string) {
    setActive(value);
    localStorage.setItem("label-" + id, value);
    if (prompt) {
      setPrompt(null);
      setTool(prompt);
      setVisible(true);
      if (window.innerWidth < 1150) setShow(false);
    }
  }
  function changeTool(value: Tool) {
    if ((value === "box" || value === "polygon") && !label) {
      setShow(true);
      setPrompt(value);
      return;
    }
    if (value !== "polygon" && value !== "pan" && vertices.length) draw([]);
    setPrompt(null);
    setTool(value);
    if (value !== "pan") setVisible(true);
    if (value === "box" || value === "polygon") select([]);
  }
  function commit(next: Box[], ids: string[]) {
    if (locked || !state) return;
    select(ids);
    setTool("select");
    void save({ type: "boxes", boxes: next });
  }
  function remove() {
    if (chosen.length)
      commit(
        boxes.filter((b) => !selected.includes(b.id)),
        [],
      );
  }
  function duplicate() {
    if (!chosen.length) return;
    const copies = chosen.map((b) => ({ ...b, id: crypto.randomUUID() }));
    const ids = copies.map((b) => b.id);
    const dx = chosen.some((b) => b.geometry.x + b.geometry.width > 0.96)
      ? -1
      : 1;
    const dy = chosen.some((b) => b.geometry.y + b.geometry.height > 0.96)
      ? -1
      : 1;
    commit(
      [
        ...boxes,
        ...move(copies, ids, {
          x: (dx * 12) / f.width,
          y: (dy * 12) / f.height,
        }),
      ],
      ids,
    );
  }
  function toggle() {
    if (vertices.length) draw([]);
    select([]);
    setVisible(!visible);
    setTool("select");
  }
  function magnify(factor: number) {
    update(zoom(f, size, { x: size.width / 2, y: size.height / 2 }, factor));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        modal ||
        locked ||
        e.defaultPrevented ||
        e.altKey ||
        e.repeat ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.metaKey || e.ctrlKey) {
        if (["z", "y"].includes(e.key.toLowerCase())) {
          e.preventDefault();
          history(e.shiftKey || e.key.toLowerCase() === "y" ? "redo" : "undo");
          return;
        }
        if (e.key.toLowerCase() === "d" && chosen.length) {
          e.preventDefault();
          duplicate();
        }
        return;
      }
      switch (e.key.toLowerCase()) {
        case "p":
          changeTool("polygon");
          break;
        case "enter":
          if (tool === "polygon") {
            e.preventDefault();
            finishPolygon();
          }
          break;
        case "r":
          changeTool("box");
          break;
        case "escape":
          select([]);
          changeTool("select");
          break;
        case "v":
          changeTool("select");
          break;
        case "h":
          changeTool("pan");
          break;
        case "f":
          update(fit);
          break;
        case "delete":
        case "backspace":
          if (vertices.length) {
            e.preventDefault();
            draw(vertices.slice(0, -1));
          } else remove();
          break;
        case "+":
        case "=":
          magnify(1.25);
          break;
        case "-":
          magnify(0.8);
          break;
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!state)
    return session.error ? (
      <Problem session={session} />
    ) : (
      <p className="m-auto text-muted">Loading editor…</p>
    );
  return (
    <>
      <Problem session={session} />
      <div className="flex items-center flex-wrap gap-0.5 border-b border-line bg-panel p-1 shrink-0">
        {(
          [
            ["select", "Select (V)", MousePointer2],
            ["box", "Draw box (R)", SquareDashed],
            ["polygon", "Draw polygon (P)", Pentagon],
            ["pan", "Pan (H)", Hand],
          ] as const
        ).map(([value, title, Icon]) => (
          <Button
            key={value}
            variant="ghost"
            aria-pressed={tool === value}
            aria-label={title}
            title={title}
            className="aria-pressed:bg-[#392e57] aria-pressed:text-accent"
            onClick={() => changeTool(value)}
          >
            <Icon />
          </Button>
        ))}
        <Button
          variant="ghost"
          aria-label={
            (visible ? "Hide " : "Show ") +
            (hasPolygons ? "annotations" : "boxes")
          }
          title={visible ? "Hide annotations" : "Show annotations"}
          onClick={toggle}
        >
          {visible ? <Eye /> : <EyeOff />}
        </Button>
        <Button
          variant="ghost"
          aria-label="Undo"
          title="Undo (Ctrl / ⌘ Z)"
          disabled={locked || (!vertices.length && !state.canUndo)}
          onClick={() => history("undo")}
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          aria-label="Redo"
          title="Redo (Ctrl / ⌘ Shift Z)"
          disabled={locked || !!vertices.length || !state.canRedo}
          onClick={() => history("redo")}
        >
          <Redo2 />
        </Button>
        <span className="mx-1 h-4 border-l border-line" />
        <Button
          variant="ghost"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => magnify(0.8)}
        >
          <Minus />
        </Button>
        <Button
          variant="ghost"
          aria-label="Reset zoom"
          title="Actual size (100%)"
          className="px-0 text-xs min-w-11 tabular-nums"
          onClick={() => update({ ...fit, scale: 1 })}
        >
          {Math.round(f.scale * 100)}%
        </Button>
        <Button
          variant="ghost"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => magnify(1.25)}
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          aria-label="Fit image"
          title="Fit (F)"
          onClick={() => update(fit)}
        >
          <Scan />
        </Button>
        <select
          className="ml-auto text-xs bg-panel border border-line px-1 py-1 rounded-md"
          aria-label="Review status"
          value={state.review}
          disabled={locked || !!vertices.length}
          onChange={(e) => {
            const review = e.target.value as Review;
            e.target.blur();
            void save({ type: "review", review });
          }}
        >
          <option value="unreviewed">Unreviewed</option>
          <option value="approved">Approved</option>
          <option value="changes">Needs changes</option>
        </select>
        <span className="w-[74px] text-xs text-muted inline-flex items-center gap-1 px-1">
          {busy ? (
            "Saving…"
          ) : vertices.length ? (
            "Drawing…"
          ) : draft ? (
            "Unsaved"
          ) : (
            <>
              <Check size={13} className="text-emerald-400" />
              Saved
            </>
          )}
        </span>
        <Button
          variant="ghost"
          aria-label="Toggle inspector"
          title="Classes and boxes"
          aria-expanded={show}
          onClick={() => setShow(!show)}
        >
          <PanelRight />
        </Button>
      </div>
      {(tool === "polygon" || vertices.length > 0) && (
        <div className="bg-panel text-xs px-3 flex gap-2 items-center border-b border-line">
          <span className={invalid ? "text-amber-300" : "text-muted"}>
            {invalid
              ? "Use distinct vertices enclosing an area."
              : vertices.length +
                " vertices · Click the first point or press Enter to close"}
          </span>
          <Button
            className="ml-auto text-xs"
            variant="ghost"
            disabled={vertices.length < 3 || locked || !label}
            onClick={finishPolygon}
          >
            Finish
          </Button>
          <Button
            className="text-xs"
            variant="ghost"
            onClick={() => changeTool("select")}
          >
            Cancel
          </Button>
        </div>
      )}
      <div className="flex relative grow min-h-0">
        <div className="flex flex-col flex-1 min-w-0">
          <Suspense
            fallback={<p className="m-auto text-muted">Loading canvas…</p>}
          >
            <Canvas
              vertices={vertices}
              addPoint={(p) => draw([...vertices, p])}
              finishPolygon={finishPolygon}
              {...{
                image,
                id,
                selected,
                select,
                tool,
                boxes,
                labels,
                visible,
                locked,
                commit,
                size,
                measure,
                view,
                update,
              }}
              active={label?.id ?? ""}
            />
          </Suspense>
          <div className="flex bg-panel border-t border-line items-center px-2 gap-1 shrink-0">
            <Button
              variant="ghost"
              className="text-xs truncate max-w-[42%]"
              title="Open inspector"
              onClick={() => (label ? setShow(!show) : changeTool("box"))}
            >
              {label && (
                <span
                  className="size-2 rounded-sm"
                  style={{ background: label.color }}
                />
              )}
              <span className="truncate">
                {tool === "box" ? "Draw · " : ""}
                {label?.name ?? "Add a class"}
              </span>
            </Button>
            <span className="text-muted text-xs ml-auto">
              {chosen.length
                ? chosen.length + " selected"
                : boxes.length +
                  (hasPolygons
                    ? boxes.length === 1
                      ? " annotation"
                      : " annotations"
                    : boxes.length === 1
                      ? " box"
                      : " boxes")}
            </span>
            <Button
              variant="ghost"
              disabled={locked || !chosen.length}
              aria-label="Duplicate selection"
              title="Duplicate (Ctrl / ⌘ D)"
              onClick={duplicate}
            >
              <Copy />
            </Button>
            <Button
              variant="ghost"
              disabled={locked || !chosen.length}
              aria-label="Delete selection"
              title="Delete selected boxes"
              onClick={remove}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
        {show && (
          <>
            <button
              className="absolute inset-0 bg-black/50 min-[1150px]:hidden z-[3]"
              aria-label="Close inspector"
              onClick={() => setShow(false)}
            />
            <aside
              aria-label="Inspector"
              className="w-56 max-w-full bg-panel border-l border-line shrink-0 overflow-y-auto p-3 max-[1149px]:absolute inset-y-0 right-0 z-[4]"
            >
              <Classes
                key={String(prompt)}
                startNew={!!prompt}
                labels={labels}
                busy={locked}
                active={label?.id ?? ""}
                choose={choose}
                save={save}
              />
              <div className="border-t border-line mt-4 pt-4">
                <h3 className="font-semibold mb-3">
                  Annotations{" "}
                  <span className="text-muted font-normal ml-1">
                    {boxes.length}
                  </span>
                </h3>
                {chosen.length > 0 && (
                  <div className="mb-3">
                    <label className="text-xs text-muted">
                      Selected class
                      <select
                        className="block w-full rounded-md bg-[#222329] border border-line p-2 mt-1 text-white"
                        disabled={locked}
                        value={
                          chosen.every((b) => b.classId === chosen[0]?.classId)
                            ? chosen[0]?.classId
                            : ""
                        }
                        onChange={(e) =>
                          commit(
                            boxes.map((b) =>
                              selected.includes(b.id)
                                ? { ...b, classId: e.target.value }
                                : b,
                            ),
                            selected,
                          )
                        }
                      >
                        <option value="" disabled>
                          Mixed classes
                        </option>
                        {labels.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {single?.geometry.points && (
                      <p className="text-xs text-muted mt-2">
                        Drag a midpoint to add a vertex. Alt-click a vertex to
                        remove it.
                      </p>
                    )}
                    {single && (
                      <dl
                        className="grid grid-cols-2 gap-1.5 mt-3 text-xs"
                        aria-label="Normalized geometry"
                      >
                        {Object.entries(single.geometry).map(([key, value]) => (
                          <div key={key} className="rounded bg-black/20 p-2">
                            <dt className="capitalize text-muted">
                              {key === "points" ? "Vertices" : key}
                            </dt>
                            <dd className="mt-1 tabular-nums">
                              {typeof value === "number"
                                ? value.toFixed(4)
                                : value.length}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                )}
                {!boxes.length && (
                  <p className="text-xs text-muted">
                    Draw a box or click points to outline a polygon.
                  </p>
                )}
                {boxes.map((b, i) => (
                  <button
                    key={b.id}
                    className="row text-xs"
                    aria-current={selected.includes(b.id)}
                    onClick={(e) => {
                      setVisible(true);
                      changeTool("select");
                      select(
                        e.shiftKey
                          ? selected.includes(b.id)
                            ? selected.filter((v) => v !== b.id)
                            : [...selected, b.id]
                          : [b.id],
                      );
                    }}
                  >
                    <span className="text-muted">#{i + 1}</span>
                    {b.geometry.points ? (
                      <Pentagon size={13} />
                    ) : (
                      <SquareDashed size={13} />
                    )}
                    <span className="truncate">
                      {labels.find((l) => l.id === b.classId)?.name}
                    </span>
                  </button>
                ))}
              </div>
            </aside>
          </>
        )}
      </div>
    </>
  );
}
