import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  EnvironmentId,
  IssueTrackerKind,
  MOTION_PROTOCOL_VERSION,
  ORCHESTRATION_V2_WS_METHODS,
  RunId,
  ThreadId,
  WS_METHODS,
  type IssueDetail,
  type IssueRef,
  type ThreadIssueLink,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { motionSessionDirectory } from "@t3tools/shared/motionPaths";
import {
  compileResolvedKeybindingsConfig,
  mergeWithDefaultKeybindings,
} from "@t3tools/shared/keybindings";
import type * as Context from "effect/Context";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { selectThreadDiffPanelSelection, useDiffPanelStore } from "~/diffPanelStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import stylesheet from "~/index.css?inline";
import { environmentContextRecord } from "~/lib/composerContextRecords";
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
import { usePromptStashStore } from "~/promptStashStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentThreadDetails } from "~/state/threads";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerAssetUrls,
  answerRpc,
  assistantItem,
  dispatchedCommands,
  emitThreadEvent,
  hasPendingAssetUrl,
  installFakeEnvironment,
  rejectPendingCommand,
  threadWithHistory,
  threadWithQuestion,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, fakeTimers, render } from "../../test/render";

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  ),
  (char) => char.charCodeAt(0),
);

/** Accepts every attachment upload without sending its bytes, until disposed. */
function acceptAttachmentUploads(): Disposable {
  const mint = answerRpc(WS_METHODS.attachmentsCreateUploadUrl, () =>
    Effect.succeed({ attachmentId: "upload-1", relativeUrl: "/upload", expiresAt: 0 }),
  );
  // Sending verifies each ready upload still exists on the server.
  const verify = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({ relativeUrl: "/upload-1", expiresAt: 0 }),
  );
  const status = vi.spyOn(XMLHttpRequest.prototype, "status", "get").mockReturnValue(200);
  const send = vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (
    this: XMLHttpRequest,
  ) {
    queueMicrotask(() => this.dispatchEvent(new ProgressEvent("load")));
  });
  return {
    [Symbol.dispose]: () => {
      send.mockRestore();
      status.mockRestore();
      mint[Symbol.dispose]();
      verify[Symbol.dispose]();
    },
  };
}

// One input event, where typing a key at a time takes seconds on a loaded CI runner.
const insertText = (text: string) => cdp().send("Input.insertText", { text });

/** Holds every call to `method` until `release`, then ends it with `end`, until disposed. */
class LaunchRefused extends Schema.TaggedError<LaunchRefused>()("LaunchRefused", {}) {}

function holdRpc<Input>(method: string, end: Effect.Effect<never, Error>) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls: Input[] = [];
  const answer = answerRpc(method, (input: Input) => {
    calls.push(input);
    return Effect.promise(() => held).pipe(Effect.andThen(end));
  });
  return { calls, release, [Symbol.dispose]: () => answer[Symbol.dispose]() };
}

// The socket is the only fake layer; see test/appScenarios.renders.tsx.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

// Null runs the real compression; a test sets it to hold an image in preparation.
const compression = vi.hoisted(() => ({ gate: null as Promise<void> | null }));
vi.mock(import("~/lib/imageCompression"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    prepareImageForAttachment: async (...args) => {
      await compression.gate;
      return actual.prepareImageForAttachment(...args);
    },
  };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

it("opens a linked Linear issue from an inactive thread's sidebar badge", async () => {
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const first = threadWithHistory("issue-first", 1);
  const linked = threadWithHistory("issue-linked", 1);
  const issueRef = {
    projectId: PROJECT_ID,
    tracker: IssueTrackerKind.make("linear"),
    host: "linear.app",
    scope: "WEB",
    key: "WEB-123",
  } satisfies IssueRef;
  const issue: ThreadIssueLink = {
    ...issueRef,
    url: "https://linear.app/example/issue/WEB-123/add-keyboard-support",
    source: "manual",
    linkedAt: "2026-01-01T00:00:00.000Z",
    displayKey: "#123",
    title: "Add keyboard support",
  };
  const completed = {
    ...issue,
    key: "WEB-124",
    displayKey: "WEB-124",
    url: "https://linear.app/example/issue/WEB-124/keep-tabs-visible",
    title: "Keep tabs visible",
  };
  const grouped = threadWithHistory("issue-grouped", 1);
  using _environment = installFakeEnvironment([
    first,
    {
      ...linked,
      issues: [issue],
      pullRequests: [
        {
          host: "github.com",
          repository: "pingdotgg/t3code",
          number: 124,
          url: "https://github.com/pingdotgg/t3code/pull/124",
          source: "manual",
          linkedAt: "2026-01-01T00:00:00.000Z",
          snapshot: null,
          stack: null,
        },
      ],
    },
    { ...grouped, issues: [completed, issue] },
  ]);
  const liveTitle = "Add keyboard shortcuts to the sidebar";
  using _detail = answerRpc(WS_METHODS.issuesDetail, (input: IssueRef) => {
    const isCompleted = input.key === completed.key;
    expect(input).toEqual({ ...issueRef, key: isCompleted ? completed.key : issue.key });
    return Effect.succeed({
      ...(isCompleted ? completed : issue),
      title: isCompleted ? completed.title : liveTitle,
      author: { login: "sam", name: null, avatarUrl: null },
      state: isCompleted
        ? { category: "closed", closeReason: "completed", name: "Done" }
        : { category: "open", name: "Open" },
      createdAt: issue.linkedAt,
      updatedAt: issue.linkedAt,
      closedAt: null,
      assignees: [],
      labels: [],
      commentCount: 3,
      projectTitle: "render",
      writable: false,
      capabilities: {
        create: false,
        edit: false,
        comment: false,
        labels: false,
        assignees: false,
        reactions: false,
        templates: false,
        linkedPullRequests: false,
        events: false,
        search: false,
      },
      viewerPermissions: {
        setState: false,
        comment: false,
        edit: false,
        labels: false,
        assignees: false,
      },
      states: [],
      viewer: null,
      body: "",
      comments: [],
      commentsCursor: null,
      events: [],
      linkedPullRequests: [],
    } satisfies IssueDetail);
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    motionDeveloperMode: true,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${first.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const badge = page.getByRole("button", {
    name: `Issue ${issue.displayKey}: ${issue.title}, Open`,
  });
  await expect.element(badge).toBeVisible();
  expect(badge.element().querySelector("span")).toHaveClass(/text-emerald-600/);
  expect(badge.element()).toHaveTextContent("123");
  expect(badge.element()).not.toHaveTextContent("#");
  const prBadge = page.getByRole("link", { name: "PR #124, status pending" });
  await expect.element(prBadge).toHaveTextContent("124");
  for (const control of [badge, prBadge]) {
    expect(control.element().querySelector("span")).toHaveClass(
      "contents",
      "text-xs",
      "tabular-nums",
    );
  }
  const groupedBadge = page.getByRole("button", { name: "2 linked issues" });
  await vi.waitFor(() =>
    expect(groupedBadge.element().querySelector("span")).toHaveClass(/text-emerald-600/),
  );
  await userEvent.hover(badge);
  const issueName = `Issue ${issue.displayKey}: ${liveTitle}`;
  const previewLink = page.getByRole("link", { name: issueName });
  await userEvent.hover(previewLink.getByText("sam", { exact: true }));
  await expect.element(previewLink).toBeVisible();
  const contextMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  await act(() => previewLink.element().dispatchEvent(contextMenu));
  expect(contextMenu.defaultPrevented).toBe(false);
  await userEvent.click(badge);
  const issueRow = page
    .getByRole("region", { name: "Linked issues" })
    .getByRole("link", { name: issueName });
  await expect.element(issueRow.getByRole("img", { name: "Open" })).toBeVisible();
  await expect.element(issueRow.getByRole("img", { name: "3 comments" })).toBeVisible();
  await expect.element(issueRow.getByRole("img", { name: "Linear" })).toBeVisible();
  await expect.element(issueRow.getByText(issue.scope, { exact: true })).toBeVisible();
  await userEvent.click(issueRow);
  expect(router.history.location.pathname).toBe(`/${ENVIRONMENT_ID}/${linked.id}`);
  await expect.element(page.getByRole("heading", { name: liveTitle })).toBeVisible();
  await act(() => useRightPanelStore.getState().close(scopeThreadRef(ENVIRONMENT_ID, linked.id)));
  await expect
    .element(
      page.getByRole("region", { name: "Thread details" }).getByRole("link", {
        name: issueName,
        exact: true,
      }),
    )
    .toBeVisible();
});

it("a machine chip stashed in one thread restores with its machine in another", async () => {
  const other = threadWithHistory("thread-stash-restore", 1);
  const asking = threadWithQuestion("thread-stash-question", "Which file should change?");
  using _environment = installFakeEnvironment([other, asking]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-stash-machine");
  const machine = environmentContextRecord(EnvironmentId.make("environment-build"), "Build box");
  const drafts = useComposerDraftStore.getState();
  drafts.setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
    threadId: ThreadId.make("thread-stash-machine"),
  });
  drafts.setPrompt(draftId, "Deploy on ");
  drafts.addEnvironmentContexts(draftId, [machine]);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const editor = page.getByTestId("composer-editor");
  const pressStashShortcut = async () => {
    await userEvent.click(editor);
    await userEvent.keyboard("{ControlOrMeta>}s{/ControlOrMeta}");
  };
  await vi.waitFor(() => expect(editor.element().textContent).toContain("Deploy on"));
  // A draft can't stash until the shell snapshot lists its project.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();
  await pressStashShortcut();
  await vi.waitFor(() => expect(usePromptStashStore.getState().entries).toHaveLength(1));

  // An answer carries no machines, so an open question refuses the restore and keeps the entry.
  await router.navigate({ to: `/${ENVIRONMENT_ID}/${asking.id}` });
  await expect.element(page.getByText("Which file should change?")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /^Stashed prompts/ }));
  await userEvent.click(page.getByRole("button", { name: /^Restore stashed prompt/ }));
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("Stashed machines can't go in an answer"),
  );
  expect(usePromptStashStore.getState().entries).toHaveLength(1);

  await router.navigate({ to: `/${ENVIRONMENT_ID}/${other.id}` });
  await expect.element(page.getByText("Answer 0 for thread-stash-restore.")).toBeVisible();
  await pressStashShortcut();

  await vi.waitFor(() => expect(editor.element().textContent).toContain("Deploy on"));
  expect(
    useComposerDraftStore.getState().getComposerDraft(scopeThreadRef(ENVIRONMENT_ID, other.id))
      ?.environmentContexts,
  ).toEqual([machine]);
  expect(
    useComposerDraftStore.getState().getComposerDraft(draftId)?.environmentContexts ?? [],
  ).toEqual([]);
});

it("a question that opens while a stashed file is checked keeps a machine stash", async () => {
  const thread = threadWithHistory("thread-stash-late-question", 1);
  const asking = threadWithQuestion("thread-stash-late-question", "Which file should change?");
  const [request] = asking.runtimeRequests ?? [];
  const question = asking.items.at(-1);
  if (!request || !question) throw new Error("threadWithQuestion has no question");
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  usePromptStashStore.getState().stashEntry({
    id: "stash-late-question",
    createdAt: "2026-01-01T00:00:00.000Z",
    prompt: "Deploy on ",
    attachments: [],
    files: [
      {
        id: "file-notes",
        name: "notes.txt",
        mimeType: "text/plain",
        sizeBytes: 5,
        attachmentId: "attachment-notes",
        environmentId: ENVIRONMENT_ID,
      },
    ],
    droppedImageNames: [],
    records: [environmentContextRecord(EnvironmentId.make("environment-build"), "Build box")],
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText("Answer 0 for thread-stash-late-question.")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /^Stashed prompts/ }));
  await userEvent.click(page.getByRole("button", { name: /^Restore stashed prompt/ }));

  // The question opens while the restore still waits on the server's file check.
  await vi.waitFor(() => expect(hasPendingAssetUrl()).toBe(true));
  await emitThreadEvent(thread.id, { type: "turn-item.updated", payload: question });
  await emitThreadEvent(thread.id, { type: "runtime-request.updated", payload: request });
  await expect.element(page.getByText("Which file should change?")).toBeVisible();
  await answerAssetUrls();

  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("Stashed machines can't go in an answer"),
  );
  expect(usePromptStashStore.getState().entries).toHaveLength(1);
  usePromptStashStore.getState().takeEntry("stash-late-question");
});

it("a new draft does not load its reserved thread before the server lists it", async () => {
  using _environment = installFakeEnvironment([]);
  using fetchSpy = vi.spyOn(globalThis, "fetch");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-27443");
  const threadId = ThreadId.make("thread-27443");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, { threadId });

  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  // The shell snapshot has arrived once the sidebar lists the project, so the connection is up.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

  const threadRequests = fetchSpy.mock.calls
    .map(([input]) => String(input instanceof Request ? input.url : input))
    .filter((url) => url.includes(`/api/orchestration/threads/${threadId}/`));
  // A 404 here marks the thread deleted, and the view never loads it once the send creates it.
  expect(threadRequests).toEqual([]);
});

it("keeps Motion titlebar controls in separate space and aligns the prompt pickers", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1500, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  using _environment = installFakeEnvironment([]);
  using _projectFile = answerMissingProjectFile();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("motion-layout");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("motion-layout"),
    });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });

  const motion = screen.getByRole("complementary", { name: "Motion workspace" });
  await expect.element(motion).toBeVisible();
  const motionPanel = motion.element().closest<HTMLElement>("[data-preview-panel-mode]")!;
  screen.container.classList.add("wco");
  style.append(".wco { --workspace-native-controls-inset: 144px; }");
  const rect = (name: string) =>
    screen.getByRole("button", { name, exact: true }).element().getBoundingClientRect();
  const chatControls = rect("Toggle right panel");
  expect
    .soft(chatControls.right)
    .toBeLessThanOrEqual(motion.element().getBoundingClientRect().left);
  expect
    .soft(
      motion.getByRole("button", { name: "Color grading" }).element().getBoundingClientRect().right,
    )
    .toBeLessThanOrEqual(window.innerWidth - 144);

  const editor = screen.getByTestId("composer-editor").element();
  const promptLeft =
    editor.getBoundingClientRect().left + parseFloat(getComputedStyle(editor).paddingLeft);
  const template = rect("Select animation template");
  const skill = rect("Select provider skills");
  expect.soft(template.left).toBeCloseTo(promptLeft, 0);
  expect(skill.top).toBeCloseTo(template.top, 0);

  await page.viewport(900, 800);
  expect(getComputedStyle(motionPanel).display).toBe("none");
  await expect
    .element(screen.getByRole("button", { name: "Toggle right panel", exact: true }))
    .toBeVisible();
});

async function checkMotionModelPicker(action: string) {
  const picker = document.querySelector<HTMLElement>(
    "[data-motion-model] [data-chat-provider-model-picker]",
  );
  if (!picker) throw new Error("Missing video workspace model picker");
  const generate = page.getByRole("button", { name: action, exact: true }).element();
  expect(generate.closest("[data-motion-generate]")?.contains(picker)).toBe(true);
  expect(picker.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  await userEvent.click(picker);
  await expect.element(page.getByPlaceholder("Search models...")).toBeVisible();
  if (action === "Generate my version") {
    const search = page.getByPlaceholder("Search models...");
    await search.fill("5.5");
    await page.getByRole("option", { name: /5\.5/ }).click();
    if (search.query()) await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(picker.textContent).toContain("5.5"));
  } else await userEvent.keyboard("{Escape}");
}

function answerMissingProjectFile() {
  return answerRpc(WS_METHODS.projectsReadFile, () =>
    Effect.succeed({
      relativePath: "t3.json",
      contents: "",
      byteLength: 0,
      truncated: false,
      exists: false,
    }),
  );
}

it("opens local editing and Pro chat from the home workspace without losing the draft", async () => {
  const initialDrafts = useComposerDraftStore.getState();
  using _restoreDrafts = {
    [Symbol.dispose]: () => useComposerDraftStore.setState(initialDrafts, true),
  };
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const thread = threadWithHistory("home-studio", 1);
  const next = threadWithHistory("home-next", 1);
  using _environment = installFakeEnvironment([thread, next], {
    acceptCommands: true,
    motionProtocol: MOTION_PROTOCOL_VERSION,
  });
  using _projectFile = answerMissingProjectFile();
  using _uploads = acceptAttachmentUploads();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await expect.element(screen.getByTestId("composer-editor")).toBeVisible();
  using _library = answerRpc(WS_METHODS.motionTimeline, () =>
    Effect.succeed({
      type: "videoLibrary",
      items: ["Silk Road", "A train through the mountains", "Harbor letters"].map(
        (title, index) => {
          const id = String(index + 1).repeat(32);
          return {
            threadId: thread.id,
            conversation: thread.title,
            video: {
              id,
              title,
              versions: [
                {
                  videoId: id,
                  videoRevisionId: id,
                  title,
                  status: "draft",
                  updatedAt: "2026-12-19T00:00:00Z",
                  frames: 180,
                },
              ],
            },
          };
        },
      ),
    }),
  );
  await act(() => router.navigate({ to: "/motion/$section", params: { section: "home" } }));
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  await expect.element(button("Professional chat")).toBeVisible();
  expect(button("Professional chat").element().closest("header")).toBeNull();
  await expect.element(button("Choose template")).toBeVisible();
  await expect.element(button("Start remake")).toBeVisible();
  await expect.element(button("Work locally")).not.toBeInTheDocument();
  await expect.element(button("Smart editing")).not.toBeInTheDocument();
  await expect.element(button("One-click grading")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: /Silk Road/ })).toBeVisible();
  const first = screen
    .getByRole("button", { name: /Silk Road/ })
    .element()
    .getBoundingClientRect();
  const last = screen
    .getByRole("button", { name: /Harbor letters/ })
    .element()
    .getBoundingClientRect();
  expect(first.top).toBeCloseTo(last.top, 0);
  expect(last.right - first.left).toBeGreaterThan(first.width * 3);
  await page.viewport(900, 800);
  await expect.element(button("Start remake")).toBeVisible();
  expect(button("Start remake").element().getBoundingClientRect().right).toBeLessThanOrEqual(
    window.innerWidth,
  );
  await page.viewport(1440, 900);
  await button("Start remake").click();
  await expect.element(screen.getByRole("heading", { name: "Reference video" })).toBeVisible();
  await button("Pro chat").click();
  const editor = screen.getByTestId("composer-editor");
  await editor.click();
  await userEvent.keyboard("Keep this draft");
  await button("Video workspace").click();
  await expect.element(screen.getByRole("heading", { name: "Reference video" })).toBeVisible();
  await button("Pro chat").click();
  await expect.element(editor).toHaveTextContent("Keep this draft");
  expect(dispatchedCommands().some((command) => command.type === "message.dispatch")).toBe(false);
});

it("retains a reference across Pro chat and dispatches one remake", async () => {
  const initialDrafts = useComposerDraftStore.getState();
  using _restoreDrafts = {
    [Symbol.dispose]: () => useComposerDraftStore.setState(initialDrafts, true),
  };
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const thread = threadWithHistory("remake-switch", 1);
  const next = threadWithHistory("remake-next", 1);
  using _environment = installFakeEnvironment([thread, next], {
    acceptCommands: true,
    motionProtocol: MOTION_PROTOCOL_VERSION,
  });
  // A new draft waits for the project's workspace default before the first send.
  using _projectFile = answerMissingProjectFile();
  using _uploads = acceptAttachmentUploads();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await expect.element(screen.getByTestId("composer-editor")).toBeVisible();
  await act(() => router.navigate({ to: "/motion/$section", params: { section: "home" } }));
  await screen.getByRole("button", { name: "Start remake", exact: true }).click();
  await userEvent.upload(
    screen.getByLabelText("Reference source"),
    new File(["```videomd-timeline\n#01 0-1 | seen lake\n```"], "timeline.md"),
  );
  const subject = screen.getByLabelText("New subject and creative direction");
  await subject.fill("Mountain retreat");
  await act(() => router.navigate({ to: `/${ENVIRONMENT_ID}/${next.id}` }));
  await expect.element(screen.getByTestId("composer-editor")).toBeVisible();
  await act(() => router.navigate({ to: "/motion/$section", params: { section: "home" } }));
  await screen.getByRole("button", { name: "Start remake", exact: true }).click();
  await expect.element(subject).toHaveValue("Mountain retreat");
  await expect.element(screen.getByText("timeline.md", { exact: true })).toBeVisible();
  await checkMotionModelPicker("Generate my version");
  screen.container.classList.add("wco");
  style.append(".wco { --workspace-native-controls-inset: 144px; }");
  await screen.getByRole("button", { name: "Pro chat", exact: true }).click();
  await expect.element(screen.getByTestId("composer-editor")).toBeVisible();
  expect(
    screen
      .getByRole("button", { name: "Toggle right panel", exact: true })
      .element()
      .getBoundingClientRect().right,
  ).toBeLessThanOrEqual(window.innerWidth - 144);
  await screen.getByRole("button", { name: "Video workspace", exact: true }).click();
  await expect.element(subject).toHaveValue("Mountain retreat");
  await userEvent.upload(
    screen.getByLabelText("Add your media (optional)"),
    new File([PNG], "overview.png", { type: "image/png" }),
  );
  const launch = vi.fn((_input: unknown) => Effect.never);
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, launch);
  await screen.getByRole("button", { name: "Generate my version" }).click();
  await vi.waitFor(() => expect(launch).toHaveBeenCalledTimes(1), { timeout: 4000 });
  await expect.element(screen.getByTestId("composer-editor")).not.toBeVisible();
  const request = launch.mock.calls[0]?.[0];
  expect(request).toMatchObject({
    modelSelection: { model: "gpt-5.5" },
    initialMessage: { text: expect.stringContaining("Mountain retreat") },
  });
  expect(request).toMatchObject({ initialMessage: { text: expect.stringContaining("seen lake") } });
});

it("validates a selected Motion template and sends a completed brief with its audio", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const thread = threadWithHistory("motion-template-send", 1);
  const next = threadWithHistory("motion-template-next", 1);
  using _environment = installFakeEnvironment([thread, next], {
    acceptCommands: true,
    motionProtocol: MOTION_PROTOCOL_VERSION,
  });
  using _uploads = acceptAttachmentUploads();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const picker = screen.getByRole("button", { name: "Select animation template" });
  await picker.click();
  await page.getByRole("menuitemcheckbox", { name: "Science Explainer" }).click();
  await expect.element(screen.getByRole("textbox", { name: "Science topic" })).toBeVisible();
  await picker.click();
  await page.getByRole("menuitemcheckbox", { name: "Hero Profile" }).click();
  const hero = screen.getByRole("textbox", { name: "Hero name" });
  await expect.element(hero).toHaveAttribute("aria-required", "true");
  await expect
    .element(screen.getByText("Person and period → Turning point → Legacy"))
    .toBeVisible();
  await screen.getByText("Advanced video settings", { exact: true }).click();
  const duration = screen.getByRole("textbox", { name: "Video duration (seconds)" });
  const editor = screen.getByTestId("composer-editor");
  await editor.click();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Complete the template before sending.")).toBeVisible();
  expect(dispatchedCommands().some((command) => command.type === "message.dispatch")).toBe(false);
  await hero.fill("Hua Mulan");
  await duration.fill("28.5");
  await screen.getByRole("button", { name: "Edit template prompt" }).click();
  const templatePrompt = page.getByRole("textbox", { name: "Template prompt", exact: true });
  await expect.element(templatePrompt).toBeVisible();
  expect((templatePrompt.element() as HTMLTextAreaElement).value).toContain("archive-documentary");
  await templatePrompt.fill("Open with a newspaper headline and use two scenes.");
  await page.getByText("Preview Agent context", { exact: true }).click();
  await expect
    .element(page.getByText(/Selected template: Hero Profile. Open with a newspaper headline/))
    .toBeVisible();
  await page.getByRole("button", { name: "Apply to this draft" }).click();
  await expect.element(hero).toHaveValue("Hua Mulan");
  const story = screen.getByRole("textbox", { name: "Story focus" });
  const initialHeight = story.element().getBoundingClientRect().height;
  await story.fill("Show the turning point.\n".repeat(9));
  expect(story.element().getBoundingClientRect().height).toBeGreaterThan(initialHeight);
  const wavHeader = Uint8Array.from(
    atob("UklGRiUAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACA"),
    (letter) => letter.charCodeAt(0),
  );
  const wav = new Uint8Array(44 + 16_000);
  wav.set(wavHeader);
  const header = new DataView(wav.buffer);
  header.setUint32(4, wav.length - 8, true);
  header.setUint32(40, wav.length - 44, true);
  wav.fill(128, 44);
  await userEvent.upload(
    screen.getByLabelText("Background music file"),
    new File([wav], "theme.wav", { type: "audio/wav" }),
  );
  await expect.element(screen.getByRole("button", { name: "Replace music file" })).toBeVisible();
  const matchMusic = screen.getByRole("checkbox", { name: "Match music duration" });
  await matchMusic.click();
  await expect.element(screen.getByText("2 seconds", { exact: true })).toBeVisible();
  await matchMusic.click();
  await expect.element(duration).toHaveValue("28.5");
  await matchMusic.click();
  await screen.getByRole("button", { name: "Use automatic music", exact: true }).click();
  await expect.element(duration).toHaveValue("28.5");
  await userEvent.upload(
    screen.getByLabelText("Background music file"),
    new File([wav], "theme.wav", { type: "audio/wav" }),
  );
  await matchMusic.click();
  await expect.element(screen.getByText("2 seconds", { exact: true })).toBeVisible();
  await editor.fill("Use a slower opening.");
  await editor.fill("Show the turning point first.\nKeep the ending short.");
  await expect.element(screen.getByRole("button", { name: "Replace music file" })).toBeVisible();
  await expect.element(screen.getByText("2 seconds", { exact: true })).toBeVisible();
  const draft = useComposerDraftStore
    .getState()
    .getComposerDraft(scopeThreadRef(ENVIRONMENT_ID, thread.id));
  expect(draft?.mewqMotion).toMatchObject({
    template: "hero-profile",
    durationMode: "music",
    musicDurationSeconds: 2,
    fields: { heroName: "Hua Mulan", duration: "28.5" },
  });
  expect(draft?.files.some(({ id }) => id === draft.mewqMotion?.musicAttachmentId)).toBe(true);
  await screen.getByRole("button", { name: "Generate video", exact: true }).click();
  await vi.waitFor(() => {
    const sent = dispatchedCommands().find((command) => command.type === "message.dispatch");
    expect(JSON.stringify(sent)).toContain("Hua Mulan");
    expect(JSON.stringify(sent)).toContain("28.5");
    expect(JSON.stringify(sent)).toContain("theme.wav");
    expect(JSON.stringify(sent)).toContain("Show the turning point first.");
    expect(JSON.stringify(sent)).toContain("Open with a newspaper headline and use two scenes.");
  });
  await act(() => router.navigate({ to: `/${ENVIRONMENT_ID}/${next.id}` }));
  await screen.getByRole("button", { name: "Reuse last setup" }).click();
  const rememberedMusic = page.getByRole("menuitemcheckbox", { name: "Remembered music" });
  await expect.element(rememberedMusic).toHaveAttribute("aria-checked", "true");
  await rememberedMusic.click();
  await page.getByRole("menuitem", { name: "Apply setup" }).click();
  await expect.element(screen.getByRole("textbox", { name: "Hero name" })).toHaveValue("");
  await expect.element(screen.getByRole("textbox", { name: "Story focus" })).toHaveValue("");
  await expect.element(screen.getByRole("button", { name: "Choose music file" })).toBeVisible();
  await picker.click();
  await page.getByRole("menuitemcheckbox", { name: "Science Explainer" }).click();
  await expect.element(screen.getByRole("button", { name: "Choose music file" })).toBeVisible();
  await picker.click();
  await page.getByRole("menuitemcheckbox", { name: "Hero Profile" }).click();
  await expect.element(screen.getByText("theme.wav", { exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "Use automatic music", exact: true }).click();
  await expect.element(screen.getByRole("button", { name: "Choose music file" })).toBeVisible();
});

it("guides first-time creation and focuses missing template fields", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 720);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const thread = threadWithHistory("motion-first-video", 1);
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    motionProtocol: MOTION_PROTOCOL_VERSION,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await screen.getByRole("button", { name: "New video", exact: true }).click();
  await screen.getByRole("button", { name: "Choose template", exact: true }).click();
  await expect
    .element(screen.getByRole("heading", { name: "Choose a video template" }))
    .toBeVisible();
  await screen.getByRole("button", { name: "Try the sample" }).click();
  await expect.element(page.getByRole("link", { name: "Save sample MP4" })).toBeVisible();
  expect(dispatchedCommands().some((command) => command.type === "message.dispatch")).toBe(false);
  await userEvent.keyboard("{Escape}");
  await screen
    .getByRole("article")
    .filter({ hasText: "Dark Engraving" })
    .getByRole("button", { name: "Use template", exact: true })
    .click();
  const guided = screen.getByRole("region", { name: "Video setup" });
  const subject = guided.getByRole("textbox", { name: "Hero name", exact: true });
  const generate = guided.getByRole("button", { name: "Generate video", exact: true });
  await expect.element(subject).toBeVisible();
  await checkMotionModelPicker("Generate video");
  await generate.click();
  await expect.element(subject).toHaveFocus();
  await expect.element(subject).toHaveAttribute("aria-invalid", "true");
  await subject.fill("Zhou Yu");
  await generate.click();
  await expect.element(guided.getByRole("button", { name: "Choose music file" })).toHaveFocus();
  await guided.getByRole("button", { name: "Open advanced workspace" }).click();
  await expect.element(screen.getByTestId("composer-editor")).toBeVisible();
  await expect.element(subject).toHaveValue("Zhou Yu");
  await guided.getByRole("button", { name: "Back to guided view" }).click();
  await expect.element(screen.getByTestId("composer-editor")).not.toBeVisible();
  await expect.element(subject).toHaveValue("Zhou Yu");
  await page.viewport(420, 840);
  await checkMotionModelPicker("Generate video");
  await expect.element(subject).toHaveValue("Zhou Yu");
  await expect.element(generate).toBeVisible();
});

it("reuses a prompt saved in the template community and restores the built-in version", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const key = "mewq:template-prompt:hero-profile";
  const previous = localStorage.getItem(key);
  localStorage.removeItem(key);
  using _restorePrompt = {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
  const thread = threadWithHistory("motion-local-template-prompt", 1);
  using _environment = installFakeEnvironment([thread], {
    motionProtocol: MOTION_PROTOCOL_VERSION,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });

  const picker = screen.getByRole("button", { name: "Select animation template" });
  await expect.element(picker).toBeVisible();
  const community = { to: "/motion/$section", params: { section: "templates" } } as const;
  await act(() => router.navigate(community));
  const edit = () =>
    screen.getByRole("article").filter({ hasText: "Hero Profile" }).getByRole("button", {
      name: "Edit template prompt",
    });
  const prompt = page.getByRole("textbox", { name: "Template prompt", exact: true });
  await edit().click();
  await prompt.fill("Open with the original letters.");
  await page.getByRole("button", { name: "Save template prompt" }).click();

  await act(() => router.navigate({ to: `/${ENVIRONMENT_ID}/${thread.id}` }));
  await picker.click();
  await page.getByRole("menuitemcheckbox", { name: "Hero Profile" }).click();
  await expect.element(screen.getByText("Open with the original letters.")).toBeVisible();

  await act(() => router.navigate(community));
  await edit().click();
  await expect.element(prompt).toHaveValue("Open with the original letters.");
  await page.getByRole("button", { name: "Restore built-in prompt" }).click();
  expect((prompt.element() as HTMLTextAreaElement).value).toContain("archive-documentary");
  await page.getByRole("button", { name: "Save template prompt" }).click();
  expect(localStorage.getItem(key)).toBeNull();

  await act(() => router.navigate({ to: `/${ENVIRONMENT_ID}/${thread.id}` }));
  await expect.element(screen.getByText("Open with the original letters.")).toBeVisible();
  await act(() => router.navigate(community));
  await screen
    .getByRole("article")
    .filter({ hasText: "Dark Engraving" })
    .getByRole("button", { name: "Watch sample", exact: true })
    .click();
  const sample = page.getByRole("dialog");
  await expect.element(sample.getByText("Sample video · Zhou Yu at Red Cliffs")).toBeVisible();
  await vi.waitFor(() => {
    expect(sample.element().querySelector("video")?.duration).toBeGreaterThan(0);
  });
  await userEvent.keyboard("{Escape}");
  await screen
    .getByRole("article")
    .filter({
      hasText: "Dark Engraving",
    })
    .getByRole("button", { name: "Use template", exact: true })
    .click();
  await expect.element(screen.getByRole("heading", { name: "Add your content" })).toBeVisible();
  await expect
    .element(screen.getByText(/Fill in the template and select Generate video/))
    .toBeVisible();
  const subject = screen.getByRole("textbox", { name: "Hero name" });
  const chooseMusic = screen.getByRole("button", { name: "Choose music file", exact: true });
  const generate = screen.getByRole("button", { name: "Generate video", exact: true });
  const preparation = screen.getByRole("region", { name: "Video setup" });
  await expect.element(preparation.getByRole("textbox", { name: "Hero name" })).toBeVisible();
  await expect.element(preparation.getByRole("textbox", { name: "Story focus" })).toBeVisible();
  await expect.element(preparation.getByRole("button", { name: "Watch sample" })).toBeVisible();
  for (const locator of [subject, chooseMusic, generate])
    await expect.element(locator).toBeVisible();
  for (const element of [subject.element(), chooseMusic.element(), generate.element()]) {
    const { top, bottom, height } = element.getBoundingClientRect();
    expect(top).toBeGreaterThan(0);
    expect(bottom).toBeLessThanOrEqual(900);
    expect(height).toBeGreaterThan(0);
  }
  await act(() => router.navigate({ to: `/${ENVIRONMENT_ID}/${thread.id}` }));
  await expect.element(screen.getByText("Open with the original letters.")).toBeVisible();
});

it("uses the Motion revision preference to queue a draft or send through the selected provider", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const thread = threadWithHistory("motion-revision-send", 1);
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    motionProtocol: MOTION_PROTOCOL_VERSION,
  });
  const path = motionSessionDirectory(thread.id) + "/renders/";
  using _motion = answerRpc(WS_METHODS.motionTimeline, () =>
    Effect.succeed({
      type: "workspace",
      storage: { path: "/workspace/render", available: true, custom: false },
      hasLegacyProject: false,
      manifest: JSON.stringify({
        title: "Motion sample",
        source: "published",
        masterFrames: 60,
        masterPath: path + "master.mp4",
        workflow: { stage: "create", revisionId: "initial" },
        scenes: [
          {
            id: "archive",
            title: "Archive",
            caption: "Original archive",
            startFrame: 0,
            seconds: 2,
            rendered: true,
            relativePath: path + "shot.mp4",
          },
        ],
      }),
    }),
  );
  const settings = {
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  };
  __setClientSettingsForTests(settings);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const editor = screen.getByTestId("composer-editor");
  const revise = screen.getByRole("button", { name: "Regenerate scene with Agent" });
  const readDraft = () =>
    useComposerDraftStore.getState().getComposerDraft(scopeThreadRef(ENVIRONMENT_ID, thread.id))
      ?.prompt ?? "";
  await expect
    .element(screen.getByRole("button", { name: "Target video: Motion sample" }))
    .toBeVisible();
  await revise.click();
  await vi.waitFor(() => expect(readDraft()).toContain("Original archive"));
  expect(
    dispatchedCommands().filter((command) => command.type === "message.dispatch"),
  ).toHaveLength(0);
  await act(() => __setClientSettingsForTests({ ...settings, motionAutoSendRevision: true }));
  await userEvent.click(editor);
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
  await vi.waitFor(() => expect(readDraft()).toBe(""));
  await revise.click();
  await vi.waitFor(() => {
    const sent = dispatchedCommands().filter((command) => command.type === "message.dispatch");
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0])).toContain("Original archive");
  });
});

it("plays a chat video link, renames a new video, and sends only to the selected version", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const history = threadWithHistory("motion-video-target", 1);
  const path = motionSessionDirectory(history.id) + "/renders/";
  const thread = {
    ...history,
    items: [
      history.items[0]!,
      assistantItem(
        history.id,
        history.runs[0]!.id,
        "motion-video-target-assistant-0",
        1,
        `[Rendered clip](${path}master.mp4)`,
      ),
    ],
  };
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    motionProtocol: MOTION_PROTOCOL_VERSION,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    motionAutoSendRevision: false,
  });
  const first = { videoId: "legacy", videoRevisionId: "initial" };
  const second = { videoId: "second-video", videoRevisionId: "second-revision" };
  const now = "2026-01-01T00:00:00.000Z";
  let secondTitle = "";
  let metadataTarget: unknown;
  using _motion = answerRpc(WS_METHODS.motionTimeline, (input) => {
    const { action, ...target } = input as {
      action: { type: string; title?: string };
      videoId?: string;
      videoRevisionId?: string;
    };
    if (action.type === "createVideo" || action.type === "setVideoMetadata") {
      secondTitle = action.title ?? "";
      if (action.type === "setVideoMetadata") metadataTarget = target;
    }
    if (["videoBoard", "createVideo", "setVideoMetadata"].includes(action.type)) {
      return Effect.succeed({
        type: "videoBoard",
        videos: [
          {
            id: first.videoId,
            title: "First video",
            versions: [{ ...first, title: "First video", status: "ready", updatedAt: now }],
          },
          ...(secondTitle
            ? [
                {
                  id: second.videoId,
                  title: secondTitle,
                  versions: [{ ...second, title: secondTitle, status: "draft", updatedAt: now }],
                },
              ]
            : []),
        ],
        ...(action.type === "createVideo" && { selected: second }),
      });
    }
    return Effect.succeed({
      type: "workspace",
      storage: { path: "/workspace/render", available: true, custom: false },
      hasLegacyProject: false,
      ...(target.videoId !== second.videoId && {
        manifest: JSON.stringify({
          title: "First video",
          source: "published",
          masterFrames: 60,
          masterPath: path + "master.mp4",
          workflow: { stage: "create", revisionId: "initial" },
          scenes: [
            {
              id: "archive",
              title: "Archive",
              caption: "First video only",
              startFrame: 0,
              seconds: 2,
              rendered: true,
              relativePath: path + "shot.mp4",
            },
          ],
        }),
      }),
    });
  });
  using _assets = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({
      relativeUrl: "/mewq-samples/historical-engraving-beat.mp4",
      expiresAt: Date.parse("2099-01-01T00:00:00Z"),
    }),
  );
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const editor = screen.getByTestId("composer-editor");
  await screen.getByRole("link", { name: "master.mp4" }).click();
  const player = page.getByRole("dialog").getByRole("button", { name: "Play master.mp4" });
  await expect.element(player).toBeVisible();
  const video = page.getByRole("dialog").getByLabelText("master.mp4").element() as HTMLVideoElement;
  expect(video.controls).toBe(true);
  await player.click();
  await vi.waitFor(() => expect(video.currentTime).toBeGreaterThan(0));
  await userEvent.keyboard("{Escape}");

  await screen.getByRole("button", { name: "Hide Agent chat" }).click();
  await expect.element(editor).not.toBeVisible();
  await screen.getByRole("button", { name: "Regenerate scene with Agent" }).click();
  await expect.element(editor).toBeVisible();
  const openVideoPicker = () => screen.getByRole("button", { name: /Target video:/ }).click();
  const board = page.getByRole("dialog", { name: "Conversation videos" });
  await openVideoPicker();
  await board.getByRole("button", { name: "New video", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New video" });
  await dialog.getByRole("textbox", { name: "Video title" }).fill("Second video");
  await dialog.getByRole("button", { name: "Create video" }).click();
  await expect
    .element(screen.getByRole("button", { name: "Target video: Second video", exact: true }))
    .toBeVisible();
  await editor.click();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(page.getByText("This draft targets another video version.", { exact: true }))
    .toBeVisible();
  expect(dispatchedCommands().some((command) => command.type === "message.dispatch")).toBe(false);

  await openVideoPicker();
  await board.getByRole("button", { name: "Rename video", exact: true }).click();
  const rename = page.getByRole("dialog", { name: "Rename video" });
  await rename.getByRole("textbox", { name: "Video title" }).fill("Renamed second video");
  await rename.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .element(
      screen.getByRole("button", { name: "Target video: Renamed second video", exact: true }),
    )
    .toBeVisible();
  expect(metadataTarget).toMatchObject(second);
  await openVideoPicker();
  const firstCard = board.getByRole("button", { name: /First video.*Ready/ });
  await firstCard.click();
  await expect
    .element(screen.getByRole("button", { name: "Target video: First video", exact: true }))
    .toBeVisible();
  await openVideoPicker();
  const secondCard = board.getByRole("button", { name: /Renamed second video.*Draft/ });
  await secondCard.click();
  await expect
    .element(
      screen.getByRole("button", { name: "Target video: Renamed second video", exact: true }),
    )
    .toBeVisible();
  await editor.click();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
  await editor.fill("Create an animation for the second video.");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    const sent = dispatchedCommands().filter((command) => command.type === "message.dispatch");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.dispatchMode.type).toBe("queue_after_active");
    const wire = JSON.stringify(sent[0]);
    expect(wire).toContain(`"motionVideo":${JSON.stringify(second)}`);
    expect(wire).not.toContain("First video only");
  });
});

it("a failed image-only first send of a new thread keeps the new draft", async () => {
  using _environment = installFakeEnvironment([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-image-only-interrupted");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-image-only-interrupted"),
    });
  // A refusal fails at once; an interrupted launch would wait for a reconnect and be resent.
  using launch = holdRpc(
    ORCHESTRATION_V2_WS_METHODS.launchThread,
    Effect.fail(new LaunchRefused()),
  );
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _uploads = acceptAttachmentUploads();
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toBeVisible();
  // The send needs the project, which arrives with the shell snapshot.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

  await userEvent.click(editor);
  const clipboardData = new DataTransfer();
  clipboardData.items.add(new File([PNG], "shot.png", { type: "image/png" }));
  editor
    .element()
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  await expect.element(page.getByRole("img", { name: "shot.png" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(launch.calls).toHaveLength(1));
  await userEvent.keyboard("next draft");
  await expect.element(editor).toHaveTextContent("next draft");
  launch.release();

  await expect.element(page.getByText("Message not sent")).toBeVisible();
  await expect.element(editor).toHaveTextContent("next draft");
  // With no text there is nothing to copy.
  expect(page.getByText("Copy message", { exact: true }).query()).toBeNull();
});

it.each(["new", "existing"] as const)(
  "Enter while an image compresses shows a cancellable banner, cancels on edit or Esc, and still sends after leaving a %s thread",
  async (kind) => {
    const thread = threadWithHistory(`upload-wait-${kind}`, 1);
    const other = threadWithHistory(`upload-wait-other-${kind}`, 1);
    using _environment = installFakeEnvironment(kind === "existing" ? [thread, other] : [other], {
      acceptCommands: true,
    });
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const draftId = DraftId.make(`draft-upload-wait-${kind}`);
    if (kind === "new") {
      useComposerDraftStore
        .getState()
        .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
          threadId: thread.id,
        });
    }
    using launch = holdRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, Effect.interrupt);
    const router = getRouter(
      createMemoryHistory({
        initialEntries: [kind === "new" ? `/draft/${draftId}` : `/${ENVIRONMENT_ID}/${thread.id}`],
      }),
    );
    await router.load();
    await using _app = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });
    const compressed = Promise.withResolvers<void>();
    compression.gate = compressed.promise;
    using _compression = { [Symbol.dispose]: () => (compression.gate = null) };
    using _uploads = acceptAttachmentUploads();
    const editor = page.getByTestId("composer-editor");
    await expect.element(editor).toBeVisible();
    await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

    await userEvent.click(editor);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([PNG], "shot.png", { type: "image/png" }));
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
      );

    // Enter arms the send and shows the banner plus a disabled spinner button.
    await userEvent.keyboard("check image{Enter}");
    await expect.element(page.getByText("Sending once image is ready")).toBeVisible();
    const waitingButton = page.getByRole("button", { name: "Sending when ready", exact: true });
    await expect.element(waitingButton).toBeDisabled();
    await expect.element(waitingButton).toHaveAttribute("aria-busy", "true");

    // Typing disarms the queued send and keeps the edit.
    await userEvent.keyboard(" now");
    await expect.element(page.getByText("Sending once image is ready")).not.toBeInTheDocument();
    await expect.element(editor).toHaveTextContent("check image now");

    // Enter arms again; Esc cancels cleanly.
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Sending once image is ready")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByText("Sending once image is ready")).not.toBeInTheDocument();

    // Enter arms again; leaving the thread still sends once the image is ready.
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Sending once image is ready")).toBeVisible();
    await router.navigate({ to: `/${ENVIRONMENT_ID}/${other.id}` });
    await expect.element(page.getByText(`Answer 0 for upload-wait-other-${kind}.`)).toBeVisible();

    compressed.resolve();
    await vi.waitFor(() => {
      if (kind === "new") {
        expect(launch.calls).toHaveLength(1);
      } else {
        expect(dispatchedCommands()).toContainEqual(
          expect.objectContaining({
            type: "message.dispatch",
            threadId: thread.id,
            attachments: [expect.objectContaining({ type: "image", id: "upload-1" })],
          }),
        );
      }
    });
    launch.release();
  },
);

it("a file picked after the phone composer collapses still attaches", async () => {
  const thread = threadWithHistory("thread-40993", 1);
  using _environment = installFakeEnvironment([thread]);
  await page.viewport(390, 844);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _uploads = acceptAttachmentUploads();
  const editor = page.getByTestId("composer-editor");
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
  await userEvent.click(editor);
  await expect.element(page.getByRole("button", { name: "Attach files" })).toBeVisible();
  const input = document.querySelector<HTMLInputElement>(
    'form[data-chat-composer-form] input[type="file"]',
  );
  expect(input).not.toBeNull();

  // Opening the native picker blurs the editor, which collapses the phone composer.
  (editor.element() as HTMLElement).blur();
  await expect.element(page.getByRole("button", { name: "Attach files" })).not.toBeInTheDocument();
  const files = new DataTransfer();
  files.items.add(new File([PNG], "picked.png", { type: "image/png" }));
  input!.files = files.files;
  input!.dispatchEvent(new Event("change", { bubbles: true }));

  await expect.element(page.getByRole("img", { name: "picked.png" })).toBeVisible();
});

it("opens the thread actions menu for an older settled thread the shell leaves out", async () => {
  const thread = { ...threadWithHistory("older-settled", 1), olderSettled: true as const };
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });

  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText("older-settled: question 0")).toBeVisible();

  await page.getByRole("button", { name: `Thread actions for ${thread.title}` }).click();
  // Without a bound the poll runs to the test deadline and reports a bare timeout.
  await expect
    .element(page.getByRole("menuitem", { name: "Rename thread" }), { timeout: 5_000 })
    .toBeVisible();
});

it("retains each thread's diff selection when returning from another thread or Settings", async () => {
  const a = threadWithHistory("diff-selection-a", 1);
  const b = threadWithHistory("diff-selection-b", 1);
  using _environment = installFakeEnvironment([a, b]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const aRef = scopeThreadRef(ENVIRONMENT_ID, a.id);
  const bRef = scopeThreadRef(ENVIRONMENT_ID, b.id);
  useRightPanelStore.getState().open(aRef, "diff");
  useRightPanelStore.getState().open(bRef, "diff");
  useDiffPanelStore.getState().selectBranchBaseRef(bRef, "origin/release");
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${a.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Answer 0 for ${a.id}.`)).toBeVisible();
  await act(() => useDiffPanelStore.getState().selectGitScope(aRef, "unstaged"));

  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: b.id },
    }),
  );
  await expect.element(page.getByText(`Answer 0 for ${b.id}.`)).toBeVisible();
  expect(selectThreadDiffPanelSelection(useDiffPanelStore.getState().byThreadKey, bRef)).toEqual({
    kind: "branch",
    baseRef: "origin/release",
  });
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: a.id },
    }),
  );
  await expect.element(page.getByText(`Answer 0 for ${a.id}.`)).toBeVisible();
  expect(selectThreadDiffPanelSelection(useDiffPanelStore.getState().byThreadKey, aRef)).toEqual({
    kind: "unstaged",
  });

  await act(() => useDiffPanelStore.getState().selectTurn(aRef, a.runs[0]!.id));
  await act(() => router.navigate({ to: "/settings/general" }));
  await expect
    .element(page.getByRole("heading", { name: "Time format", exact: true }))
    .toBeVisible();
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: a.id },
    }),
  );
  await expect.element(page.getByText(`Answer 0 for ${a.id}.`)).toBeVisible();
  expect(
    selectThreadDiffPanelSelection(useDiffPanelStore.getState().byThreadKey, aRef),
  ).toMatchObject({
    kind: "turn",
    turnId: a.runs[0]!.id,
  });
});

it("a stashed prompt ending in a file chip restores with the chip", async () => {
  using _environment = installFakeEnvironment([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-28338");
  const drafts = useComposerDraftStore.getState();
  drafts.setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
    threadId: ThreadId.make("thread-28338"),
  });
  drafts.setPrompt(draftId, "Check [package.json](package.json) ");
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const chip = page.getByRole("button", { name: "Preview package.json" });
  await expect.element(chip).toBeVisible();
  // The stash shortcut is a no-op until the shell snapshot lists the project.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("{ControlOrMeta>}s{/ControlOrMeta}");
  await expect.element(chip).not.toBeInTheDocument();
  await userEvent.keyboard("{ControlOrMeta>}s{/ControlOrMeta}");

  await vi.waitFor(() => expect(editor.element().textContent).toContain("Check"));
  expect(editor.element().textContent).not.toContain("[package.json](package.json)");
  await expect.element(chip).toBeVisible();
});

it("a rejected send leaves the timeline when a new draft was typed meanwhile", async () => {
  const thread = threadWithHistory("rejected-send", 1);
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    holdCommand: (command) => command.type === "message.dispatch",
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();

  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("Failed prompt{Enter}");
  await vi.waitFor(() =>
    expect(dispatchedCommands().map((command) => command.type)).toContain("message.dispatch"),
  );
  await expect.element(page.getByText("Failed prompt")).toBeVisible();
  await userEvent.keyboard("Next draft");

  await rejectPendingCommand("Attachment 'sample.png' cannot be sent.");

  await expect.element(page.getByText("Attachment 'sample.png' cannot be sent.")).toBeVisible();
  await expect.element(page.getByText("Failed prompt")).not.toBeInTheDocument();
  expect(editor.element().textContent).toContain("Next draft");
});

it("Enter on an empty prompt resumes an interrupted thread", async () => {
  const history = threadWithHistory("interrupted", 1);
  const interruptedRun = { ...history.runs[0]!, status: "interrupted" as const };
  const thread = { ...history, runs: [interruptedRun] };
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByRole("button", { name: "Resume thread" })).toBeVisible();

  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() =>
    expect(dispatchedCommands()).toContainEqual(
      expect.objectContaining({ manualContinuationOfRunId: interruptedRun.id }),
    ),
  );
});

it("opening a thread or returning to the window on a touch tablet does not focus the composer", async () => {
  const realMatchMedia = window.matchMedia.bind(window);
  using _touch = vi
    .spyOn(window, "matchMedia")
    .mockImplementation((query) => realMatchMedia(query === "(pointer: coarse)" ? "all" : query));
  const first = threadWithHistory("thread-29469-a", 1);
  const second = threadWithHistory("thread-29469-b", 1);
  using _environment = installFakeEnvironment([first, second]);
  // iPad Pro 11 in landscape: the desktop layout, above max-sm.
  await page.viewport(1194, 834);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${first.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const composer = page.getByTestId("composer-editor");
  await expect.element(page.getByText(`Answer 0 for ${first.id}.`)).toBeVisible();

  // Fake frames hold the next thread entry's focus frame until the test advances it.
  using _timers = fakeTimers();
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: second.id },
    }),
  );
  await expect.element(page.getByText(`Answer 0 for ${second.id}.`)).toBeVisible();
  vi.advanceTimersToNextFrame();
  // Focusing the editor raises the on-screen keyboard, which shrinks the page on iPadOS.
  expect(document.activeElement).not.toBe(composer.element());

  // ChatView waits two frames after window focus before refocusing the composer.
  window.dispatchEvent(new FocusEvent("focus"));
  vi.advanceTimersToNextFrame();
  vi.advanceTimersToNextFrame();
  expect(document.activeElement).not.toBe(composer.element());
});

it("a mounted thread view lets go of the thread structures it has replaced", async () => {
  // Items are shared with the fixture, so a reopen's snapshot also carries the earlier updates.
  const history = threadWithHistory("updated", 3);
  const items = [...history.items];
  const updated = { ...history, items };
  const other = threadWithHistory("other", 3);
  using _environment = installFakeEnvironment([updated, other]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const open = async (threadId: ThreadId, text: string) => {
    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId },
      }),
    );
    await expect.element(page.getByText(text).first()).toBeVisible();
  };
  const structureAtom = environmentThreadDetails.quietThreadAtom(
    scopeThreadRef(ENVIRONMENT_ID, updated.id),
  );

  // Each round, a new answer arrives while the thread is shown, then the user switches away.
  const shown: Array<WeakRef<object>> = [];
  await open(other.id, "Answer 2 for other.");
  for (let round = 0; round < 6; round++) {
    await open(updated.id, round === 0 ? "Answer 2 for updated." : `Update ${round - 1}.`);
    const update = assistantItem(
      updated.id,
      RunId.make("updated-run-2"),
      `updated-update-${round}`,
      6 + round,
      `Update ${round}.`,
    );
    items.push(update);
    await act(() => emitThreadEvent(updated.id, { type: "turn-item.updated", payload: update }));
    await expect.element(page.getByText(`Update ${round}.`)).toBeVisible();
    shown.push(new WeakRef(appAtomRegistry.get(structureAtom)!.projection));
    await open(other.id, "Answer 2 for other.");
  }
  await cdp().send("HeapProfiler.collectGarbage");

  // The thread keeps its latest structure, and the timeline may remember the one before it.
  const kept = shown.slice(0, -2).flatMap((structure, round) => (structure.deref() ? [round] : []));
  expect(kept).toEqual([]);
});

it("a shortcut conditioned on rightPanelOpen sees the thread's open right panel", async () => {
  await page.viewport(1280, 800);
  const thread = threadWithHistory("thread-panel-shortcut", 1);
  using _environment = installFakeEnvironment([thread], {
    keybindings: mergeWithDefaultKeybindings(
      compileResolvedKeybindingsConfig([
        { key: "ctrl+t", command: "rightPanel.new", when: "rightPanelOpen && !terminalFocus" },
        { key: "ctrl+t", command: "rightPanel.toggle", when: "!rightPanelOpen" },
      ]),
    ),
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const composer = page.getByTestId("composer-editor");
  const toggle = page.getByRole("button", { name: "Toggle right panel", exact: true });
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await page.getByRole("button", { name: /^Files/ }).click();
  await composer.click();
  await userEvent.keyboard("{Control>}t{/Control}");
  await expect.element(page.getByRole("menuitem", { name: /Files/ })).toBeVisible();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
});

it("selecting a side-chat tab focuses that side chat's composer", async () => {
  const parent = threadWithHistory("focus-parent", 1);
  // The shell loaded by the file's first test stays; a family read serves side chats added later.
  const sideChat = (name: string) => ({
    ...threadWithHistory(name, 1),
    sideChatOf: parent.id,
    olderSettled: true as const,
  });
  const side = sideChat("focus-side");
  const otherSide = sideChat("focus-other-side");
  await page.viewport(1400, 900);
  using _environment = installFakeEnvironment([parent, side, otherSide]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const parentRef = scopeThreadRef(ENVIRONMENT_ID, parent.id);
  useRightPanelStore.getState().openThread(parentRef, otherSide.id);
  useRightPanelStore.getState().openThread(parentRef, side.id);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${parent.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  const mainEditor = screen.getByRole("textbox", { name: `Message ${parent.title}`, exact: true });
  const sideEditor = screen.getByRole("textbox", { name: `Message ${side.title}`, exact: true });
  await expect.element(sideEditor).toBeVisible();
  await userEvent.click(mainEditor);
  await userEvent.keyboard("main draft");

  await userEvent.click(screen.getByRole("button", { name: otherSide.title, exact: true }));
  const otherEditor = screen.getByRole("textbox", {
    name: `Message ${otherSide.title}`,
    exact: true,
  });
  await expect.element(otherEditor).toHaveFocus();
  await userEvent.keyboard("other draft");
  await expect.element(otherEditor).toHaveTextContent("other draft");

  await userEvent.click(screen.getByRole("button", { name: side.title, exact: true }));
  await expect.element(sideEditor).toHaveFocus();
  await expect.element(mainEditor).toHaveTextContent("main draft");
});

it("a subagent tab shows its read-only bar under no header of its own", async () => {
  const parent = threadWithHistory("subagent-parent", 1);
  const subagent = {
    ...threadWithHistory("subagent-child", 1),
    providerSubagentOf: parent.id,
    olderSettled: true as const,
  };
  await page.viewport(1400, 900);
  using _environment = installFakeEnvironment([parent, subagent]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const parentRef = scopeThreadRef(ENVIRONMENT_ID, parent.id);
  useRightPanelStore.getState().openThread(parentRef, subagent.id);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${parent.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const pane = screen.getByTestId("side-thread-pane");
  // No header of its own: the tab names it, and only a side chat has actions to put in one.
  await expect.element(pane.getByRole("heading", { name: subagent.title })).not.toBeInTheDocument();
  await expect.element(pane.getByText("Runs on its own")).toBeVisible();
  await expect.element(pane.getByRole("button", { name: "Add to chat" })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("textbox", { name: `Message ${subagent.title}`, exact: true }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("textbox", { name: `Message ${parent.title}`, exact: true }))
    .toBeVisible();
});

it("/side sends the draft's attachments and context, and keeps them when it does not start", async () => {
  await page.viewport(1400, 900);
  const thread = threadWithHistory("side-attachments", 1);
  let holdFork = false;
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    holdCommand: (command) => holdFork && command.type === "thread.fork",
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _uploads = acceptAttachmentUploads();
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();

  const editor = page.getByRole("textbox", { name: `Message ${thread.title}`, exact: true });
  const image = page.getByRole("img", { name: "shot.png" });
  const sendImageToSideChat = async () => {
    await userEvent.click(editor);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([PNG], "shot.png", { type: "image/png" }));
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
      );
    await expect.element(image).toBeVisible();
    await insertText("/side what is this?");
    await userEvent.keyboard("{Enter}");
    await expect.element(image).not.toBeInTheDocument();
  };
  // The tab opens once the start finished; until then `/side` refuses another side chat.
  const sideChatTabs = page.getByRole("button", { name: "Side chat", exact: true });
  const sentMessage = async (fields: Record<string, unknown>, openTabs: number) => {
    await vi.waitFor(() =>
      expect(dispatchedCommands()).toContainEqual(
        expect.objectContaining({ type: "message.dispatch", ...fields }),
      ),
    );
    await expect.element(sideChatTabs).toHaveLength(openTabs);
  };

  await sendImageToSideChat();
  await sentMessage(
    {
      text: "what is this?",
      attachments: [expect.objectContaining({ type: "image", id: "upload-1" })],
      context: {
        version: 1,
        records: [expect.objectContaining({ kind: "image", attachmentId: "upload-1" })],
      },
    },
    1,
  );

  // A reply alone is enough to send.
  await page.getByRole("button", { name: "Reply to this response" }).first().click();
  await userEvent.click(editor);
  await insertText("/side ");
  await userEvent.keyboard("{Enter}");
  await sentMessage(
    {
      context: expect.objectContaining({
        records: [expect.objectContaining({ kind: "response" })],
      }),
    },
    2,
  );

  // A failed start puts the message back after the draft typed meanwhile.
  holdFork = true;
  await sendImageToSideChat();
  await insertText("next draft");
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter((command) => command.type === "thread.fork")).toHaveLength(
      3,
    ),
  );
  await rejectPendingCommand("Side chats are paused.");
  await expect.element(image).toBeVisible();
  await vi.waitFor(() =>
    expect((editor.element() as HTMLElement).innerText.split("\n").filter(Boolean)).toEqual([
      "next draft",
      "/side what is this?",
    ]),
  );
});

it("opening Settings without a page event closes the composer model picker and permissions menu", async () => {
  using _environment = installFakeEnvironment([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    motionDeveloperMode: true,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-29219");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-29219"),
    });

  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  const trigger = document.querySelector<HTMLElement>("[data-chat-provider-model-picker]");
  if (!trigger) throw new Error("composer model picker trigger missing");
  await userEvent.click(trigger);
  const search = page.getByPlaceholder("Search models...");
  await expect.element(search).toBeVisible();

  // The desktop menu's open-settings accelerator navigates with no key or pointer event in the page.
  await act(() => router.navigate({ to: "/settings" }));
  await expect.element(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect.element(search).not.toBeInTheDocument();

  await act(() => router.navigate({ to: "/draft/$draftId", params: { draftId } }));
  await page.getByRole("button", { name: /^Permissions: / }).click();
  // The modal Settings dialog aria-hides everything outside it, so match text, not role.
  const permissions = page.getByText("Allow commands and edits without prompts.").last();
  await expect.element(permissions).toBeVisible();
  await act(() => router.navigate({ to: "/settings" }));
  await expect.element(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect.element(permissions).not.toBeInTheDocument();
});
