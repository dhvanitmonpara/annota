import { useRef } from "react";
import { FolderInput, Upload, X, FileArchive, Download } from "lucide-react";
import type { Mode } from "./Exchange";
import { Button } from "../../components/ui/button";
import { useImports } from "./imports";

export function ImportControls({
  id,
  open,
  hasImages = false,
}: {
  id: string;
  open: (mode: Mode) => void;
  hasImages?: boolean;
}) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const busy = useImports((s) => s.jobs[id]?.running);
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) void useImports.getState().start(id, e.target.files);
    e.target.value = "";
  };
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <input
        hidden
        ref={files}
        aria-label="Choose images or ZIP"
        type="file"
        accept=".jpg,.jpeg,.png,.webp,.zip"
        multiple
        onChange={onChange}
      />
      <input
        hidden
        ref={folder}
        aria-label="Choose folder"
        type="file"
        multiple
        {...{ webkitdirectory: "" }}
        onChange={onChange}
      />
      <Button
        className="h-9 text-[13px]"
        disabled={busy}
        onClick={() => files.current?.click()}
      >
        <Upload />
        Import files
      </Button>
      <Button
        variant="outline"
        className="text-[13px] bg-panel"
        disabled={busy}
        onClick={() => folder.current?.click()}
      >
        <FolderInput />
        Folder
      </Button>
      <Button
        variant="outline"
        className="text-[13px] bg-panel"
        disabled={busy}
        onClick={() => open("import")}
      >
        <FileArchive />
        Dataset ZIP
      </Button>
      {hasImages && (
        <Button
          variant="outline"
          className="text-[13px] bg-panel"
          disabled={busy}
          onClick={() => open("export")}
        >
          <Download />
          Export
        </Button>
      )}
    </div>
  );
}

export function ImportStatus({ id }: { id: string }) {
  const job = useImports((s) => s.jobs[id]);
  if (!job) return null;
  return (
    <div className="bg-panel px-4 py-2 border-b border-line text-xs max-h-[28vh] overflow-auto shrink-0">
      <div className="flex gap-3 items-center">
        <div
          role="status"
          className="flex items-center flex-wrap gap-x-3 gap-y-1 grow"
        >
          {job.running ? (
            <>
              <span className="text-accent">
                Importing {job.done + 1 > job.total ? job.total : job.done + 1}{" "}
                of {job.total}…
              </span>
              <progress
                className="max-w-28"
                value={job.done || undefined}
                max={job.total}
              />
            </>
          ) : (
            <span className="text-accent">Import finished</span>
          )}
          <span>{job.added} added</span>
          <span>
            {job.duplicates} {job.duplicates === 1 ? "duplicate" : "duplicates"}
          </span>
          <span className={job.skipped ? "text-amber-300" : ""}>
            {job.skipped} skipped
          </span>
        </div>
        {!job.running && (
          <Button
            variant="ghost"
            aria-label="Dismiss report"
            onClick={() => useImports.getState().dismiss(id)}
          >
            <X />
          </Button>
        )}
      </div>
      {job.issues.length > 0 && (
        <details className="text-amber-200 py-1 break-all">
          <summary className="cursor-pointer">
            Skipped files · showing {job.issues.length} of {job.skipped}
          </summary>
          <ul>
            {job.issues.map((issue, i) => (
              <li className="py-1" key={i}>
                {issue}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
