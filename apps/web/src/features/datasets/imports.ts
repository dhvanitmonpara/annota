import { create } from "zustand";
import { useWorkspace } from "../../stores/workspace";
import type { ImportReport } from "../../../../server/src/database/schema";

export const endpoint = (id: string) => "/api/projects/" + id + "/images";

type Progress = ImportReport & {
  total: number;
  done: number;
  running: boolean;
  revision: number;
};
type Uploads = {
  jobs: Record<string, Progress | undefined>;
  start: (id: string, files: FileList) => Promise<void>;
  dismiss: (id: string) => void;
};

async function upload(id: string, file: File): Promise<ImportReport> {
  const path = file.webkitRelativePath || file.name;
  function failure(message: string) {
    return {
      added: 0,
      duplicates: 0,
      skipped: 1,
      issues: [path + ": " + message],
    };
  }
  if (!/\.(jpe?g|png|webp|zip)$/i.test(path))
    return failure("Unsupported file. Only images are imported.");
  try {
    const response = await fetch(
      endpoint(id) + "?name=" + encodeURIComponent(path),
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      },
    );
    const result = await response.json();
    if (!response.ok) return failure(result.message || "Import failed");
    return result;
  } catch {
    return failure("Could not confirm import. Retry to check for duplicates.");
  }
}

export const useImports = create<Uploads>((set, get) => ({
  jobs: {},
  dismiss(id) {
    set((s) => ({ jobs: { ...s.jobs, [id]: undefined } }));
  },
  async start(id, files) {
    if (!files.length || get().jobs[id]?.running) return;
    // Browser File objects are handles. Only two bodies are streamed at once.
    const inputs = Array.from(files);
    const progress: Progress = {
      total: inputs.length,
      done: 0,
      running: true,
      added: 0,
      duplicates: 0,
      skipped: 0,
      issues: [],
      revision: Date.now(),
    };
    let cursor = 0,
      last = 0;
    function notify() {
      last = performance.now();
      set((s) => ({ jobs: { ...s.jobs, [id]: { ...progress } } }));
    }
    notify();
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    async function worker() {
      while (cursor < inputs.length) {
        const result = await upload(id, inputs[cursor++]!);
        progress.done++;
        progress.added += result.added;
        progress.duplicates += result.duplicates;
        progress.skipped += result.skipped;
        progress.issues = progress.issues.concat(result.issues).slice(0, 10);
        if (performance.now() - last > 200) notify();
      }
    }
    try {
      await Promise.all([worker(), worker()]);
    } finally {
      window.removeEventListener("beforeunload", warn);
      progress.running = false;
      progress.revision++;
      useWorkspace.setState((s) => ({
        projects: s.projects.map((p) =>
          p.id === id ? { ...p, imageCount: p.imageCount + progress.added } : p,
        ),
      }));
      notify();
    }
  },
}));
