// @effect-diagnostics nodeBuiltinImport:off -- Style Kit package storage and HMAC license verification use Node crypto and filesystem primitives.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  MOTION_STYLE_KIT_PACKAGE_FORMAT,
  MotionEntitlementState,
  MotionInstalledStyleKitSummary,
  MotionStyleKitManifest,
  MotionStyleKitPackage,
  type MotionStyleKitTier,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { getBuiltinStyleKit, listBuiltinStyleKits } from "./MotionStyleKits.ts";
import { motionStat } from "./MotionStorage.ts";

const decodePackage = Schema.decodeUnknownSync(MotionStyleKitPackage);
const decodeSummary = Schema.decodeUnknownSync(MotionInstalledStyleKitSummary);
const decodeEntitlement = Schema.decodeUnknownSync(MotionEntitlementState);

const TIER_RANK: Readonly<Record<MotionStyleKitTier, number>> = {
  free: 0,
  pro: 1,
  premium: 2,
};

const KIT_SLUG_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;
const PACKAGE_FILENAME = "kit.mewqkit.json";
const ENTITLEMENT_FILENAME = "motion-entitlement.json";
const DEFAULT_LICENSE_SECRET = "mewq-motion-kit-license-v1";

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryVal]) => entryVal !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function computeStyleKitChecksum(manifest: MotionStyleKitManifest): string {
  return NodeCrypto.createHash("sha256").update(canonicalJson(manifest), "utf8").digest("hex");
}

function licenseSecret(): string {
  return process.env.MEWQ_LICENSE_SECRET?.trim() || DEFAULT_LICENSE_SECRET;
}

interface LicensePayload {
  readonly t: "pro" | "premium";
  readonly l?: string;
  readonly k?: readonly string[];
  readonly e?: string;
}

export function createMotionLicenseKey(input: {
  readonly tier: "pro" | "premium";
  readonly label?: string;
  readonly licensedKitIds?: readonly string[];
  readonly expiresAt?: string;
}): string {
  const payload: LicensePayload = {
    t: input.tier,
    ...(input.label ? { l: input.label.slice(0, 80) } : {}),
    ...(input.licensedKitIds && input.licensedKitIds.length > 0
      ? { k: [...new Set(input.licensedKitIds)] }
      : {}),
    ...(input.expiresAt ? { e: input.expiresAt } : {}),
  };
  const encoded = Buffer.from(canonicalJson(payload), "utf8").toString("base64url");
  const prefix = input.tier === "premium" ? "PREM" : "PRO";
  const body = `MEWQ-${prefix}-${encoded}`;
  const sig = NodeCrypto.createHmac("sha256", licenseSecret())
    .update(body, "utf8")
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return `${body}-${sig}`;
}

export function verifyMotionLicenseKey(
  rawKey: string,
  nowMs = DateTime.toEpochMillis(DateTime.nowUnsafe()),
): Omit<MotionEntitlementState, "source"> | null {
  const key = rawKey.trim();
  const match = /^(MEWQ-(PRO|PREM)-([A-Za-z0-9_-]{4,200}))-([0-9A-F]{16})$/.exec(key);
  if (!match) return null;
  const [, body, prefix, encoded, providedSig] = match;
  if (!body || !prefix || !encoded || !providedSig) return null;

  const expectedSig = NodeCrypto.createHmac("sha256", licenseSecret())
    .update(body, "utf8")
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !NodeCrypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const expectedTier: "pro" | "premium" = prefix === "PREM" ? "premium" : "pro";
  if (record.t !== expectedTier) return null;

  const expiresAt = typeof record.e === "string" && record.e.trim() ? record.e.trim() : undefined;
  if (expiresAt !== undefined) {
    const expiryMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiryMs) || expiryMs < nowMs) return null;
  }
  const label =
    typeof record.l === "string" && record.l.trim() ? record.l.trim().slice(0, 80) : undefined;
  const licensedKitIds = Array.isArray(record.k)
    ? record.k.filter((item): item is string => typeof item === "string" && KIT_SLUG_PATTERN.test(item))
    : [];

  return {
    tier: expectedTier,
    licensedKitIds,
    ...(label ? { label } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
}

export function checkStyleKitEntitlement(
  entitlement: MotionEntitlementState,
  kitId: string,
  tier: MotionStyleKitTier = "free",
): boolean {
  if (tier === "free") return true;
  if (entitlement.licensedKitIds.includes(kitId)) return true;
  return TIER_RANK[entitlement.tier] >= TIER_RANK[tier];
}

export async function readMotionEntitlement(stateDir?: string): Promise<MotionEntitlementState> {
  const envKey = process.env.MEWQ_LICENSE_KEY?.trim();
  if (envKey) {
    const verified = verifyMotionLicenseKey(envKey);
    if (verified) {
      return decodeEntitlement({ ...verified, source: "env" });
    }
  }
  if (stateDir) {
    const file = NodePath.join(stateDir, ENTITLEMENT_FILENAME);
    const stat = await motionStat(file);
    if (stat?.isFile() && !stat.isSymbolicLink() && stat.size <= 16_384) {
      try {
        const raw = JSON.parse(await NodeFSP.readFile(file, "utf8")) as { licenseKey?: unknown };
        if (typeof raw.licenseKey === "string") {
          const verified = verifyMotionLicenseKey(raw.licenseKey);
          if (verified) return decodeEntitlement({ ...verified, source: "license-file" });
        }
      } catch {
        // Ignore corrupted entitlement file and fall back to free tier.
      }
    }
  }
  return decodeEntitlement({
    tier: "free",
    licensedKitIds: [],
    source: "default",
  });
}

export async function activateMotionLicenseKey(
  stateDir: string,
  licenseKey: string | null,
): Promise<MotionEntitlementState> {
  const file = NodePath.join(stateDir, ENTITLEMENT_FILENAME);
  if (licenseKey === null) {
    await NodeFSP.unlink(file).catch(() => undefined);
    return readMotionEntitlement(stateDir);
  }
  const verified = verifyMotionLicenseKey(licenseKey);
  if (!verified) {
    throw new Error("Invalid or expired MewQ Style Kit license key.");
  }
  await NodeFSP.mkdir(stateDir, { recursive: true });
  const temp = NodePath.join(stateDir, `.entitlement-${NodeCrypto.randomUUID()}.json`);
  await NodeFSP.writeFile(
    temp,
    JSON.stringify(
      {
        licenseKey: licenseKey.trim(),
        activatedAt: DateTime.formatIso(DateTime.nowUnsafe()),
      },
      null,
      2,
    ),
    { flag: "wx", mode: 0o600 },
  );
  try {
    await NodeFSP.rename(temp, file);
  } finally {
    await NodeFSP.unlink(temp).catch(() => undefined);
  }
  return decodeEntitlement({ ...verified, source: "license-file" });
}

async function kitsRootDir(stateDir: string, create = false): Promise<string | undefined> {
  const dir = NodePath.join(stateDir, "motion-style-kits");
  if (create) {
    await NodeFSP.mkdir(dir, { recursive: true });
  }
  const stat = await motionStat(dir);
  if (!stat) return undefined;
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error("The style kits storage folder is invalid.");
  }
  return dir;
}

async function readImportedPackages(stateDir?: string): Promise<MotionStyleKitPackage[]> {
  if (!stateDir) return [];
  const root = await kitsRootDir(stateDir, false);
  if (!root) return [];
  const results: MotionStyleKitPackage[] = [];
  const kitDirs = await NodeFSP.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const kitEntry of kitDirs) {
    if (!kitEntry.isDirectory() || !KIT_SLUG_PATTERN.test(kitEntry.name)) continue;
    const kitPath = NodePath.join(root, kitEntry.name);
    const versionDirs = await NodeFSP.readdir(kitPath, { withFileTypes: true }).catch(() => []);
    for (const verEntry of versionDirs) {
      if (!verEntry.isDirectory() || !/^v[1-9]\d{0,4}$/.test(verEntry.name)) continue;
      const pkgFile = NodePath.join(kitPath, verEntry.name, PACKAGE_FILENAME);
      const stat = await motionStat(pkgFile);
      if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > 512_000) continue;
      try {
        const parsed = decodePackage(JSON.parse(await NodeFSP.readFile(pkgFile, "utf8")));
        if (parsed.checksum !== computeStyleKitChecksum(parsed.manifest)) continue;
        results.push(parsed);
      } catch {
        // Skip invalid package files without breaking the library.
      }
    }
  }
  return results.sort(
    (a, b) => a.manifest.id.localeCompare(b.manifest.id) || b.manifest.version - a.manifest.version,
  );
}

export async function resolveMotionStyleKit(
  stateDir: string | undefined,
  kitId: string,
  version?: number,
): Promise<{
  readonly kit: MotionStyleKitManifest;
  readonly tier: MotionStyleKitTier;
  readonly source: "builtin" | "imported";
  readonly author?: string;
} | undefined> {
  const builtin = getBuiltinStyleKit(kitId, version);
  const imported = (await readImportedPackages(stateDir)).filter(
    (pkg) =>
      pkg.manifest.id === kitId && (version === undefined || pkg.manifest.version === version),
  );
  const latestImported = imported[0];
  if (builtin && (!latestImported || builtin.version >= latestImported.manifest.version)) {
    return {
      kit: builtin,
      tier: builtin.tier ?? "free",
      source: "builtin",
      author: "MewQ Motion",
    };
  }
  if (latestImported) {
    return {
      kit: latestImported.manifest,
      tier: latestImported.tier,
      source: "imported",
      author: latestImported.author,
    };
  }
  return undefined;
}

export async function listInstalledStyleKits(stateDir?: string): Promise<{
  readonly kits: MotionInstalledStyleKitSummary[];
  readonly entitlement: MotionEntitlementState;
}> {
  const entitlement = await readMotionEntitlement(stateDir);
  const summaries: MotionInstalledStyleKitSummary[] = [];
  const seen = new Set<string>();

  for (const kit of listBuiltinStyleKits()) {
    const key = `${kit.id}@${kit.version}`;
    seen.add(key);
    const tier = kit.tier ?? "free";
    summaries.push(
      decodeSummary({
        id: kit.id,
        version: kit.version,
        name: kit.name,
        description: kit.description,
        freedom: kit.freedom,
        visualTheme: kit.visualTheme ?? "dark-engraving",
        tier,
        ratios: [...kit.ratios],
        source: "builtin",
        entitled: checkStyleKitEntitlement(entitlement, kit.id, tier),
        author: "MewQ Motion",
        ...(kit.masterGrade ? { masterGradePresetId: kit.masterGrade.presetId } : {}),
      }),
    );
  }

  for (const pkg of await readImportedPackages(stateDir)) {
    const kit = pkg.manifest;
    const key = `${kit.id}@${kit.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    summaries.push(
      decodeSummary({
        id: kit.id,
        version: kit.version,
        name: kit.name,
        description: kit.description,
        freedom: kit.freedom,
        visualTheme: kit.visualTheme ?? "dark-engraving",
        tier: pkg.tier,
        ratios: [...kit.ratios],
        source: "imported",
        entitled: checkStyleKitEntitlement(entitlement, kit.id, pkg.tier),
        author: pkg.author,
        ...(kit.masterGrade ? { masterGradePresetId: kit.masterGrade.presetId } : {}),
      }),
    );
  }

  return { kits: summaries, entitlement };
}

export async function exportStyleKitPackage(
  stateDir: string | undefined,
  kitId: string,
  version?: number,
): Promise<{
  readonly fileName: string;
  readonly packageJson: string;
  readonly pkg: MotionStyleKitPackage;
}> {
  const resolved = await resolveMotionStyleKit(stateDir, kitId, version);
  if (!resolved) {
    throw new Error(`Unknown style kit "${kitId}"${version ? ` v${version}` : ""}.`);
  }
  const pkg = decodePackage({
    format: MOTION_STYLE_KIT_PACKAGE_FORMAT,
    tier: resolved.tier,
    author: resolved.author ?? "MewQ Motion",
    exportedAt: DateTime.formatIso(DateTime.nowUnsafe()),
    checksum: computeStyleKitChecksum(resolved.kit),
    manifest: resolved.kit,
  });
  return {
    fileName: `${pkg.manifest.id}-v${pkg.manifest.version}.mewqkit`,
    packageJson: `${JSON.stringify(pkg, null, 2)}\n`,
    pkg,
  };
}

export async function importStyleKitPackage(
  stateDir: string,
  rawJson: string,
): Promise<{
  readonly imported: MotionStyleKitPackage;
  readonly kits: MotionInstalledStyleKitSummary[];
  readonly entitlement: MotionEntitlementState;
}> {
  if (rawJson.length > 512_000) {
    throw new Error("The .mewqkit package exceeds the 512 KB size limit.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid .mewqkit JSON package.");
  }
  let pkg: MotionStyleKitPackage;
  try {
    pkg = decodePackage(parsed);
  } catch (cause) {
    throw new Error(
      `Invalid .mewqkit package schema: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }

  const expectedChecksum = computeStyleKitChecksum(pkg.manifest);
  if (pkg.checksum !== expectedChecksum) {
    throw new Error("The .mewqkit package checksum failed integrity verification.");
  }

  const existingBuiltin = getBuiltinStyleKit(pkg.manifest.id, pkg.manifest.version);
  if (existingBuiltin) {
    throw new Error(
      `Built-in Style Kit "${pkg.manifest.id}@v${pkg.manifest.version}" cannot be overwritten. Bump the kit version or use a custom id.`,
    );
  }

  const root = (await kitsRootDir(stateDir, true))!;
  const versionDir = NodePath.join(root, pkg.manifest.id, `v${pkg.manifest.version}`);
  await NodeFSP.mkdir(versionDir, { recursive: true });
  const destination = NodePath.join(versionDir, PACKAGE_FILENAME);
  const temp = NodePath.join(versionDir, `.import-${NodeCrypto.randomUUID()}.json`);
  await NodeFSP.writeFile(temp, `${JSON.stringify(pkg, null, 2)}\n`, { flag: "wx" });
  try {
    await NodeFSP.rename(temp, destination);
  } finally {
    await NodeFSP.unlink(temp).catch(() => undefined);
  }

  const library = await listInstalledStyleKits(stateDir);
  return { imported: pkg, ...library };
}

export async function deleteImportedStyleKit(
  stateDir: string,
  kitId: string,
  version: number,
): Promise<{
  readonly kits: MotionInstalledStyleKitSummary[];
  readonly entitlement: MotionEntitlementState;
}> {
  if (!KIT_SLUG_PATTERN.test(kitId)) {
    throw new Error("Invalid style kit id.");
  }
  if (getBuiltinStyleKit(kitId, version)) {
    throw new Error("Built-in Style Kits cannot be deleted.");
  }
  const root = await kitsRootDir(stateDir, false);
  if (root) {
    const versionDir = NodePath.join(root, kitId, `v${version}`);
    await NodeFSP.rm(versionDir, { recursive: true, force: true });
  }
  return listInstalledStyleKits(stateDir);
}
