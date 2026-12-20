import { useEffect, useRef, useState } from "react";
import { endpoint } from "./imports";
import { pageSize, usePage } from "./useGallery";
import { Button } from "../../components/ui/button";

const row = 74;
type Props = {
  id: string;
  index: number;
  total: number;
  filters: string;
  select: (i: number) => void;
};
export function Gallery({ id, index, total, select, filters }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(0);
  const [height, setHeight] = useState(600);
  const [refresh, setRefresh] = useState(0);
  const offset = Math.floor(start / pageSize) * pageSize;
  const { page, error } = usePage(id, offset, refresh, pageSize * 2, filters);
  useEffect(() => {
    const el = viewport.current!;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = viewport.current!;
    const y = index * row;
    if (y < el.scrollTop || y + row > el.scrollTop + el.clientHeight)
      el.scrollTop = Math.max(0, y - (el.clientHeight - row) / 2);
  }, [index]);
  const end = Math.min(total, start + Math.ceil(height / row) + 8);
  return (
    <div className="flex flex-col w-full h-full">
      <h2 className="px-4 h-12 shrink-0 flex items-center justify-between font-medium border-b border-line">
        Images
        <span className="rounded-md bg-white/5 px-2 text-xs text-muted tabular-nums">
          {total.toLocaleString()}
        </span>
      </h2>
      {error && (
        <Button variant="ghost" onClick={() => setRefresh((r) => r + 1)}>
          Retry thumbnails
        </Button>
      )}
      <div
        ref={viewport}
        data-testid="gallery"
        className="overflow-y-auto grow min-h-0"
        onScroll={(e) =>
          setStart(Math.max(0, Math.floor(e.currentTarget.scrollTop / row) - 3))
        }
      >
        <div className="relative" style={{ height: total * row }}>
          {Array.from({ length: Math.max(0, end - start) }, (_, n) => {
            const i = start + n;
            const img = page?.items[i - page.offset];
            if (!img) return null;
            return (
              <button
                key={img.id}
                style={{ top: i * row, height: row }}
                aria-current={i === index}
                title={img.sourcePath}
                className="absolute inset-x-0 flex items-center gap-3 text-left px-3 border-l-2 border-transparent hover:bg-white/5 aria-[current=true]:border-[#9b80ff] aria-[current=true]:bg-[#2b2542]"
                onClick={() => select(i)}
              >
                <img
                  alt=""
                  loading="lazy"
                  className="w-16 h-12 rounded object-contain bg-black/30 shrink-0"
                  src={endpoint(id) + "/" + img.id + "/thumbnail"}
                />
                <span className="truncate text-xs">
                  <span className="block truncate font-medium">
                    {img.filename}
                  </span>
                  <span className="block text-muted mt-1">
                    {img.width} × {img.height} · {img.annotationCount}{" "}
                    {img.annotationCount === 1 ? "label" : "labels"}
                  </span>
                  {img.review !== "unreviewed" && (
                    <span
                      className={
                        img.review === "approved"
                          ? "text-emerald-300"
                          : "text-amber-300"
                      }
                    >
                      {img.review === "approved" ? "Approved" : "Needs changes"}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
