import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowRightIcon, MessageSquareIcon, PenLineIcon, PlayIcon } from "lucide-react";
import { useState } from "react";
import { isElectron } from "../../env";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import type { MotionSeriesPreset } from "./motionCreationRecipe";
import { RecentCreations } from "./MewqVideoLibrary";

export type HomeAction = "reference" | "templates" | "chat";

export function MewqHome({
  onStart,
  connecting = false,
  seriesPresets = [],
  onNextSeriesEpisode,
}: {
  readonly onStart: (action: HomeAction, prompt?: string) => void;
  readonly connecting?: boolean;
  readonly seriesPresets?: readonly MotionSeriesPreset[];
  readonly onNextSeriesEpisode?: ((presetId: string) => void) | undefined;
}) {
  const gt = useGT();
  const [prompt, setPrompt] = useState("");
  const startChat = () => onStart("chat", prompt.trim() || undefined);
  const heroes = [
    {
      id: "templates",
      title: gt("Use a template"),
      subtitle: gt("Use your own content to make a video in minutes."),
      action: gt("Choose template"),
    },
    {
      id: "reference",
      title: gt("Reference remake"),
      subtitle: gt("Upload a reference and make your own version."),
      action: gt("Start remake"),
    },
  ] as const;
  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} />
      <div className="@container scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[94rem] space-y-4 px-4 pt-2 pb-10 @3xl:space-y-5 @3xl:px-7 @6xl:px-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight @3xl:text-3xl">
              <T>What video would you like to make today?</T>
            </h1>
            <Button variant="motion" size="lg" onClick={startChat}>
              <MessageSquareIcon />
              <T>Professional chat</T>
              <ArrowRightIcon />
            </Button>
          </div>
          <div className="grid gap-4 @2xl:grid-cols-2">
            {heroes.map(({ id, title, subtitle, action }) => (
              <article
                key={id}
                className="relative isolate flex min-h-44 flex-col items-start justify-end gap-2 overflow-hidden rounded-xl border border-border bg-mewq-monitor p-5 text-white focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring @4xl:aspect-[2.65/1] @4xl:p-6 @6xl:p-7"
              >
                <img
                  alt=""
                  src={"/mewq-samples/" + id + ".webp"}
                  className="absolute inset-0 -z-20 size-full object-cover"
                />
                <div className="absolute inset-0 -z-10 bg-linear-to-tr from-black/90 via-black/30 to-transparent" />
                <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold @3xl:text-2xl">
                  {title}
                  {id === "templates" ? (
                    <span className="rounded-full bg-mewq-accent px-2 py-1 text-xs font-medium text-mewq-accent-foreground">
                      <T>Recommended</T>
                    </span>
                  ) : null}
                </h2>
                <p className="text-sm text-white/95">{subtitle}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Button
                    variant={id === "templates" ? "motion" : "media-close"}
                    disabled={id === "reference" && connecting}
                    onClick={() => onStart(id)}
                  >
                    {id === "reference" && connecting ? gt("Connecting…") : action}
                    <ArrowRightIcon />
                  </Button>
                </div>
              </article>
            ))}
          </div>
          <form
            className="flex items-center gap-3 rounded-xl border border-mewq-accent/20 bg-mewq-accent/5 px-4 py-3 focus-within:border-mewq-accent"
            onSubmit={(event) => {
              event.preventDefault();
              startChat();
            }}
          >
            <PenLineIcon aria-hidden className="size-5 shrink-0 text-mewq-accent" />
            <Input
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder={gt("Describe the video you want to make…")}
              aria-label={gt("Describe the video you want to make…")}
            />
            <Button type="submit" variant="motion" size="icon" aria-label={gt("Continue")}>
              <ArrowRightIcon />
            </Button>
          </form>
          {seriesPresets.length > 0 && onNextSeriesEpisode ? (
            <section className="space-y-2.5 pt-1">
              <h2 className="text-base font-semibold">
                <T>Continue a series</T>
              </h2>
              <div className="flex flex-wrap gap-2">
                {seriesPresets.slice(0, 6).map((preset) => (
                  <Button
                    key={preset.id}
                    size="sm"
                    variant="outline"
                    onClick={() => onNextSeriesEpisode(preset.id)}
                  >
                    <PlayIcon />
                    {gt("{name} · Next EP{episode}", {
                      name: preset.name,
                      episode: String(preset.episodeNumber + 1).padStart(2, "0"),
                    })}
                  </Button>
                ))}
              </div>
            </section>
          ) : null}
          <section className="space-y-3 pt-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">
                <T>Recent creations</T>
              </h2>
              <Link
                to="/motion/$section"
                params={{ section: "videos" }}
                className="text-sm text-muted-foreground hover:text-foreground"
              >
                <T>View all</T>
              </Link>
            </div>
            <RecentCreations />
          </section>
        </div>
      </div>
    </SidebarInset>
  );
}
