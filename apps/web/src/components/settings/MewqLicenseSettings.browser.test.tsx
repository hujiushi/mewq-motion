import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { MewqLicenseSettings } from "./MewqLicenseSettings";
import "../../index.css";

it("shows purchase plans, activates a code and clears the local license", async () => {
  const license = vi.fn().mockResolvedValue({
    state: "inactive",
    buyoutUrl: "https://example.com/buy",
    subscriptionUrl: "https://example.com/subscribe",
  });
  await using screen = await render(<MewqLicenseSettings license={license} />, {
    router: "/settings/about",
  });
  await expect
    .element(screen.getByRole("link", { name: "Subscription plans" }))
    .toHaveAttribute("href", "https://example.com/subscribe");
  await screen.getByLabelText("Activation code").fill("mq-test");
  license.mockResolvedValueOnce({ state: "active", plan: "buyout", until: 1900000000 });
  await screen.getByRole("button", { name: "Activate license" }).click();
  await expect.element(screen.getByText("Lifetime license")).toBeVisible();
  expect(license).toHaveBeenLastCalledWith({ action: "activate", code: "MQ-TEST" });
  await screen.getByRole("button", { name: "Clear local license" }).click();
  await expect.element(screen.getByText("Not activated")).toBeVisible();
  await expect.element(screen.getByLabelText("Activation code")).toHaveValue("");
  license.mockResolvedValueOnce({
    state: "active",
    plan: "subscription",
    expires: 1900000000,
    until: 1899000000,
  });
  await screen.getByLabelText("Activation code").fill("mq-subscription");
  await screen.getByRole("button", { name: "Activate license" }).click();
  await expect.element(screen.getByText(/Subscription ends/)).toBeVisible();
});

it("keeps activation and purchases disabled for an unconfigured distribution", async () => {
  await using screen = await render(
    <MewqLicenseSettings license={async () => ({ state: "unconfigured" })} />,
    { router: "/settings/about" },
  );
  await expect.element(screen.getByText("Activation server not configured")).toBeVisible();
  for (const name of ["Buy once", "Subscription plans", "Activate license"]) {
    await expect.element(screen.getByRole("button", { name })).toBeDisabled();
  }
});
