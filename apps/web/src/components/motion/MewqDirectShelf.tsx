import { useGT } from "gt-react";
import { Layers3Icon, PlayIcon, Settings2Icon } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { MewqDirectResult, useDirectMovie } from "./MewqDirectResult";
import { MewqDirectMedia } from "./MewqDirectMedia";
import { MewqLookEditor, MewqLookPicker, Swatch, useLookFamilies } from "./MewqLookControls";
import { splitMedia, type DirectVideo } from "./motionDirectPlan";
import { chooseLook, directFamily, lookPrompt, shotsFromLook, type SavedLook } from "./motionLooks";
import { saveLook, useMotionLooks } from "./useMotionLooks";

function useDirectTemplates() {
  const gt = useGT();
  return {
    moon: {
      title: gt("Why does the Moon change shape?"),
      portrait: false,
      lines: [
        gt("The Sun lights up half of the Moon."),
        gt("As the Moon orbits Earth, we see more of its lit side."),
        gt("After the full moon, the visible bright area shrinks."),
        gt("The phase depends on our viewing angle, not Earth’s shadow."),
      ],
    },
    wave: {
      title: gt("How does sound travel?"),
      portrait: true,
      lines: [
        gt("Sound begins with a vibration."),
        gt("It pushes the air, creating dense and sparse regions."),
        gt("Air particles move back and forth as the wave moves forward."),
        gt("The higher the frequency, the higher the pitch."),
      ],
    },
    pulse: {
      title: gt("Stellar pulse"),
      portrait: true,
      lines: [
        gt("Following a trail of light"),
        gt("I hear the stars breathe"),
        gt("Through the silent night"),
        gt("Back to the first beat"),
      ],
    },
    drive: {
      title: gt("Neon highway"),
      portrait: false,
      lines: [
        gt("Chasing the sunset"),
        gt("The city slips behind us"),
        gt("Every light comes on"),
        gt("Next stop, dawn"),
      ],
    },
    cut: { title: "", portrait: true, lines: [] },
  };
}

const covers = ["moon", "wave", "pulse", "drive"] as const;
interface DirectDraft {
  readonly style: DirectVideo["style"];
  readonly title: string;
  readonly captions: string;
  readonly portrait: boolean;
  readonly selection: string;
  readonly files: readonly File[];
}

export function MewqDirectShelf({
  personal = false,
  onAsk,
}: {
  personal?: boolean;
  onAsk?: ((prompt: string) => void) | undefined;
}) {
  const gt = useGT();
  const templates = useDirectTemplates();
  const families = useLookFamilies();
  const looks = useMotionLooks();
  const [showSaved, setShowSaved] = useState(false);
  const [editing, setEditing] = useState<SavedLook>();
  const [draft, setDraft] = useState<DirectDraft>();
  const direct = useDirectMovie();
  const saved = personal || (showSaved && looks.length > 0);
  if (personal && !looks.length) return null;
  function makeDraft(style: DirectDraft["style"], look?: SavedLook): DirectDraft {
    const template = templates[style];
    return {
      style,
      title: template.title,
      captions: template.lines.join("\n"),
      portrait: look?.portrait ?? template.portrait,
      selection: look?.id ?? "auto",
      files: [],
    };
  }
  function change(next: Partial<DirectDraft>) {
    if (draft) setDraft({ ...draft, ...next });
  }
  function settings(next: DirectDraft) {
    const { style, title, captions, files, selection, portrait } = next;
    const { songs, visuals } = splitMedia(files);
    const look = chooseLook(looks, directFamily(style), selection, title);
    const lines = captions.trim() ? captions.split("\n").map((line) => line.trim()) : [];
    const shots =
      look?.family === "edit" && look.durations.length ? shotsFromLook(look) : undefined;
    const spec: DirectVideo = {
      style,
      title: title.trim(),
      lines,
      portrait,
      music: songs[0],
      media: visuals,
      shots,
      look,
    };
    const error =
      songs.length > 1
        ? gt("Keep one audio file for local rendering.")
        : visuals.length + songs.length !== files.length
          ? gt("Choose photos, video clips or music.")
          : lines.length > 12 || lines.some((line) => Array.from(line).length > 88)
            ? gt("Use up to 12 lines of 88 characters each.")
            : directFamily(style) === "science" && lines.length !== 4
              ? gt("Use four lines, one for each stage of the animation.")
              : null;
    return { spec, error, look };
  }
  function renderNow(next: DirectDraft) {
    setDraft(next);
    const { spec, look } = settings(next);
    if (look && next.selection === look.id && !look.standalone)
      saveLook({ ...look, uses: (look.uses ?? 0) + 1 });
    void direct.generate(spec);
  }
  const options = draft && settings(draft);
  const family = draft && directFamily(draft.style);
  const requiresMedia = draft?.style === "cut" && !options?.spec.media.length;
  return (
    <section className="@container grid min-w-0 gap-3" aria-label={gt("One-click videos")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold">
          {saved ? gt("My saved styles") : gt("One-click videos")}
        </h2>
        <span className="text-xs text-muted-foreground">
          {gt("Rendered on this device · No AI setup")}
        </span>
        {!personal && looks.length > 0 && (
          <Button
            className="ml-auto"
            size="sm"
            variant="outline"
            onClick={() => setShowSaved(!showSaved)}
          >
            <Layers3Icon />
            {showSaved ? gt("Built-in videos") : gt("My styles · {count}", { count: looks.length })}
          </Button>
        )}
      </div>
      {saved ? (
        <div className="grid gap-2 @xl:grid-cols-2 @5xl:grid-cols-3">
          {looks.map((look) => (
            <article
              key={look.id}
              className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3"
            >
              <Swatch look={look} />
              <div className="min-w-16 flex-1">
                <h3 className="truncate font-semibold">{look.name}</h3>
                <p className="text-xs text-muted-foreground">
                  {families[look.family]} ·{" "}
                  {look.standalone ? gt("Separate template") : gt("Auto selection")}
                </p>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt("Edit {name}", { name: look.name })}
                onClick={() => setEditing(look)}
              >
                <Settings2Icon />
              </Button>
              <Button
                size="sm"
                variant="motion"
                onClick={() =>
                  setDraft(
                    makeDraft(
                      look.family === "science"
                        ? "moon"
                        : look.family === "music"
                          ? "pulse"
                          : "cut",
                      look,
                    ),
                  )
                }
              >
                {gt("Use style")}
              </Button>
            </article>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
          {covers.map((style) => {
            const { title, portrait } = templates[style];
            const look = chooseLook(looks, directFamily(style), "auto", title);
            return (
              <article
                key={style}
                className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card"
              >
                <button
                  type="button"
                  className="group relative isolate block aspect-video cursor-pointer overflow-hidden text-left text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  aria-label={gt("Customize {name}", { name: title })}
                  onClick={() => setDraft(makeDraft(style))}
                >
                  <img
                    src={"/mewq-samples/direct-" + style + ".webp"}
                    alt=""
                    className="absolute inset-0 -z-10 size-full object-cover"
                  />
                  <span className="absolute top-2 left-2 rounded-md bg-black/55 px-2 py-1 text-2xs font-medium">
                    {families[directFamily(style)]}
                  </span>
                  <span className="absolute right-2 bottom-2 rounded-md bg-black/55 px-1.5 py-0.5 text-2xs tabular-nums">
                    {portrait ? "9:16" : "16:9"} · {gt("{seconds} s", { seconds: 16 })}
                  </span>
                </button>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <h3 className="text-sm leading-snug font-semibold">{title}</h3>
                  {look && (
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      <Swatch look={look} />
                      <span className="truncate">{look.name}</span>
                    </span>
                  )}
                  <div className="mt-auto flex flex-wrap items-center gap-1.5">
                    <Button
                      className="flex-1"
                      size="sm"
                      variant="motion"
                      aria-label={gt("Generate {name}", { name: title })}
                      onClick={() => renderNow(makeDraft(style))}
                    >
                      <PlayIcon />
                      {gt("Generate now")}
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={gt("Edit {name}", { name: title })}
                      title={gt("Customize")}
                      onClick={() => setDraft(makeDraft(style))}
                    >
                      <Settings2Icon />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {editing && (
        <MewqLookEditor existing initial={editing} onClose={() => setEditing(undefined)} />
      )}
      {direct.result ? (
        <MewqDirectResult
          result={direct.result}
          onClose={() => {
            direct.reset();
            setDraft(undefined);
          }}
          onEdit={direct.reset}
        />
      ) : (
        draft &&
        options &&
        family && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) setDraft(undefined);
            }}
          >
            <DialogPopup className="sm:max-w-xl">
              <DialogHeader>
                <DialogTitle>{families[family]}</DialogTitle>
                <DialogDescription>
                  {family === "science"
                    ? gt(
                        "Edit the four captions or choose another animation. The built-in demonstration stays on its original topic.",
                      )
                    : family === "music"
                      ? gt(
                          "Use the animation or add photos and AI clips for beat cuts. The soundtrack replaces clip audio.",
                        )
                      : gt("Add your own footage. The soundtrack replaces clip audio.")}
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
                <div className="grid gap-3 text-sm">
                  {family !== "edit" && (
                    <div className="grid grid-cols-2 gap-2">
                      {covers
                        .filter((id) => directFamily(id) === family)
                        .map((id) => (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={draft.style === id}
                            className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-border p-1.5 text-left text-xs font-medium aria-pressed:border-mewq-accent aria-pressed:bg-mewq-accent/5"
                            onClick={() => {
                              if (id === draft.style) return;
                              const template = templates[id];
                              change({
                                style: id,
                                title: template.title,
                                captions: template.lines.join("\n"),
                              });
                            }}
                          >
                            <img
                              alt=""
                              className="aspect-video w-1/3 rounded"
                              src={"/mewq-samples/direct-" + id + ".webp"}
                            />
                            {templates[id].title}
                          </button>
                        ))}
                    </div>
                  )}
                  <MewqLookPicker
                    family={family}
                    selection={draft.selection}
                    onSelect={(selection) =>
                      change({
                        selection,
                        portrait:
                          chooseLook(looks, family, selection, draft.title)?.portrait ??
                          templates[draft.style].portrait,
                      })
                    }
                    subject={draft.title}
                  />
                  <div className="flex gap-2">
                    {([true, false] as const).map((value) => (
                      <Button
                        key={String(value)}
                        variant={draft.portrait === value ? "motion" : "outline"}
                        size="sm"
                        className="flex-1"
                        aria-pressed={draft.portrait === value}
                        onClick={() => change({ portrait: value })}
                      >
                        {value ? gt("Portrait") : gt("Landscape")} · {value ? "9:16" : "16:9"}
                      </Button>
                    ))}
                  </div>
                  <label className="grid gap-1.5 font-medium">
                    {gt("Video title")}
                    <Input
                      value={draft.title}
                      maxLength={40}
                      onValueChange={(title) => change({ title })}
                    />
                  </label>
                  <label className="grid gap-1.5 font-medium">
                    {family === "science"
                      ? gt("Captions · 4 lines")
                      : gt("Lyrics or captions · optional")}
                    <Textarea
                      rows={4}
                      value={draft.captions}
                      maxLength={1100}
                      onChange={(event) => change({ captions: event.currentTarget.value })}
                    />
                  </label>
                  <MewqDirectMedia
                    song={family === "science"}
                    label={
                      family === "science"
                        ? gt("Replace music (optional)")
                        : gt("Add photos, video or music")
                    }
                    files={draft.files}
                    onChange={(files) => change({ files })}
                  />
                  {options.spec.shots && (
                    <p className="text-xs text-muted-foreground">
                      {gt("Keeps the timing of {count} selected shots.", {
                        count: options.spec.shots.length,
                      })}
                    </p>
                  )}
                  {options.error && (
                    <p role="alert" className="text-xs text-destructive">
                      {options.error}
                    </p>
                  )}
                </div>
              </DialogPanel>
              <DialogFooter>
                {onAsk && options.look && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (!options.look) return;
                      onAsk(
                        [
                          lookPrompt(options.look),
                          "Create an original editable video on this new subject: " + draft.title,
                          "Aspect ratio: " + (draft.portrait ? "9:16" : "16:9"),
                        ].join("\n"),
                      );
                    }}
                    disabled={!draft.title.trim()}
                  >
                    {gt("New topic with AI")}
                  </Button>
                )}
                <Button
                  variant="motion"
                  disabled={Boolean(options.error) || requiresMedia}
                  onClick={() => renderNow(draft)}
                >
                  <PlayIcon />
                  {gt("Generate now")}
                </Button>
              </DialogFooter>
            </DialogPopup>
          </Dialog>
        )
      )}
    </section>
  );
}
