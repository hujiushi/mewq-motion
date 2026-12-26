// @effect-diagnostics nodeBuiltinImport:off -- Tests persist .mewqkit packages and license files in disposable temp state directories.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "@effect/vitest";
import {
  DARK_ENGRAVING_KIT_ID,
  MOTION_STYLE_KIT_PACKAGE_FORMAT,
  type MotionEpisodeSpec,
  type MotionStyleKitPackage,
} from "@t3tools/contracts";
import {
  activateMotionLicenseKey,
  checkStyleKitEntitlement,
  computeStyleKitChecksum,
  createMotionLicenseKey,
  deleteImportedStyleKit,
  exportStyleKitPackage,
  importStyleKitPackage,
  listInstalledStyleKits,
  readMotionEntitlement,
  resolveMotionStyleKit,
  verifyMotionLicenseKey,
} from "./MotionStyleKitPackages.ts";
import { getBuiltinStyleKit } from "./MotionStyleKits.ts";
import { renderMotionStyleKitEpisode } from "./MotionWorkspace.ts";

function buildCustomKitPackage(tier: "free" | "pro" | "premium"): string {
  const base = getBuiltinStyleKit(DARK_ENGRAVING_KIT_ID, 2)!;
  const manifest = {
    ...base,
    id: `custom-${tier}-kit`,
    version: 1,
    name: `Custom ${tier.toUpperCase()} Kit`,
    tier,
  };
  const pkg: MotionStyleKitPackage = {
    format: MOTION_STYLE_KIT_PACKAGE_FORMAT,
    tier,
    author: "Studio Author",
    exportedAt: "2026-12-26T10:00:00.000Z",
    checksum: computeStyleKitChecksum(manifest),
    manifest,
  };
  return JSON.stringify(pkg, null, 2);
}

describe("Motion Style Kit .mewqkit packages & entitlements", () => {
  it("exports, checksum-verifies, rejects tampering, imports, resolves, and deletes .mewqkit packages", async () => {
    await using stateDir = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-pkg-state-"),
    );

    const exported = await exportStyleKitPackage(stateDir.path, DARK_ENGRAVING_KIT_ID, 2);
    expect(exported.fileName).toBe("dark-engraving-beat-v2.mewqkit");
    expect(exported.pkg.format).toBe(MOTION_STYLE_KIT_PACKAGE_FORMAT);
    expect(exported.pkg.checksum).toBe(computeStyleKitChecksum(exported.pkg.manifest));

    // Built-in kits cannot be overwritten at same id + version
    await expect(importStyleKitPackage(stateDir.path, exported.packageJson)).rejects.toThrow(
      /cannot be overwritten/i,
    );

    // Tampered manifest fails checksum verification
    const validCustom = buildCustomKitPackage("free");
    const tampered = validCustom.replace("Custom FREE Kit", "Tampered Kit");
    await expect(importStyleKitPackage(stateDir.path, tampered)).rejects.toThrow(/checksum/i);

    // Clean import succeeds and resolves
    const imported = await importStyleKitPackage(stateDir.path, validCustom);
    expect(imported.imported.manifest.id).toBe("custom-free-kit");
    expect(imported.kits.some((k) => k.id === "custom-free-kit" && k.source === "imported")).toBe(
      true,
    );

    const resolved = await resolveMotionStyleKit(stateDir.path, "custom-free-kit", 1);
    expect(resolved?.source).toBe("imported");
    expect(resolved?.kit.name).toBe("Custom FREE Kit");

    // Built-in cannot be deleted, imported kit can be deleted cleanly
    await expect(
      deleteImportedStyleKit(stateDir.path, DARK_ENGRAVING_KIT_ID, 2),
    ).rejects.toThrow(/cannot be deleted/i);
    const afterDelete = await deleteImportedStyleKit(stateDir.path, "custom-free-kit", 1);
    expect(afterDelete.kits.some((k) => k.id === "custom-free-kit")).toBe(false);
  });

  it("verifies signed Pro/Premium license keys and enforces entitlement on Pro .mewqkit packs", async () => {
    await using stateDir = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-ent-state-"),
    );
    await using projectDir = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-ent-proj-"),
    );

    const proPkgJson = buildCustomKitPackage("pro");
    const installed = await importStyleKitPackage(stateDir.path, proPkgJson);
    const proSummary = installed.kits.find((k) => k.id === "custom-pro-kit");
    expect(proSummary?.tier).toBe("pro");
    expect(proSummary?.entitled).toBe(false);

    // Unlicensed Pro kit is blocked before rendering
    const episode: MotionEpisodeSpec = {
      kitId: "custom-pro-kit",
      kitVersion: 1,
      title: "授权测试",
      subject: "测试",
      ratio: "16:9",
      scenes: [
        {
          id: "intro",
          archetype: "hero-monolith",
          title: "测试标题",
          subtitle: "这是一段用于测试授权校验的字幕。",
          startSeconds: 0,
          endSeconds: 2,
        },
      ],
    };
    await expect(
      renderMotionStyleKitEpisode(projectDir.path, "ent-thread", { episode }, stateDir.path),
    ).rejects.toThrow(/requires the "pro" tier license/i);

    // Invalid & expired license keys are rejected
    expect(verifyMotionLicenseKey("MEWQ-PRO-bad-0000000000000000")).toBeNull();
    const expiredKey = createMotionLicenseKey({
      tier: "pro",
      expiresAt: "2020-01-01T00:00:00.000Z",
    });
    expect(verifyMotionLicenseKey(expiredKey)).toBeNull();
    await expect(activateMotionLicenseKey(stateDir.path, expiredKey)).rejects.toThrow(
      /invalid or expired/i,
    );

    // Valid Pro license activates and unlocks Pro kit while Premium still requires premium
    const validProKey = createMotionLicenseKey({
      tier: "pro",
      label: "Creator Pro",
      expiresAt: "2030-01-01T00:00:00.000Z",
    });
    const activated = await activateMotionLicenseKey(stateDir.path, validProKey);
    expect(activated.tier).toBe("pro");
    expect(activated.source).toBe("license-file");
    expect(checkStyleKitEntitlement(activated, "custom-pro-kit", "pro")).toBe(true);
    expect(checkStyleKitEntitlement(activated, "other-prem-kit", "premium")).toBe(false);

    const listed = await listInstalledStyleKits(stateDir.path);
    expect(listed.kits.find((k) => k.id === "custom-pro-kit")?.entitled).toBe(true);

    // Clearing license restores free tier
    const cleared = await activateMotionLicenseKey(stateDir.path, null);
    expect(cleared.tier).toBe("free");
    expect((await readMotionEntitlement(stateDir.path)).tier).toBe("free");
  });
});
