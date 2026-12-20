import { create } from "zustand";
import { request, type Project } from "../lib/projects";

type Workspace = {
  projects: Project[];
  status: "loading" | "ready" | "error";
  selected: string | null;
  select: (id: string | null) => void;
  load: () => Promise<void>;
  add: (name: string) => Promise<void>;
};
export const useWorkspace = create<Workspace>((set, get) => ({
  projects: [],
  status: "loading",
  selected: null,
  select(id) {
    set({ selected: id });
    location.hash = id || "";
  },
  async load() {
    try {
      const projects = await request<Project[]>();
      const selected =
        projects.find((p) => p.id === location.hash.slice(1))?.id ?? null;
      set({ projects, status: "ready", selected });
    } catch {
      set({ status: "error" });
    }
  },
  async add(name) {
    const project = await request<Project>(name);
    set((state) => ({ projects: [project, ...state.projects] }));
    get().select(project.id);
  },
}));
