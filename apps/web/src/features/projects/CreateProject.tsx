import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "../../components/ui/button";
import { useWorkspace } from "../../stores/workspace";
import type { Project } from "../../lib/projects";
import { useImports } from "../datasets/imports";
import { hasProjectDraft } from "../annotation/useEditor";
export function CreateProject({
  close,
  project,
  removing,
}: {
  close: () => void;
  project?: Project;
  removing?: boolean;
}) {
  const [name, setName] = useState(removing ? "" : (project?.name ?? ""));
  const valid = removing ? name === project?.name : !!name.trim();
  const action = removing
    ? "Delete project"
    : project
      ? "Rename project"
      : "Create project";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = useWorkspace((s) => s.add);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || busy) return;
        setBusy(true);
        try {
          if (!project) await add(name.trim());
          else {
            const { id } = project;
            if (
              removing &&
              (useImports.getState().jobs[id]?.running || hasProjectDraft(id))
            ) {
              setError(
                "Finish imports and resolve unconfirmed edits before deleting.",
              );
              setBusy(false);
              return;
            }
            const response = await fetch("/api/projects/" + id, {
              method: removing ? "DELETE" : "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name }),
            });
            const result = await response.json();
            if (!response.ok) {
              setError(result.message || "Could not update project.");
              setBusy(false);
              return;
            }
            if (removing) {
              useWorkspace.setState((s) => ({
                projects: s.projects.filter((p) => p.id !== id),
              }));
              if (useWorkspace.getState().selected === id)
                useWorkspace.getState().select(null);
              useImports.getState().dismiss(id);
              localStorage.removeItem("image-index-" + id);
              localStorage.removeItem("label-" + id);
              if (!result.cleaned)
                window.alert(
                  "Project deleted. Some local files could not be removed. Cleanup will retry at server startup.",
                );
            } else
              useWorkspace.setState((s) => ({
                projects: s.projects.map((p) =>
                  p.id === id ? { ...p, name: result.name } : p,
                ),
              }));
          }
          close();
        } catch {
          setError(
            "Couldn’t confirm the change. Reload the project list before retrying.",
          );
          setBusy(false);
        }
      }}
    >
      <Dialog.Title className="text-lg font-semibold">
        {project ? action : "New project"}
      </Dialog.Title>
      <Dialog.Description className="text-sm text-muted mt-1 mb-5 break-words">
        {removing ? (
          <>
            This permanently removes {project?.imageCount} images, classes,
            annotations, history and stored exports. Type{" "}
            <strong className="text-white whitespace-pre-wrap">
              {project?.name}
            </strong>{" "}
            to confirm.
          </>
        ) : (
          "Projects are stored on this computer."
        )}
      </Dialog.Description>
      <label className="text-sm">
        Project name
        <input
          autoFocus
          required
          maxLength={80}
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          placeholder="Enter a name"
          className="block w-full bg-black/20 border border-line rounded-lg p-2.5 mt-2"
        />
      </label>
      {error && (
        <p role="alert" className="mt-3 text-red-300">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-3 mt-6">
        <Button type="button" variant="ghost" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button
          className={removing ? "bg-red-700 hover:bg-red-600" : ""}
          disabled={!valid || busy}
        >
          {busy ? "Working…" : action}
        </Button>
      </div>
    </form>
  );
}
