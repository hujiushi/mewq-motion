import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { ComparisonPlayers } from "./MewqCompareVideo";

it("seeks the local reference with the output and lets the user unlink them", async () => {
  const url = "/mewq-samples/science-explainer.mp4";
  const file = new File([await (await fetch(url)).blob()], "original.mp4", { type: "video/mp4" });
  await using screen = await render(<ComparisonPlayers file={file} url={url} onFile={vi.fn()} />);
  const [left, right] = screen.container.querySelectorAll("video");
  if (!left || !right) throw new Error("Missing comparison player");
  await vi.waitFor(() => expect(Math.min(left.readyState, right.readyState)).toBeGreaterThan(0));
  expect(left.muted).toBe(true);
  right.currentTime = 0.5;
  await vi.waitFor(() => expect(left.currentTime).toBeCloseTo(0.5, 1));
  await screen.getByRole("checkbox").click();
  expect(left.controls).toBe(true);
  const sought = new Promise<void>((resolve) =>
    right.addEventListener("seeked", () => resolve(), { once: true }),
  );
  right.currentTime = 1;
  await sought;
  expect(left.currentTime).toBeCloseTo(0.5, 1);
});
