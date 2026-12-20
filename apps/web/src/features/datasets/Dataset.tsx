import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Images, PanelLeft } from "lucide-react";
import type { ImageInfo } from "../../../../server/src/database/schema";
import { Button } from "../../components/ui/button";
import { ImportControls, ImportStatus } from "./ImportControls";
import { Editor, ProjectClasses } from "../annotation/Editor";
import { pageSize, usePage } from "./useGallery";
import { Gallery } from "./Gallery";
import { Exchange, type Mode } from "./Exchange";

function Preview({
  image,
  id,
  modal,
}: {
  image: ImageInfo;
  id: string;
  modal: boolean;
}) {
  return (
    <>
      <Editor id={id} image={image} modal={modal} />
      <footer className="shrink-0 bg-panel flex flex-wrap items-center px-4 gap-x-4 gap-y-1 py-2.5 text-xs text-muted border-t border-line">
        <span
          className="text-white grow truncate max-w-full"
          title={image.sourcePath}
        >
          {image.sourcePath}
        </span>
        <span>
          {image.width} × {image.height} px
        </span>
        <span>{image.format.toUpperCase()}</span>
        {image.split && (
          <span>
            {image.split === "valid"
              ? "Validation"
              : image.split === "train"
                ? "Train"
                : "Test"}
          </span>
        )}
        <span>
          {(image.bytes / 1024).toLocaleString(undefined, {
            maximumFractionDigits: 1,
          })}{" "}
          KB
        </span>
      </footer>
    </>
  );
}

export function Dataset({ id, modal }: { id: string; modal: boolean }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const key = "image-index-" + id;
  const [index, setIndex] = useState(() =>
    Math.max(0, parseInt(localStorage.getItem(key) ?? "0", 10) || 0),
  );
  const [refresh, setRefresh] = useState(0);
  const [filters, setFilters] = useState({
    status: "",
    review: "",
    classId: "",
  });
  const query = Object.entries(filters)
    .filter(([, v]) => v)
    .map(([k, v]) => "&" + k + "=" + encodeURIComponent(v))
    .join("");
  function filter(field: keyof typeof filters, value: string) {
    setFilters((old) => ({ ...old, [field]: value }));
    setIndex(0);
  }
  function reset() {
    setFilters({ status: "", review: "", classId: "" });
    setIndex(0);
  }
  const [show, setShow] = useState(() => window.innerWidth >= 1000);
  const offset = Math.floor(index / pageSize) * pageSize;
  const { page, error } = usePage(id, offset, refresh, pageSize, query);
  const total = page?.total ?? 0;
  const image = page?.items[index - page.offset];
  useEffect(() => {
    if (page && index >= total) setIndex(Math.max(0, total - 1));
    if (image && !query) localStorage.setItem(key, String(index));
  }, [page, index, total, image, key, query]);
  useEffect(() => {
    function navigate(e: KeyboardEvent) {
      if (
        modal ||
        mode ||
        e.defaultPrevented ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        !total ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        setIndex((i) =>
          Math.max(
            0,
            Math.min(total - 1, i + (e.key === "ArrowRight" ? 1 : -1)),
          ),
        );
      }
    }
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  }, [total, modal, mode]);
  return (
    <div className="w-full flex flex-col min-w-0">
      <ImportStatus id={id} />
      {mode && (
        <Exchange
          id={id}
          mode={mode}
          close={() => setMode(null)}
          updated={() => {
            reset();
            setRefresh((n) => n + 1);
            window.dispatchEvent(
              new CustomEvent("annota:changed", { detail: id }),
            );
          }}
        />
      )}
      {error ? (
        <div className="m-auto text-center">
          <p className="mb-4">Couldn’t load the image list.</p>
          <Button onClick={() => setRefresh((n) => n + 1)}>Retry</Button>
        </div>
      ) : !page ? (
        <p className="m-auto text-muted">Loading images…</p>
      ) : !total && query ? (
        <section className="m-auto text-center">
          <h1>No matching images</h1>
          <Button onClick={reset}>Clear filters</Button>
        </section>
      ) : !total ? (
        <section className="m-auto text-center p-5 overflow-y-auto">
          <div className="size-16 rounded-2xl flex items-center justify-center bg-[#29243e] border border-[#443a69] mx-auto text-accent mb-5">
            <Images size={32} />
          </div>
          <h1>No images yet</h1>
          <p className="text-muted text-sm mb-6">
            Import JPG, PNG or WebP images from files, a folder or a ZIP.
          </p>
          <ImportControls id={id} open={setMode} />
          <p className="text-xs text-muted mt-4">
            Use Dataset ZIP for images with YOLO, COCO or Pascal VOC
            annotations.
          </p>
          <ProjectClasses id={id} />
        </section>
      ) : (
        <>
          <div className="bg-panel flex items-center gap-2 border-b border-line px-3 py-2 justify-between flex-wrap">
            <Button
              aria-label="Toggle gallery"
              aria-expanded={show}
              variant="ghost"
              onClick={() => setShow(!show)}
            >
              <PanelLeft />
              <span className="hidden sm:inline">Gallery</span>
            </Button>
            <div className="flex gap-1 flex-wrap text-xs mr-auto">
              <select
                className="rounded-md border border-line bg-panel p-1.5"
                aria-label="Annotation filter"
                value={filters.status}
                onChange={(e) => filter("status", e.target.value)}
              >
                <option value="">All images</option>
                <option value="annotated">Annotated</option>
                <option value="unannotated">Unannotated</option>
              </select>
              <select
                className="rounded-md border border-line bg-panel p-1.5"
                aria-label="Review filter"
                value={filters.review}
                onChange={(e) => filter("review", e.target.value)}
              >
                <option value="">All reviews</option>
                <option value="unreviewed">Unreviewed</option>
                <option value="approved">Approved</option>
                <option value="changes">Needs changes</option>
              </select>
              <select
                className="rounded-md border border-line bg-panel p-1.5 max-w-32"
                aria-label="Class filter"
                value={filters.classId}
                onChange={(e) => filter("classId", e.target.value)}
              >
                <option value="">All classes</option>
                {page.labels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              {query && (
                <Button variant="ghost" className="text-xs" onClick={reset}>
                  Clear filters
                </Button>
              )}
            </div>
            <ImportControls id={id} open={setMode} hasImages />
          </div>
          <div className="relative flex min-h-0 grow">
            {show && (
              <>
                <button
                  aria-label="Close gallery"
                  className="absolute inset-0 z-[1] bg-black/50 min-[1000px]:hidden"
                  onClick={() => setShow(false)}
                />
                <aside className="bg-panel w-60 border-r border-line shrink-0 max-[999px]:absolute inset-y-0 z-[2]">
                  <Gallery
                    filters={query}
                    id={id}
                    total={total}
                    index={index}
                    select={(i) => {
                      setIndex(i);
                      if (window.innerWidth < 1000) setShow(false);
                    }}
                  />
                </aside>
              </>
            )}
            <section className="flex flex-col min-w-0 flex-1">
              <div className="h-12 px-3 bg-panel flex gap-2 items-center border-b border-line shrink-0">
                <span className="grow truncate font-medium">
                  {image?.filename}
                </span>
                <Button
                  variant="ghost"
                  aria-label="Previous image"
                  disabled={index === 0}
                  onClick={() => setIndex(index - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span className="text-xs text-muted tabular-nums whitespace-nowrap">
                  {index + 1} / {total}
                </span>
                <Button
                  variant="ghost"
                  aria-label="Next image"
                  disabled={index >= total - 1}
                  onClick={() => setIndex(index + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
              {image ? (
                <Preview
                  key={image.id + refresh}
                  image={image}
                  id={id}
                  modal={modal || !!mode}
                />
              ) : (
                <p className="m-auto text-muted">Loading…</p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
