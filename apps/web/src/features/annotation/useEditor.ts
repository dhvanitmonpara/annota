import { useEffect, useRef, useState } from "react";
import type {
  EditorState,
  Label,
} from "../../../../server/src/database/schema";
import type { Edit } from "../../../../server/src/services/editor";
export type { Label, EditorState };
export type Action = Edit["action"];
type Draft = { state: EditorState; edit: Edit };

// Keep unconfirmed edits across image switches, without caching visited images.
const drafts = new Map<string, Draft>();
const pending = new Map<string, Promise<EditorState>>();
export function hasProjectDraft(id: string) {
  const prefix = "/api/projects/" + id + "/editor";
  return (
    [...drafts.keys()].some((url) => url.startsWith(prefix)) ||
    Object.keys(localStorage).some((key) =>
      key.startsWith("annota-draft:" + prefix),
    )
  );
}
function draftKey(url: string, edit: Edit) {
  return "annota-draft:" + url + ":" + edit.mutationId;
}
function restore(url: string) {
  const cached = drafts.get(url);
  if (cached) return cached;
  const key = Object.keys(localStorage).find((key) =>
    key.startsWith("annota-draft:" + url + ":"),
  );
  if (!key) return;
  const draft: Draft = JSON.parse(localStorage.getItem(key)!);
  drafts.set(url, draft);
  return draft;
}
function forget(url: string, edit: Edit) {
  drafts.delete(url);
  localStorage.removeItem(draftKey(url, edit));
}
function warn(e: BeforeUnloadEvent) {
  if (drafts.size) {
    e.preventDefault();
    e.returnValue = true;
  }
}
window.addEventListener("beforeunload", warn);

async function request(url: string, edit?: Edit): Promise<EditorState> {
  const res = await fetch(
    url,
    edit
      ? {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(edit),
        }
      : {},
  );
  if (!res.ok)
    throw new Error((await res.json()).message || "Editor request failed");
  return res.json();
}
export function useEditor(id: string, image?: string) {
  const url =
    "/api/projects/" + id + "/editor" + (image ? "?image=" + image : "");
  const [state, setState] = useState<EditorState>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const lock = useRef(false);
  useEffect(() => {
    let live = true;
    async function load() {
      const running = pending.get(url);
      if (running) await running.catch(() => {});
      if (!live) return;
      try {
        const draft = restore(url);
        const data = await request(url);
        if (draft && live) {
          if (data.lastEdit === draft.edit.mutationId) forget(url, draft.edit);
          else {
            setState(draft.state);
            setError(
              "Recovered an unconfirmed change. Retry or reload the saved version.",
            );
            return;
          }
        }
        if (live) setState(data);
      } catch {
        if (live) setError("Could not load editor data.");
      }
    }
    void load();
    return () => {
      live = false;
    };
  }, [url, retry]);

  async function save(action: Action) {
    if (!state || lock.current) return;
    lock.current = true;
    const edit = {
      action,
      mutationId: drafts.get(url)?.edit.mutationId ?? crypto.randomUUID(),
      revision: state.revision,
      classRevision: state.classRevision,
    };
    setBusy(true);
    setError("");
    let temporary = false;
    if (
      action.type === "boxes" ||
      action.type === "review" ||
      action.type === "undo" ||
      action.type === "redo"
    ) {
      const next =
        action.type === "boxes"
          ? { ...state, boxes: action.boxes }
          : action.type === "review"
            ? { ...state, review: action.review }
            : state;
      setState(next);
      drafts.set(url, { state: next, edit });
      try {
        localStorage.setItem(
          draftKey(url, edit),
          JSON.stringify({ state: next, edit }),
        );
      } catch {
        temporary = true;
      }
    }
    const task = request(url, edit);
    pending.set(url, task);
    try {
      const result = await task;
      forget(url, edit);
      setState(result);
      window.dispatchEvent(new CustomEvent("annota:changed", { detail: id }));
      return result;
    } catch (e) {
      setError(
        (temporary ? "Storage full. Keep this tab open. " : "") +
          (e instanceof Error ? e.message : "Unable to save"),
      );
    } finally {
      pending.delete(url);
      setBusy(false);
      lock.current = false;
    }
  }
  const draft = drafts.get(url);
  function reload() {
    if (
      draft &&
      !confirm(
        "Discard this unconfirmed edit and reload the saved annotations?",
      )
    )
      return;
    if (draft) forget(url, draft.edit);
    setState(undefined);
    setError("");
    setRetry((i) => i + 1);
  }
  return { state, busy, error, save, reload, draft, clear: () => setError("") };
}
