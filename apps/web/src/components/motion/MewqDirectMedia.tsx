import { useGT } from "gt-react";
import { ArrowUpIcon, Music2Icon, UploadIcon, XIcon } from "lucide-react";
import { Button } from "../ui/button";

function mediaKeys(files: readonly File[]) {
  const repeats = new Map<string, number>();
  return files.map((file) => {
    const base = JSON.stringify([file.name, file.size, file.lastModified]);
    const count = repeats.get(base) ?? 0;
    repeats.set(base, count + 1);
    return base + count;
  });
}

export function MewqDirectMedia({
  files,
  onChange,
  label,
  song = false,
}: {
  files: readonly File[];
  onChange: (files: readonly File[]) => void;
  label: string;
  song?: boolean;
}) {
  const gt = useGT();
  const keys = mediaKeys(files);
  return (
    <div className="grid min-w-0 gap-2">
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-(--mewq-divider) p-3 text-sm font-medium hover:border-mewq-accent focus-within:ring-inset focus-within:ring-2 focus-within:ring-mewq-accent">
        {song ? <Music2Icon className="size-4" /> : <UploadIcon className="size-4" />}
        {label}
        <input
          className="sr-only"
          type="file"
          multiple={!song}
          accept={song ? "audio/*" : "image/*,video/*,audio/*"}
          onChange={(event) => {
            const next = Array.from(event.currentTarget.files ?? []);
            if (next.length) onChange(song ? next : [...files, ...next]);
            event.currentTarget.value = "";
          }}
        />
      </label>
      {files.length > 0 && (
        <ol className="max-h-32 space-y-1 overflow-y-auto">
          {files.map((file, index) => (
            <li className="flex min-w-0 items-center gap-2 text-xs" key={keys[index]}>
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              {index > 0 && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt("Move {name} up", { name: file.name })}
                  onClick={() => {
                    const next = files.slice();
                    next.splice(index, 1);
                    next.splice(index - 1, 0, file);
                    onChange(next);
                  }}
                >
                  <ArrowUpIcon />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={gt("Remove {name}", { name: file.name })}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
