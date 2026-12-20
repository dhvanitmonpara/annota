import { useState } from "react";
import { ArrowUp, ArrowDown, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { Label, Action, EditorState } from "../annotation/useEditor";
type Props = {
  labels: Label[];
  active: string;
  choose: (id: string) => void;
  save: (a: Action) => Promise<EditorState | undefined>;
  busy: boolean;
  startNew?: boolean;
};
export function Classes({
  labels,
  active,
  choose,
  save,
  busy,
  startNew,
}: Props) {
  const [editing, setEditing] = useState<string | null>(
    startNew ? "new" : null,
  );
  const current = labels.find((l) => l.id === editing);
  const colors = [
    "#a68bff",
    "#39d6ad",
    "#ff9464",
    "#66bcff",
    "#ff709e",
    "#facc5c",
  ];
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-semibold">
          Classes{" "}
          <span className="text-muted font-normal ml-1">{labels.length}</span>
        </h3>
        <Button
          variant="ghost"
          aria-label="Add class"
          title="Add class"
          disabled={busy}
          onClick={() => setEditing("new")}
        >
          <Plus />
        </Button>
      </div>
      {editing && (
        <form
          key={editing}
          className="rounded-lg bg-black/15 p-2 border border-line mb-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const values = {
              name: String(form.get("name")).trim(),
              color: String(form.get("color")),
            };
            const next = await save(
              current
                ? { type: "edit", id: current.id, ...values }
                : { type: "create", ...values },
            );
            if (next) {
              setEditing(null);
              if (!current) choose(next.labels.at(-1)!.id);
            }
          }}
        >
          <div className="flex items-center gap-2">
            <input
              aria-label="Class color"
              name="color"
              type="color"
              className="w-7 h-8 cursor-pointer shrink-0"
              defaultValue={
                current?.color ?? colors[labels.length % colors.length]
              }
            />
            <input
              aria-label="Class name"
              name="name"
              autoFocus
              maxLength={80}
              required
              pattern={".*\\S.*"}
              defaultValue={current?.name}
              placeholder="Class name"
              className="w-full min-w-0 p-1.5 rounded bg-black/30 border border-line"
            />
          </div>
          <div className="mt-2 flex gap-1 items-center">
            {current && (
              <Button
                variant="ghost"
                className="text-red-300"
                type="button"
                aria-label="Delete class"
                title={
                  current.count
                    ? "Remove or reassign all annotations first"
                    : "Delete class"
                }
                disabled={busy || current.count > 0}
                onClick={async () => {
                  if (
                    confirm(
                      "Delete class “" +
                        current.name +
                        "” and remove undo and redo snapshots that use it?",
                    ) &&
                    (await save({ type: "delete", id: current.id }))
                  )
                    setEditing(null);
                }}
              >
                <Trash2 />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="ml-auto"
              aria-label="Cancel class edit"
              onClick={() => setEditing(null)}
            >
              <X />
            </Button>
            <Button className="h-8 text-xs px-3" disabled={busy}>
              {current ? "Save class" : "Create class"}
            </Button>
          </div>
          {current && current.count > 0 && (
            <p className="text-xs text-muted mt-2">
              Reassign its annotations before deleting.
            </p>
          )}
        </form>
      )}
      {!labels.length && !editing && (
        <p className="text-muted text-xs">Add a class to start annotating.</p>
      )}
      {labels.map((l, i) => (
        <div
          className={
            "flex items-center group rounded-md " +
            (active === l.id ? "bg-[#302749]" : "hover:bg-white/5")
          }
          key={l.id}
        >
          <button
            aria-label={"Use " + l.name}
            aria-pressed={active === l.id}
            title={"Use " + l.name + " for new annotations"}
            onClick={() => choose(l.id)}
            className="min-w-0 grow flex gap-2 p-2 items-center text-xs"
          >
            <span
              className="size-2.5 rounded-sm shrink-0"
              style={{ background: l.color }}
            />
            <span className="truncate">{l.name}</span>
            <span className="text-muted ml-auto" title="Annotations in project">
              {l.count}
            </span>
          </button>
          {labels.length > 1 &&
            ([-1, 1] as const).map((step) => (
              <Button
                className="px-1"
                key={step}
                variant="ghost"
                aria-label={"Move " + l.name + (step === 1 ? " down" : " up")}
                disabled={busy || !labels[i + step]}
                onClick={() => void save({ type: "move", id: l.id, step })}
              >
                {step === 1 ? <ArrowDown size={13} /> : <ArrowUp size={13} />}
              </Button>
            ))}
          <Button
            variant="ghost"
            aria-label={"Edit " + l.name}
            className="px-1.5"
            onClick={() => setEditing(l.id)}
          >
            <Pencil size={13} />
          </Button>
        </div>
      ))}
    </div>
  );
}
