import { useEffect, useState } from "react";
import type { GalleryPage } from "../../../../server/src/database/schema";
import { endpoint, useImports } from "./imports";

export const pageSize = 64;
// Keep only the visible window and the current selection in memory.
export function usePage(
  id: string,
  offset: number,
  refresh: number,
  limit = pageSize * 2,
  filters = "",
) {
  const [page, setPage] = useState<
    GalleryPage & { offset: number; filters: string }
  >();
  const [revision, refreshGallery] = useState(0);
  useEffect(() => {
    const changed = (e: Event) => {
      if ((e as CustomEvent).detail === id) refreshGallery((n) => n + 1);
    };
    window.addEventListener("annota:changed", changed);
    return () => window.removeEventListener("annota:changed", changed);
  }, [id]);
  const [error, setError] = useState(false);
  const version = useImports((s) => s.jobs[id]?.revision);
  const running = useImports((s) => s.jobs[id]?.running);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function read() {
      try {
        const response = await fetch(
          endpoint(id) + "?offset=" + offset + "&limit=" + limit + filters,
          { signal: controller.signal },
        );
        if (!response.ok) throw Error();
        const data: GalleryPage = await response.json();
        if (!controller.signal.aborted) {
          setPage({ offset, filters, ...data });
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
      if (!controller.signal.aborted && running)
        timer = window.setTimeout(read, 1500);
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, offset, limit, refresh, version, running, filters, revision]);
  return { page: page?.filters === filters ? page : undefined, error };
}
