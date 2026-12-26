import { scopeProjectRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { openCommandPalette } from "../../commandPaletteBus";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useAllEnvironmentShellsBootstrapped, useProjects } from "../../state/entities";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { MewqHome, type HomeAction } from "./MewqHome";
import { advanceSeriesPresetEpisode, useMotionSeriesPresets } from "./motionCreationRecipe";
import { Button } from "../ui/button";
import { ArrowLeftIcon } from "lucide-react";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { isElectron } from "../../env";

import { useComposerDraftStore, type DraftId } from "~/composerDraftStore";

const referenceDrafts = new Map<string, DraftId>();
const LocalReference = lazy(async () => ({
  default: (await import("./MewqReference")).MewqReference,
}));

export function MotionLanding() {
  const gt = useGT();
  const navigate = useNavigate();
  const { defaultProjectRef, defaultProjectFallbackReady, handleNewThread } = useHandleNewThread();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const projects = useProjects().filter(
    (project) => project.archivedAt == null && !project.isScratch,
  );
  const [localReference, setLocalReference] = useState(false);
  const [opening, setOpening] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records the home-ready performance mark once when MotionLanding mounts
  useEffect(() => {
    const mark = "mewq.home.local-ready";
    if (!performance.getEntriesByName(mark).length) performance.mark(mark);
  }, []);
  const connecting =
    (!defaultProjectRef && !defaultProjectFallbackReady) || (!bootstrapped && !projects.length);
  async function start(action: HomeAction, prompt?: string) {
    if (opening) return;
    if (action === "templates") {
      await navigate({ to: "/motion/$section", params: { section: "start" } });
      return;
    }
    const project =
      projects.find(
        (project) =>
          defaultProjectRef &&
          scopedProjectKey(scopeProjectRef(project.environmentId, project.id)) ===
            scopedProjectKey(defaultProjectRef),
      ) ?? projects[0];
    if (connecting) {
      toastManager.add({ type: "info", title: gt("Connecting…") });
      return;
    }
    if (!project && action === "reference") {
      setLocalReference(true);
      return;
    }
    if (!project) {
      openCommandPalette({ open: "add-project" });
      return;
    }
    setOpening(true);
    let failure: "warning" | "error" | null = null;
    try {
      const ref = scopeProjectRef(project.environmentId, project.id);
      const key = scopedProjectKey(ref);
      const draftId = action === "reference" ? referenceDrafts.get(key) : undefined;
      const draft = draftId && useComposerDraftStore.getState().getDraftSession(draftId);
      if (
        draftId &&
        draft &&
        !draft.promotedTo &&
        draft.environmentId === project.environmentId &&
        draft.projectId === project.id
      ) {
        await navigate({
          to: "/draft/$draftId",
          params: { draftId },
          state: { motionLaunch: "reference" },
        });
      } else {
        const opened = await handleNewThread(ref, {
          freshDraft: true,
          motionLaunch: action,
          ...(prompt ? { prompt } : {}),
        });
        if (opened && action === "reference") referenceDrafts.set(key, opened.draftId);
        if (!opened) failure = "warning";
      }
    } catch {
      failure = "error";
    }
    setOpening(false);
    if (failure) {
      toastManager.add({
        type: failure,
        title: gt("Could not open the workspace. Try again."),
      });
    }
  }
  const activeProject =
    projects.find(
      (project) =>
        defaultProjectRef &&
        scopedProjectKey(scopeProjectRef(project.environmentId, project.id)) ===
          scopedProjectKey(defaultProjectRef),
    ) ?? projects[0];
  const seriesPresets = useMotionSeriesPresets(
    activeProject?.environmentId ?? projects[0]?.environmentId ?? ("" as never),
    activeProject?.id ?? null,
  );
  async function launchSeriesNext(presetId: string) {
    if (!activeProject || opening) return;
    const ref = scopeProjectRef(activeProject.environmentId, activeProject.id);
    const next = advanceSeriesPresetEpisode(ref, presetId);
    if (!next) return;
    setOpening(true);
    let failed = false;
    try {
      const opened = await handleNewThread(ref, {
        freshDraft: true,
        prompt: next.promptPrefix,
        ...(next.draft ? { mewqMotion: next.draft } : {}),
      });
      if (!opened) failed = true;
    } catch {
      failed = true;
    }
    setOpening(false);
    if (failed) {
      toastManager.add({
        type: "error",
        title: gt("Could not open the workspace. Try again."),
      });
    }
  }
  if (localReference)
    return (
      <SidebarInset className="h-dvh min-w-0">
        <WorkspacePageHeader electron={isElectron}>
          <Button variant="ghost" size="sm" onClick={() => setLocalReference(false)}>
            <ArrowLeftIcon />
            {gt("Back to home")}
          </Button>
        </WorkspacePageHeader>
        <Suspense fallback={<p role="status">{gt("Loading…")}</p>}>
          <LocalReference draftKey="local:motion-reference" />
        </Suspense>
      </SidebarInset>
    );
  return (
    <MewqHome
      onStart={start}
      connecting={connecting}
      seriesPresets={activeProject ? seriesPresets : []}
      onNextSeriesEpisode={activeProject ? (id) => void launchSeriesNext(id) : undefined}
    />
  );
}
