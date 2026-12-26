import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { MewqQuickEdit } from "./MewqQuickEdit";
import { url } from "./motionQuickClip.fixture";
import "../../index.css";

it("keeps local footage across grading and creates a playable cut", async () => {
  const source = await (await fetch(url)).blob();
  await using screen = await render(<MewqQuickEdit mode="edit" onBack={vi.fn()} />);
  await userEvent.upload(screen.getByLabelText("Local videos"), [
    new File([source], "one.webm", { type: source.type }),
    new File([source], "two.webm", { type: source.type }),
  ]);
  await screen.getByRole("button", { name: "Move right" }).click();
  const order = () =>
    Array.from(screen.container.querySelectorAll("button[draggable]")).map((el) =>
      el.getAttribute("aria-label"),
    );
  expect(order()).toEqual(["two.webm", "one.webm"]);
  await screen.getByRole("button", { name: "Fast montage" }).click();
  await expect
    .element(screen.getByRole("button", { name: "15 seconds" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect
    .element(screen.getByRole("button", { name: "Fast", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await screen.getByRole("button", { name: "Color grading" }).click();
  await screen.getByRole("button", { name: "Cinematic film" }).click();
  await expect.element(screen.getByLabelText("Compare with original")).toBeVisible();
  await screen.getByRole("button", { name: "720p" }).click();
  await screen.getByRole("button", { name: "Apply to all clips" }).click();
  await expect.element(screen.getByRole("button", { name: "Download video" })).toBeVisible();
  await vi.waitFor(() => expect(screen.container.querySelector("video")?.videoWidth).toBe(1280));
  await screen.getByRole("button", { name: "Back to editing" }).click();
  expect(order()).toEqual(["two.webm", "one.webm"]);
  expect(screen.container.querySelector("video")).toBeNull();
});

it("pauses recording while hidden, cancels and retries with the same settings", async () => {
  const source = await (await fetch(url)).blob();
  await using screen = await render(<MewqQuickEdit mode="edit" onBack={vi.fn()} />);
  await userEvent.upload(screen.getByLabelText("Local videos"), [
    new File([source], "clip.webm", { type: source.type }),
  ]);
  await screen.getByRole("button", { name: "720p" }).click();
  const generate = screen.getByRole("button", { name: "Generate cut preview" });
  const hidden = vi.spyOn(document, "hidden", "get");
  const start = vi.spyOn(MediaRecorder.prototype, "start");
  try {
    await generate.click();
    await vi.waitFor(() => expect(start).toHaveBeenCalled());
    const recorder = start.mock.contexts[0];
    if (!(recorder instanceof MediaRecorder)) throw new Error("Missing recorder");
    function hide(value: boolean) {
      hidden.mockReturnValue(value);
      document.dispatchEvent(new Event("visibilitychange"));
    }
    hide(true);
    expect(recorder.state).toBe("paused");
    await expect.element(screen.getByText(/Paused until/)).toBeVisible();
    hide(false);
    expect(recorder.state).toBe("recording");
    hide(true);
    await screen.getByRole("button", { name: "Cancel" }).click();
    await expect.element(generate).toBeVisible();
    expect(recorder.state).toBe("inactive");
    expect(recorder.stream.getTracks().every((track) => track.readyState === "ended")).toBe(true);
    hide(false);
    start.mockImplementationOnce(() => {
      throw new Error("Encoder unavailable");
    });
    await generate.click();
    await screen.getByRole("button", { name: "Retry rendering" }).click();
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(3));
    hide(true);
    hide(false);
    await expect.element(screen.getByRole("button", { name: "Download video" })).toBeVisible();
    await vi.waitFor(() => expect(screen.container.querySelector("video")?.videoWidth).toBe(1280));
  } finally {
    hidden.mockRestore();
    start.mockRestore();
  }
});
