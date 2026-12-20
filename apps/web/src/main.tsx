import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ChevronRight,
  Folder,
  FolderOpen,
  House,
  Keyboard,
  PanelLeft,
  Plus,
  Settings2,
  X,
  HardDrive,
  Pencil,
  Trash2,
} from "lucide-react";
import { Dataset } from "./features/datasets/Dataset";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import { Button } from "./components/ui/button";
import { Artwork } from "./components/Artwork";
import { useWorkspace } from "./stores/workspace";
import { CreateProject } from "./features/projects/CreateProject";

type Modal = "new" | "settings" | "keys" | "rename" | "delete" | null;
const small = () => window.innerWidth < 760;
function Workspace() {
  const { projects, selected, status, load, select } = useWorkspace();
  const project = projects.find((p) => p.id === selected);
  const [sidebar, setSidebar] = useState(!small());
  const [modal, setModal] = useState<Modal>(null);
  const [grid, setGrid] = useState(localStorage.grid !== "off");
  const open = (id: string | null) => {
    select(id);
    if (small()) setSidebar(false);
  };
  const create = () => {
    if (status === "ready") setModal("new");
  };
  useEffect(() => {
    const sync = () => {
      const { projects } = useWorkspace.getState();
      useWorkspace.setState({
        selected:
          projects.find((p) => p.id === location.hash.slice(1))?.id ?? null,
      });
    };
    window.addEventListener("hashchange", sync);
    void load();
    return () => window.removeEventListener("hashchange", sync);
  }, [load]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector('[role="dialog"]') ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        modal ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat
      )
        return;
      if (e.key === "n") create();
      if (e.key === "b") setSidebar((s) => !s);
      if (e.key === "?") setModal("keys");
      if (e.key === "Escape" && small()) setSidebar(false);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, status]);
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center h-14 shrink-0 border-b border-line px-4 gap-3">
        <div className="flex items-center gap-2.5 text-lg font-semibold tracking-tight pr-5 border-r border-line">
          <img width="27" src="/mark.svg" alt="" />
          Annota
        </div>
        <Button
          variant="ghost"
          aria-label="Toggle sidebar"
          aria-expanded={sidebar}
          onClick={() => setSidebar(!sidebar)}
        >
          <PanelLeft />
        </Button>
        <div className="flex items-center gap-2 min-w-0 font-medium">
          <span className={project ? "hidden sm:block text-muted" : ""}>
            Workspace
          </span>
          {project && (
            <>
              <ChevronRight className="hidden sm:block text-muted" />
              <span className="truncate">{project.name}</span>
            </>
          )}
        </div>
        <span
          className="ml-auto flex items-center gap-2 text-muted text-xs shrink-0"
          title="Data stays on this computer"
        >
          <span
            className={
              "size-2 rounded-full " +
              (status === "ready"
                ? "bg-emerald-400 shadow-[0_0_8px_#34d39950]"
                : "bg-amber-400")
            }
          />
          {status === "ready"
            ? "Local only"
            : status === "error"
              ? "Unavailable"
              : "Loading"}
        </span>
        <Button
          variant="ghost"
          aria-label="Workspace settings"
          onClick={() => setModal("settings")}
        >
          <Settings2 />
        </Button>
      </header>
      <div className="flex flex-1 min-h-0 relative">
        {sidebar && (
          <>
            <button
              aria-label="Close sidebar"
              onClick={() => setSidebar(false)}
              className="absolute inset-0 bg-black/50 z-10 min-[760px]:hidden"
            />
            <aside className="flex flex-col w-60 shrink-0 border-r border-line bg-panel p-3 max-[759px]:absolute inset-y-0 z-20">
              <button
                className="row mt-1"
                aria-current={!project}
                onClick={() => open(null)}
              >
                <House />
                Home
              </button>
              <div className="flex items-center justify-between mt-6 pl-3 pr-1 mb-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-widest text-muted">
                  Projects
                </h2>
                <Button
                  variant="ghost"
                  aria-label="New project"
                  disabled={status !== "ready"}
                  onClick={create}
                >
                  <Plus />
                </Button>
              </div>
              <nav className="overflow-y-auto grow">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    className="row"
                    aria-current={p.id === selected}
                    onClick={() => open(p.id)}
                  >
                    {p.id === selected ? <FolderOpen /> : <Folder />}
                    <span className="truncate">{p.name}</span>
                    <span
                      aria-hidden="true"
                      className="ml-auto text-xs text-muted tabular-nums"
                      title="Images"
                    >
                      {p.imageCount.toLocaleString()}
                    </span>
                  </button>
                ))}
                {!projects.length && status === "ready" && (
                  <p className="px-3 text-muted">No projects yet</p>
                )}
              </nav>
              {project && (
                <div className="border-t border-line p-3 text-xs text-muted">
                  <div className="flex items-center mb-2">
                    <p className="font-medium text-white mr-auto">
                      Project details
                    </p>
                    <Button
                      variant="ghost"
                      aria-label="Rename project"
                      title="Rename project"
                      onClick={() => setModal("rename")}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label="Delete project"
                      title="Delete project"
                      onClick={() => setModal("delete")}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <p className="break-all">{project.name}</p>
                  <p className="mt-1">
                    Created {new Date(project.createdAt).toLocaleDateString()}
                  </p>
                  <p className="flex items-center gap-2 mt-3">
                    <HardDrive />
                    Stored locally
                  </p>
                </div>
              )}
              <div className="border-t border-line pt-3">
                <button className="row" onClick={() => setModal("keys")}>
                  <Keyboard />
                  Keyboard shortcuts
                  <kbd aria-hidden="true" className="ml-auto">
                    ?
                  </kbd>
                </button>
              </div>
            </aside>
          </>
        )}
        <main
          className={
            "flex flex-1 min-w-0 overflow-auto bg-[#101114] " +
            (grid ? "grid-bg" : "")
          }
        >
          {project ? (
            <Dataset key={project.id} id={project.id} modal={modal !== null} />
          ) : (
            <section className="m-auto flex flex-col items-center text-center px-6 py-10 max-w-full">
              {status === "loading" ? (
                <p>Opening workspace…</p>
              ) : status === "error" ? (
                <>
                  <h1>Local server unavailable</h1>
                  <Button onClick={load}>Retry</Button>
                </>
              ) : (
                <>
                  <Artwork />
                  <h1>
                    {projects.length
                      ? "Open a project"
                      : "Create your first project"}
                  </h1>
                  <p className="text-muted text-sm mb-6">
                    {projects.length
                      ? "Choose an existing project or start a new one."
                      : "Organize your images and annotations in a local workspace."}
                  </p>
                  <Button onClick={create} className="h-11 px-5">
                    <Plus size={18} />
                    Create project
                  </Button>
                  {projects.length > 0 && (
                    <div className="w-full max-w-sm mt-7 border-t border-line pt-3">
                      {projects.map((p) => (
                        <button
                          className="row"
                          key={p.id}
                          onClick={() => open(p.id)}
                        >
                          <Folder />
                          <span className="truncate">{p.name}</span>
                          <span className="ml-auto text-xs text-muted whitespace-nowrap">
                            {p.imageCount.toLocaleString()}{" "}
                            {p.imageCount === 1 ? "image" : "images"}
                          </span>
                          <ChevronRight className="ml-auto" />
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </main>
      </div>
      <Dialog.Root
        open={modal !== null}
        onOpenChange={(v) => {
          if (!v) setModal(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/65 z-30" />
          <Dialog.Content className="fixed top-1/2 left-1/2 -translate-1/2 z-40 bg-panel border border-line p-6 w-[min(420px,92vw)] rounded-xl shadow-xl">
            {modal === "new" ||
            ((modal === "rename" || modal === "delete") && project) ? (
              <CreateProject
                key={modal + selected}
                project={modal === "new" ? undefined : project}
                removing={modal === "delete"}
                close={() => {
                  setModal(null);
                  if (small()) setSidebar(false);
                }}
              />
            ) : (
              <>
                <Dialog.Title className="text-lg font-semibold mb-4">
                  {modal === "keys"
                    ? "Keyboard shortcuts"
                    : "Workspace settings"}
                </Dialog.Title>
                <Dialog.Description className="sr-only">
                  Local workspace preferences and controls
                </Dialog.Description>
                {modal === "keys" ? (
                  [
                    ["New project", "N"],
                    ["Toggle sidebar", "B"],
                    ["Previous / next image", "← / →"],
                    ["Select / draw box / pan", "V / R / H"],
                    ["Polygon / close", "P / Enter"],
                    ["Undo / redo", "Ctrl or ⌘ Z / ⇧ Z"],
                    ["Multi-select", "Shift + click"],
                    ["Duplicate selection", "Ctrl / ⌘ D"],
                    ["Delete selection", "Delete"],
                    ["Zoom in / out", "+ / −"],
                    ["Fit image", "F"],
                    ["Keyboard shortcuts", "?"],
                  ].map(([action, key]) => (
                    <div className="flex justify-between py-2" key={key}>
                      {action}
                      <kbd>{key}</kbd>
                    </div>
                  ))
                ) : (
                  <label className="flex justify-between">
                    Show dot grid
                    <input
                      type="checkbox"
                      checked={grid}
                      onChange={() => {
                        localStorage.grid = grid ? "off" : "on";
                        setGrid(!grid);
                      }}
                    />
                  </label>
                )}
              </>
            )}
            <Dialog.Close
              aria-label="Close"
              className="absolute top-5 right-5 p-1 text-muted hover:text-white"
            >
              <X />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Workspace />);
