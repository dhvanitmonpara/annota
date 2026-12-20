import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, FileArchive, LoaderCircle, X } from "lucide-react";
import type { ExportJob, Format } from "../../../../server/src/database/schema";
import type { importDataset } from "../../../../server/src/services/datasetImport";
import { Button } from "../../components/ui/button";
import { useWorkspace } from "../../stores/workspace";
import { useImports } from "./imports";
import { hasProjectDraft } from "../annotation/useEditor";
export type Mode = "import" | "export";
type Report = Awaited<ReturnType<typeof importDataset>>;
const names = {
  yolo: "YOLO detection",
  coco: "COCO detection",
  voc: "Pascal VOC XML",
};
const input =
  "block mt-1.5 w-full bg-[#111216] border border-line p-2.5 rounded-md";
export function Exchange({
  id,
  mode,
  close,
  updated,
}: {
  id: string;
  mode: Mode;
  close: () => void;
  updated: () => void;
}) {
  const exporting = mode === "export";
  const base = "/api/projects/" + id;
  const [format, setFormat] = useState<Format>("yolo");
  const [file, setFile] = useState<File>();
  const [custom, setCustom] = useState(false);
  const [ratios, setRatios] = useState({ train: 80, valid: 10, test: 10 });
  const [convert, setConvert] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report>();
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [result, setResult] = useState<ExportJob>();
  const importing = useImports((s) => !!s.jobs[id]?.running);
  const total = Object.values(ratios).reduce((sum, n) => sum + n, 0);
  useEffect(() => {
    if (!exporting) return;
    const controller = new AbortController();
    fetch(base + "/exports", { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data: ExportJob[] = await r.json();
        if (!controller.signal.aborted)
          setJobs(data.filter((j) => j.status === "completed"));
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Could not load recent exports.");
      });
    return () => controller.abort();
  }, [base, exporting]);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  async function submit() {
    if (busy || importing) return;
    if (hasProjectDraft(id)) {
      setError(
        "Resolve unconfirmed edits in this project before exchanging datasets.",
      );
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (exporting) {
        const response = await fetch(base + "/exports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            format,
            convertPolygons: convert,
            ratios: custom ? ratios : undefined,
          }),
        });
        const data = await response.json();
        if (!response.ok) throw Error(data.message);
        setResult(data);
      } else if (file) {
        const response = await fetch(
          base +
            "/datasets?format=" +
            format +
            "&name=" +
            encodeURIComponent(file.name),
          {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: file,
          },
        );
        const data = await response.json();
        if (!response.ok) throw Error(data.message);
        setReport(data);
        await useWorkspace.getState().load();
        updated();
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Check the local server and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  const summary = result?.summary;
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/65 z-40" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-1/2 z-50 bg-panel border border-line rounded-xl p-6 w-[min(465px,94vw)] max-h-[92dvh] overflow-y-auto shadow-xl">
          <Dialog.Title className="text-lg font-semibold flex gap-2 items-center">
            <FileArchive className="text-accent" />
            {exporting ? "Export dataset" : "Import dataset ZIP"}
          </Dialog.Title>
          <Dialog.Description className="text-muted text-xs mt-2 mb-5">
            {exporting
              ? "Includes every saved image in this project, regardless of gallery filters."
              : "Include images and detection annotations together. Classes match by name, ignoring case. Existing annotations are never replaced."}
          </Dialog.Description>
          <Dialog.Close
            disabled={busy}
            className="absolute top-5 right-5 p-1 text-muted"
            aria-label="Close dataset dialog"
          >
            <X />
          </Dialog.Close>
          {report ? (
            <div className="space-y-3" role="status">
              <h3 className="text-emerald-300 font-medium">Import complete</h3>
              <p>
                {report.added} new images · {report.reused} existing images
                matched
              </p>
              <p>
                {report.annotations} boxes · {report.classes} classes ·{" "}
                {report.unannotated} unlabeled images
              </p>
              {report.ignored > 0 && (
                <p className="text-muted">
                  {report.ignored} metadata files ignored
                </p>
              )}
              <Button className="w-full" onClick={close}>
                Done
              </Button>
            </div>
          ) : result && summary ? (
            <div className="space-y-3">
              <h3 className="text-emerald-300 font-medium">
                ZIP ready · {names[result.format]}
              </h3>
              <p>
                {summary.images} images · {summary.annotations} boxes ·{" "}
                {summary.unannotated} unlabeled images
              </p>
              <p>
                Train {summary.splits.train} · Validation {summary.splits.valid}{" "}
                · Test {summary.splits.test}
              </p>
              {summary.converted > 0 && (
                <p className="text-amber-300">
                  {summary.converted} polygons exported as enclosing boxes.
                </p>
              )}
              {summary.warnings.map((w) => (
                <p key={w} className="text-amber-300 text-xs">
                  {w}
                </p>
              ))}
              <a
                className="flex items-center justify-center gap-2 rounded-lg bg-[#7654eb] h-10 font-medium"
                href={base + "/exports/" + result.id}
                download
              >
                <Download />
                Download ZIP
              </a>
              <Button
                variant="ghost"
                onClick={() => {
                  setJobs([result, ...jobs]);
                  setResult(undefined);
                }}
              >
                Another export
              </Button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <fieldset disabled={busy} className="space-y-4">
                <label className="block">
                  Dataset format
                  <select
                    className={input}
                    value={format}
                    onChange={(e) => {
                      setFormat(e.target.value as Format);
                      setError("");
                    }}
                  >
                    {Object.entries(names).map(([key, label]) => (
                      <option value={key} key={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {exporting ? (
                  <>
                    <label className="block">
                      Dataset splits
                      <select
                        className={input}
                        value={custom ? "custom" : "keep"}
                        onChange={(e) => setCustom(e.target.value === "custom")}
                      >
                        <option value="keep">
                          Keep splits · unassigned images go to train
                        </option>
                        <option value="custom">
                          Set percentages for all images
                        </option>
                      </select>
                    </label>
                    {custom && (
                      <div>
                        <div className="grid grid-cols-3 gap-2">
                          {(["train", "valid", "test"] as const).map((k) => (
                            <label key={k}>
                              {
                                {
                                  train: "Train",
                                  valid: "Validation",
                                  test: "Test",
                                }[k]
                              }{" "}
                              %
                              <input
                                type="number"
                                min={0}
                                max={100}
                                required
                                className={input}
                                value={ratios[k]}
                                onChange={(e) =>
                                  setRatios({
                                    ...ratios,
                                    [k]: Number(e.target.value),
                                  })
                                }
                              />
                            </label>
                          ))}
                        </div>
                        {total !== 100 && (
                          <p className="text-amber-300 text-xs mt-2">
                            Percentages must total 100%.
                          </p>
                        )}
                      </div>
                    )}
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={convert}
                        onChange={(e) => setConvert(e.target.checked)}
                      />
                      Export polygons as enclosing boxes
                    </label>
                    <p className="text-xs text-muted">
                      Detection formats use boxes only. Conversion affects the
                      ZIP only. Without it, polygons block export.
                    </p>
                  </>
                ) : (
                  <>
                    <label className="block">
                      Dataset archive
                      <input
                        type="file"
                        className={input + " file:mr-3 file:text-accent"}
                        required
                        accept=".zip"
                        onChange={(e) => setFile(e.target.files?.[0])}
                      />
                    </label>
                    <p className="text-muted text-xs">
                      {format === "yolo"
                        ? "Include data.yaml or classes.txt and matching YOLO labels."
                        : format === "coco"
                          ? "Include COCO JSON with image dimensions, categories and bounding boxes."
                          : "Include matching XML with filename, dimensions and bounding boxes."}{" "}
                      Use train, valid and test folders to preserve splits.
                      Unsupported annotations stop the import.
                    </p>
                  </>
                )}
                {error && (
                  <p role="alert" className="text-amber-300 break-words">
                    {error}
                  </p>
                )}
                {importing && (
                  <p className="text-muted">
                    Wait for the current import to finish.
                  </p>
                )}
                <Button
                  className="w-full"
                  disabled={
                    busy ||
                    importing ||
                    (exporting ? custom && total !== 100 : !file)
                  }
                >
                  {busy ? (
                    <>
                      <LoaderCircle className="animate-spin" />
                      {exporting
                        ? "Building ZIP…"
                        : "Validating and importing…"}
                    </>
                  ) : exporting ? (
                    "Create ZIP"
                  ) : (
                    "Import dataset"
                  )}
                </Button>
              </fieldset>
            </form>
          )}
          {exporting && !result && jobs.length > 0 && (
            <div className="border-t border-line mt-5 pt-4 text-xs text-muted">
              Recent exports
              {jobs.slice(0, 5).map((job) => (
                <a
                  key={job.id}
                  className="flex gap-2 items-center py-2 hover:text-white"
                  href={base + "/exports/" + job.id}
                  download
                >
                  <Download size={14} />
                  {names[job.format]}
                  <span className="ml-auto">
                    {new Date(job.createdAt).toLocaleString()}
                  </span>
                </a>
              ))}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
