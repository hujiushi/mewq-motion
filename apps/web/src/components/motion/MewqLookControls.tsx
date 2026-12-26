import { useGT } from "gt-react";
import { BookmarkPlusIcon, CheckIcon, PaletteIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { randomUUID } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import {
  recommendLook,
  type LookSnapshot,
  selectedDurations,
  type LookFamily,
  type MotionLook,
  type SavedLook,
} from "./motionLooks";
import { deleteLook, saveLook, useMotionLooks } from "./useMotionLooks";
import { sampleReferenceStyle } from "./motionStyleSample";
import type { Shot } from "./motionReference";

export function useLookFamilies() {
  const gt = useGT();
  return {
    science: gt("Science animation"),
    music: gt("Music video"),
    edit: gt("Footage montage"),
  };
}

export function Swatch({ look }: { look: MotionLook }) {
  return (
    <span
      aria-hidden
      className="inline-flex h-5 w-8 shrink-0 rounded-full border border-border p-0.5"
      style={{ backgroundColor: look.background }}
    >
      <span className="size-3.5 rounded-full" style={{ backgroundColor: look.accent }} />
    </span>
  );
}

const selectClass =
  "h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-ring";
export function MewqLookPicker({
  family,
  selection,
  onSelect,
  subject = "",
}: {
  family: LookFamily;
  selection: string;
  onSelect: (id: string) => void;
  subject?: string;
}) {
  const gt = useGT();
  const all = useMotionLooks();
  const options = all.filter((item) => item.family === family);
  if (!options.length) return null;
  const { look: auto, matches } = recommendLook(options, family, subject);
  const chosen = selection === "auto" ? auto : options.find((item) => item.id === selection);
  return (
    <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium">
      {gt("Visual style")}
      {chosen && <Swatch look={chosen} />}
      <select
        aria-label={gt("Visual style")}
        className={selectClass}
        value={chosen || selection === "auto" ? selection : "original"}
        onChange={(e) => onSelect(e.currentTarget.value)}
      >
        <option value="auto">
          {gt("Auto · {style}", { style: auto?.name ?? gt("Original style") })}
        </option>
        <option value="original">{gt("Original style")}</option>
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {item.favorite && "★ "}
            {item.name}
          </option>
        ))}
      </select>
      {selection === "auto" && (
        <span className="basis-full text-xs text-muted-foreground wrap-anywhere">
          {!auto
            ? gt("No matching library style. Using the original style.")
            : matches.length
              ? gt("Matches the topic · {terms}", { terms: matches.slice(0, 3).join(", ") })
              : auto.favorite
                ? gt("Favorite for this video type")
                : auto.uses
                  ? gt("Frequently chosen for this video type")
                  : gt("Recently saved for this video type")}
        </span>
      )}
    </label>
  );
}

export function MewqLookEditor({
  initial,
  onClose,
  existing = false,
}: {
  initial: SavedLook;
  onClose: (saved?: SavedLook) => void;
  existing?: boolean;
}) {
  const gt = useGT();
  const [item, set] = useState(initial);
  const [keep, setKeep] = useState(initial.durations.length > 0);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const families = useLookFamilies();
  const others = useMotionLooks();
  const duplicate = others.some(
    (other) =>
      other.id !== item.id && other.name === item.name.trim() && other.family === item.family,
  );
  const change = (patch: Partial<SavedLook>) => {
    set({ ...item, ...patch });
    setError(false);
    setConfirm(false);
  };
  const labels = {
    pace: { calm: gt("Slow"), steady: gt("Steady"), fast: gt("Fast") },
    typeface: { serif: gt("Serif"), sans: gt("Sans serif"), bold: gt("Bold") },
    entrance: { fade: gt("Fade in"), rise: gt("Rise"), pop: gt("Pop") },
    family: families,
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{existing ? gt("Edit style") : gt("Save style")}</DialogTitle>
          <DialogDescription>
            {gt(
              "Only style settings are saved on this device. Source files stay out of the template.",
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-4 text-sm">
            <div
              className="flex items-center gap-3 rounded-lg px-4 py-4"
              style={{ backgroundColor: item.background }}
            >
              <span
                aria-hidden
                className="h-10 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: item.accent }}
              />
              <span
                className="truncate text-xl"
                style={{
                  color: item.accent,
                  fontFamily:
                    item.typeface === "serif" ? "Georgia, SimSun, serif" : "system-ui, sans-serif",
                  fontWeight: item.typeface === "bold" ? 900 : 500,
                }}
              >
                {item.name || families[item.family]}
              </span>
            </div>
            <div className="grid gap-2">
              <p>
                {families[item.family]} · {item.portrait ? gt("Portrait") : gt("Landscape")} ·{" "}
                {labels.pace[item.pace]}
              </p>
              {item.durations.length ? (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={keep}
                    onChange={(event) => setKeep(event.target.checked)}
                  />
                  {gt("Keep {count} shot lengths for footage montages", {
                    count: item.durations.length,
                  })}
                </label>
              ) : (
                <p>{gt("Visual settings only · no shot lengths")}</p>
              )}
              {!item.standalone && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(item.favorite)}
                    onChange={(event) => change({ favorite: event.target.checked })}
                  />
                  {gt("Favorite · prefer when matches are equal")}
                </label>
              )}
            </div>
            {item.description && (
              <p className="text-xs text-muted-foreground wrap-anywhere">{item.description}</p>
            )}
            <label className="grid gap-1.5 font-medium">
              {gt("Style name")}
              <Input maxLength={36} value={item.name} onValueChange={(name) => change({ name })} />
            </label>
            {duplicate && (
              <p role="alert" className="text-xs text-destructive">
                {gt("This style name is already in use.")}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  ["family", gt("Video type")],
                  ["pace", gt("Editing rhythm")],
                  ["typeface", gt("Typeface")],
                  ["entrance", gt("Caption animation")],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="grid gap-1.5 font-medium">
                  {label}
                  <select
                    className={selectClass}
                    value={item[key]}
                    onChange={(event) => change({ [key]: event.currentTarget.value })}
                  >
                    {Object.entries(labels[key]).map(([key, value]) => (
                      <option value={key} key={key}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {(
                [
                  ["accent", gt("Accent color")],
                  ["background", gt("Background color")],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2 font-medium"
                >
                  {label}
                  <input
                    type="color"
                    className="h-8 w-12 cursor-pointer rounded border border-border bg-transparent"
                    value={item[key]}
                    onChange={(event) => change({ [key]: event.currentTarget.value })}
                  />
                </label>
              ))}
            </div>
            <fieldset className="grid gap-2 rounded-lg border border-border p-3">
              <legend className="px-1 font-medium">{gt("Save as")}</legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="placement"
                  checked={!item.standalone}
                  onChange={() => change({ standalone: false })}
                />
                {gt("Style for {type} · available for auto selection", {
                  type: families[item.family],
                })}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="placement"
                  checked={item.standalone}
                  onChange={() => change({ standalone: true })}
                />
                {gt("Separate template in My templates")}
              </label>
            </fieldset>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {gt("Could not save styles on this device.")}
              </p>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          {existing && (
            <Button
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                if (!confirm) setConfirm(true);
                else if (deleteLook(item.id)) onClose();
                else setError(true);
              }}
            >
              {confirm ? gt("Confirm deletion") : gt("Delete style")}
            </Button>
          )}
          <Button variant="outline" onClick={() => onClose()}>
            {gt("Cancel")}
          </Button>
          <Button
            variant="motion"
            disabled={!item.name.trim() || duplicate}
            onClick={() => {
              const next = {
                ...item,
                durations: keep ? item.durations : [],
                name: item.name.trim(),
              };
              if (saveLook(next)) onClose(next);
              else setError(true);
            }}
          >
            {gt("Save")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function MewqReferenceLook({
  rows,
  portrait,
}: {
  rows: readonly Shot[];
  portrait: () => boolean;
}) {
  const gt = useGT();
  const [initial, setInitial] = useState<SavedLook>();
  const [saved, setSaved] = useState<SavedLook>();
  const [sampling, setSampling] = useState(false);
  const job = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel pending local thumbnail decoding if the editor closes.
  useEffect(() => () => job.current?.abort(), []);
  const looks = useMotionLooks();
  async function sample() {
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    setSampling(true);
    const vertical = portrait();
    const result = await sampleReferenceStyle(rows, controller.signal).catch(() => null);
    if (controller.signal.aborted) return;
    setSampling(false);
    if (!result) return;
    const base = gt("Reference style");
    let name = base;
    for (let i = 2; looks.some((other) => other.name === name); i++) name = base + " " + i;
    setInitial({
      ...result,
      id: randomUUID(),
      name,
      family: "edit",
      typeface: "sans",
      entrance: "rise",
      description: "",
      standalone: false,
      durations: selectedDurations(rows),
      portrait: vertical,
    });
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={sampling || !rows.some((row) => row.selected)}
        onClick={() => void sample()}
      >
        <BookmarkPlusIcon />
        {gt("Save reference style")}
      </Button>
      {saved && (
        <span role="status" className="flex min-w-0 items-center gap-1 text-xs text-mewq-accent">
          <CheckIcon className="size-4" />
          {gt("Saved to My templates · {name}", { name: saved.name })}
        </span>
      )}
      {initial && (
        <MewqLookEditor
          initial={initial}
          onClose={(value) => {
            setInitial(undefined);
            if (value) setSaved(value);
          }}
        />
      )}
    </div>
  );
}

export function MewqLookReply({
  look,
  snapshot,
}: {
  look: MotionLook;
  snapshot?: LookSnapshot | undefined;
}) {
  const gt = useGT();
  const families = useLookFamilies();
  const [edit, setEdit] = useState<SavedLook>();
  const looks = useMotionLooks();
  const same = looks.find((other) => other.name === look.name && other.family === look.family);
  const saved =
    same &&
    same.accent === look.accent &&
    same.background === look.background &&
    same.pace === look.pace &&
    same.typeface === look.typeface &&
    same.entrance === look.entrance &&
    same.description === look.description &&
    (!snapshot ||
      (same.portrait === snapshot.portrait &&
        JSON.stringify(same.durations) === JSON.stringify(snapshot.durations)));
  const fresh = () => ({
    ...look,
    id: randomUUID(),
    standalone: false,
    portrait: snapshot?.portrait ?? true,
    durations: snapshot?.durations ?? [],
  });
  return (
    <div className="my-2 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm">
      <Swatch look={look} />
      <div className="min-w-40 flex-1 wrap-anywhere">
        <p className="font-medium">
          {families[look.family]} · {look.name}
        </p>
        {look.description && <p className="text-xs text-muted-foreground">{look.description}</p>}
      </div>
      {saved ? (
        <span className="text-xs text-mewq-accent">
          {gt("Saved to My templates · {name}", { name: same.name })}
        </span>
      ) : (
        <Button
          size="sm"
          variant="motion"
          onClick={() => {
            setEdit(fresh());
          }}
        >
          <BookmarkPlusIcon />
          {gt("Save style")}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        onClick={() => setEdit(saved ? same : { ...fresh(), standalone: true })}
      >
        <PaletteIcon />
        {saved ? gt("Edit style") : gt("Separate template")}
      </Button>
      {edit && (
        <MewqLookEditor
          initial={edit}
          existing={edit.id === same?.id}
          onClose={() => setEdit(undefined)}
        />
      )}
    </div>
  );
}
