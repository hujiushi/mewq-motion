import {
  MOTION_FPS,
  MOTION_MAX_CAPTION_CHARS,
  MOTION_MAX_CAPTIONS,
  MOTION_MAX_FRAMES,
  type MotionAudioClip,
  type MotionCaption,
  type MotionCaptionStyle,
  type MotionTranscribeCaptions,
} from "@t3tools/contracts";
import {
  formatMotionSrt,
  motionCaptionClock,
  motionFrameMs,
  parseMotionSrt,
  type PlacedMotionCaption,
} from "@t3tools/shared/motionCaptions";
import { T, useGT } from "gt-react";
import { DownloadIcon, PlusIcon, Trash2Icon, UploadIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { randomUUID } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { captionReadability } from "./captionReadability.logic";

interface CaptionsProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly captions: readonly MotionCaption[];
  readonly captionStyle?: MotionCaptionStyle | undefined;
  readonly onStyle?: ((style: MotionCaptionStyle) => void) | undefined;
  readonly placed: readonly PlacedMotionCaption[];
  readonly audio: readonly MotionAudioClip[];
  readonly selectedAudio: string | undefined;
  readonly selectedCue: string | null;
  readonly onSelectCue: (id: string | null) => void;
  readonly frame: number;
  readonly total: number;
  readonly title: string;
  readonly disabled: boolean;
  readonly onSeek: (frame: number) => void;
  readonly onChange: (
    update: (captions: readonly MotionCaption[]) => readonly MotionCaption[],
  ) => boolean;
  readonly onGenerate: (
    action: MotionTranscribeCaptions,
    signal: AbortSignal,
  ) => Promise<readonly MotionCaption[]>;
}

type Draft = { text: string; start: string; end: string };
const captionModels = { small: "Whisper Small", base: "Whisper Base" } as const;
const draftFor = (cue: MotionCaption): Draft => ({
  text: cue.text,
  start: (cue.startMs / 1000).toFixed(3),
  end: (cue.endMs / 1000).toFixed(3),
});

export function MewqCaptionsInspector(props: CaptionsProps) {
  const gt = useGT();
  const titleId = useId();
  const [chosenVoice, setChosenVoice] = useState<{
    id: string | null;
    anchor: string | undefined;
  }>();
  const [model, setModel] = useState<MotionTranscribeCaptions["model"]>("small");
  const [language, setLanguage] = useState<MotionTranscribeCaptions["language"]>("zh");
  const [glossary, setGlossary] = useState("");
  const [operation, setOperation] = useState<"transcribing" | "importing" | null>(null);
  const pending = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancel media work when its cut editor unmounts.
  useEffect(() => () => pending.current?.abort(), []);
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const [candidate, setCandidate] = useState<{
    sourceId: string;
    label: string;
    cues: readonly MotionCaption[];
  } | null>(null);
  const [draft, setDraft] = useState<{ id: string; value: Draft }>();
  const picker = useRef<HTMLInputElement>(null);
  const voices = props.audio.filter(({ lane }) => lane === "voice");
  const voice =
    voices.find(
      ({ id }) => chosenVoice?.anchor === props.selectedAudio && id === chosenVoice?.id,
    ) ??
    voices.find(({ id }) => id === props.selectedAudio) ??
    voices[0];
  const cue = props.captions.find(({ id }) => id === props.selectedCue);
  const displayed = captionReadability(props.placed);
  const hints = { brief: gt("Too brief"), dense: gt("Too much text for the duration") };
  const current = cue && (draft?.id === cue.id ? draft.value : draftFor(cue));
  const disabled = props.disabled || operation !== null;
  const languageLabel =
    language === "zh" ? gt("Chinese") : language === "en" ? gt("English") : gt("Detect language");
  const style = props.captionStyle ?? "white";
  const styleLabels = { white: gt("White outline"), gold: gt("Warm gold") };

  function append(items: readonly MotionCaption[], replaceSourceId?: string) {
    let exceedsLimit = false;
    const saved = props.onChange((current) => {
      const previous =
        replaceSourceId === undefined
          ? current
          : current.filter(({ sourceId }) => sourceId !== replaceSourceId);
      exceedsLimit = items.length + previous.length > MOTION_MAX_CAPTIONS;
      return exceedsLimit ? current : [...previous, ...items];
    });
    if (!saved) {
      setMessage({
        text: exceedsLimit
          ? gt("The subtitle track has reached its limit.")
          : gt("Timeline operation failed."),
        error: true,
      });
      return false;
    }
    props.onSelectCue(items[0]?.id ?? null);
    setDraft(undefined);
    return true;
  }

  async function generate() {
    if (!voice || pending.current || props.disabled) return;
    const controller = new AbortController();
    pending.current = controller;
    setOperation("transcribing");
    setCandidate(null);
    setMessage(undefined);
    try {
      const sourceId = voice.captionSourceId ?? voice.id;
      const cues = await props.onGenerate(
        {
          type: "transcribeCaptions",
          path: voice.path,
          sourceId,
          model,
          language,
          ...(glossary.trim() && { glossary: glossary.trim() }),
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!cues.length) {
        setMessage({ text: gt("No speech was detected in this narration."), error: false });
      } else if (props.captions.some((item) => item.sourceId === sourceId)) {
        setCandidate({ sourceId, label: voice.label, cues });
      } else if (append(cues)) {
        setMessage({ text: gt("Subtitles added to the timeline."), error: false });
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      const hint = gt("Local transcription failed. Check the model download and try again.");
      setMessage({ text: cause instanceof Error ? `${hint} ${cause.message}` : hint, error: true });
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setOperation(null);
    }
  }

  async function importSrt(file: File) {
    if (pending.current || props.disabled) return;
    const controller = new AbortController();
    pending.current = controller;
    setOperation("importing");
    try {
      if (file.size > 512 * 1024) throw new Error();
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (controller.signal.aborted) return;
      const items = parseMotionSrt(text, randomUUID);
      if (!items.length) throw new Error();
      if (append(items)) setMessage({ text: gt("SRT subtitles imported."), error: false });
    } catch {
      if (controller.signal.aborted) return;
      setMessage({
        text: gt("Choose a valid UTF-8 SRT file with timecodes within five minutes."),
        error: true,
      });
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setOperation(null);
    }
  }

  function exportSrt() {
    const href = URL.createObjectURL(
      new Blob([formatMotionSrt(props.placed)], { type: "application/x-subrip;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = href;
    a.download = `${props.title.trim().replace(/[\\/:*?"<>|]/g, "_") || "MewQ"}.srt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  function saveCue() {
    if (!cue || !current) return;
    const startMs = Math.round(Number(current.start) * 1000);
    const endMs = Math.round(Number(current.end) * 1000);
    const text = current.text.trim();
    if (
      !text ||
      !current.start.trim() ||
      !current.end.trim() ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs <= startMs ||
      endMs > motionFrameMs(MOTION_MAX_FRAMES)
    ) {
      setMessage({ text: gt("Enter subtitle text and a valid start and end time."), error: true });
      return;
    }
    if (
      !props.onChange((items) =>
        items.map((item) => (item.id === cue.id ? { ...item, startMs, endMs, text } : item)),
      )
    ) {
      setMessage({ text: gt("Timeline operation failed."), error: true });
      return;
    }
    setDraft(undefined);
    setMessage(undefined);
  }

  return (
    <section
      hidden={!props.open}
      aria-labelledby={titleId}
      className="rounded-xl border border-border bg-mewq-inspector p-3"
    >
      <div className="mb-3 flex items-center gap-2">
        <h2 id={titleId} className="flex-1 text-sm font-semibold">
          <T>Subtitles</T>
        </h2>
        {props.onStyle ? (
          <Select
            value={style}
            onValueChange={(next) => {
              if (next) props.onStyle?.(next);
            }}
            disabled={disabled}
          >
            <SelectTrigger size="sm" aria-label={gt("Subtitle style")}>
              <SelectValue>{styleLabels[style]}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {(["white", "gold"] as const).map((item) => (
                <SelectItem key={item} value={item}>
                  {styleLabels[item]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("Close", { context: "button, closes the panel" })}
          onClick={() => props.onOpenChange(false)}
        >
          <XIcon />
        </Button>
      </div>
      <div className="flex flex-col gap-3">
        {props.captions.length ? (
          <div className="grid gap-3">
            {cue && current ? (
              <div className="space-y-2">
                <Textarea
                  aria-label={gt("Subtitle text")}
                  rows={3}
                  maxLength={MOTION_MAX_CAPTION_CHARS}
                  value={current.text}
                  disabled={disabled}
                  onChange={(event) =>
                    setDraft({
                      id: cue.id,
                      value: { ...current, text: event.currentTarget.value },
                    })
                  }
                />
                <p className="text-xs text-muted-foreground">
                  {cue.sourceId ? (
                    <T>Times are relative to the original narration.</T>
                  ) : (
                    <T>Times are relative to the timeline.</T>
                  )}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(["start", "end"] as const).map((edge) => (
                    <label key={edge} className="grid gap-1 text-xs">
                      {edge === "start" ? <T>Start (seconds)</T> : <T>End (seconds)</T>}
                      <Input
                        size="sm"
                        type="number"
                        min={0}
                        max={300}
                        step={0.001}
                        value={current[edge]}
                        disabled={disabled}
                        onChange={(event) =>
                          setDraft({
                            id: cue.id,
                            value: { ...current, [edge]: event.currentTarget.value },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="xs"
                    variant="motion"
                    disabled={disabled || draft?.id !== cue.id}
                    onClick={saveCue}
                  >
                    <T>Save subtitle</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => {
                      if (!props.onChange((items) => items.filter(({ id }) => id !== cue.id)))
                        return;
                      props.onSelectCue(null);
                      setDraft(undefined);
                    }}
                  >
                    <Trash2Icon />
                    <T>Delete subtitle</T>
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="max-h-36 overflow-auto rounded-lg border border-border">
              {props.captions.map((item) => {
                const at = displayed.get(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={item.id === cue?.id}
                    className="flex w-full gap-2 border-b border-border px-2 py-2 text-left text-xs last:border-0 hover:bg-muted aria-pressed:bg-muted"
                    onClick={() => {
                      props.onSelectCue(item.id);
                      setDraft(undefined);
                      if (at) props.onSeek((at.startMs / 1000) * MOTION_FPS);
                    }}
                  >
                    <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                      {at ? motionCaptionClock(at.startMs) : <T>Outside cut</T>}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate">{item.text}</span>
                      {at?.hint ? (
                        <span className="block text-warning-foreground">{hints[at.hint]}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">
          <T>Transcribe a narration track locally, or import subtitles from SRT.</T>
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2 grid">
            <Select
              value={voice?.id ?? null}
              onValueChange={(id) => setChosenVoice({ id, anchor: props.selectedAudio })}
              disabled={disabled || !voices.length}
            >
              <SelectTrigger aria-label={gt("Narration for subtitles")} size="sm">
                <SelectValue placeholder={gt("Import narration first")}>{voice?.label}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {voices.map(({ id, label, startFrame }) => (
                  <SelectItem key={id} value={id}>
                    {label} · {motionCaptionClock(motionFrameMs(startFrame))}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <Select
            value={language}
            onValueChange={(next) => {
              if (next) setLanguage(next);
            }}
            disabled={disabled}
          >
            <SelectTrigger aria-label={gt("Subtitle language")} size="sm">
              <SelectValue>{languageLabel}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value="zh">
                <T>Chinese</T>
              </SelectItem>
              <SelectItem value="en">
                <T>English</T>
              </SelectItem>
              <SelectItem value="auto">
                <T>Detect language</T>
              </SelectItem>
            </SelectPopup>
          </Select>
          <Select
            value={model}
            onValueChange={(next) => {
              if (next) setModel(next);
            }}
            disabled={disabled}
          >
            <SelectTrigger aria-label={gt("Local subtitle model")} size="sm">
              <SelectValue>{captionModels[model]}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value="small">{captionModels.small}</SelectItem>
              <SelectItem value="base">{captionModels.base}</SelectItem>
            </SelectPopup>
          </Select>
        </div>
        <Input
          size="sm"
          aria-label={gt("Names and terms for transcription")}
          placeholder={gt("Names and terms, e.g. Zhou Yu, Red Cliffs")}
          maxLength={180}
          value={glossary}
          disabled={disabled}
          onChange={(event) => setGlossary(event.currentTarget.value)}
        />
        <Button
          size="sm"
          variant="motion"
          disabled={disabled || !voice}
          onClick={() => void generate()}
        >
          <T>Generate subtitles</T>
        </Button>
        {operation === "transcribing" ? (
          <div className="space-y-1.5">
            <p role="status" className="text-xs text-muted-foreground">
              <T>Transcribing on this computer. The first run may download the model.</T>
            </p>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                pending.current?.abort();
                pending.current = null;
                setOperation(null);
              }}
            >
              <T>Cancel</T>
            </Button>
          </div>
        ) : null}
        {message ? (
          <p
            role={message.error ? "alert" : "status"}
            className={message.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
          >
            {message.text}
          </p>
        ) : null}
        {candidate ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block wrap-anywhere font-medium">{candidate.label}</span>
              <T>Replace the existing subtitles for this narration?</T>
            </span>
            <Button
              size="xs"
              variant="motion"
              disabled={disabled}
              onClick={() => {
                if (append(candidate.cues, candidate.sourceId)) setCandidate(null);
              }}
            >
              <T>Replace subtitles</T>
            </Button>
            <Button size="xs" variant="outline" onClick={() => setCandidate(null)}>
              <T>Keep existing</T>
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <input
            hidden
            ref={picker}
            type="file"
            accept=".srt,application/x-subrip"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importSrt(file);
            }}
          />
          <Button
            size="xs"
            variant="outline"
            disabled={disabled}
            onClick={() => picker.current?.click()}
          >
            <UploadIcon />
            <T>Import SRT</T>
          </Button>
          <Button size="xs" variant="outline" disabled={!props.placed.length} onClick={exportSrt}>
            <DownloadIcon />
            <T>Export SRT</T>
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={disabled || props.total === 0}
            onClick={() => {
              const duration = motionFrameMs(props.total);
              const startMs = Math.min(duration - 1, motionFrameMs(props.frame));
              append([
                {
                  id: randomUUID(),
                  startMs,
                  endMs: Math.min(duration, startMs + 2000),
                  text: gt("New subtitle"),
                },
              ]);
            }}
          >
            <PlusIcon />
            <T>Add subtitle at playhead</T>
          </Button>
        </div>
      </div>
    </section>
  );
}
