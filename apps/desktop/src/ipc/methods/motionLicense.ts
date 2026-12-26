import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as Clock from "effect/Clock";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { MotionLicenseRequest, MotionLicenseStatus } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { DesktopEnvironment } from "../../app/DesktopEnvironment.ts";
import { ElectronSafeStorage } from "../../electron/ElectronSafeStorage.ts";
import {
  LicenseCache,
  SignedLease,
  httpsAddress,
  verifyMotionLease,
  verifyMotionResponse,
  newInstallationSecret,
} from "../../settings/motionLicense.ts";
import { motionLicenseConfig as config } from "../../settings/motionLicenseConfig.ts";
import { MOTION_LICENSE_CHANNEL } from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";

const decodeCache = Schema.decodeUnknownEffect(Schema.fromJsonString(LicenseCache));
const encodeCache = Schema.encodeEffect(Schema.fromJsonString(LicenseCache));

export const makeMotionLicenseMethod = Effect.gen(function* () {
  const gate = yield* Semaphore.make(1);
  const env = yield* DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const storage = yield* ElectronSafeStorage;
  const dispatcher = yield* NodeHttpClient.makeDispatcherOptions({
    connect: { ca: config.tlsCertificate || undefined, rejectUnauthorized: true },
    maxResponseSize: 4096,
  });
  const http = yield* NodeHttpClient.makeUndici.pipe(
    Effect.provideService(NodeHttpClient.Dispatcher, dispatcher),
  );
  const directory = env.path.join(env.appDataDirectory, "MewQ Motion");
  const path = env.path.join(directory, "license.bin");
  const endpoint = httpsAddress(config.endpoint);
  const buyoutUrl = httpsAddress(config.buyoutUrl);
  const subscriptionUrl = httpsAddress(config.subscriptionUrl);
  const links = { ...(buyoutUrl && { buyoutUrl }), ...(subscriptionUrl && { subscriptionUrl }) };
  const persist = Effect.fn("MotionLicense.persist")(function* (cache: typeof LicenseCache.Type) {
    const bytes = yield* storage.encryptString(yield* encodeCache(cache));
    yield* fs.makeDirectory(directory, { recursive: true });
    yield* fs.writeFile(path + ".tmp", bytes, { mode: 0o600 });
    yield* fs.rename(path + ".tmp", path);
  });
  let lastChecked = 0;
  let revoked = false;
  const handle = Effect.fn("MotionLicense.handle")(function* (
    request: typeof MotionLicenseRequest.Type,
  ) {
    const status = (state: MotionLicenseStatus["state"]): MotionLicenseStatus => ({
      state,
      ...links,
    });
    if (!endpoint || !config.publicKeyDer) return status("unconfigured");
    if (
      !(yield* storage.isEncryptionAvailable) ||
      Option.getOrUndefined(yield* storage.selectedStorageBackend) === "basic_text"
    )
      return status("storage");
    const exists = yield* fs.exists(path);
    if (!exists && request.action !== "activate") return status("inactive");
    const cache: typeof LicenseCache.Type = exists
      ? yield* fs
          .readFile(path)
          .pipe(Effect.flatMap(storage.decryptString), Effect.flatMap(decodeCache))
      : { secret: newInstallationSecret() };
    const { secret } = cache;
    if (request.action === "forget") {
      yield* persist({ secret });
      return status("inactive");
    }
    const now = Math.floor((yield* Clock.currentTimeMillis) / 1000);
    lastChecked = Math.max(lastChecked, now);
    const previous =
      !revoked && cache.lease
        ? verifyMotionLease(cache.lease, secret, config.publicKeyDer, now)
        : null;
    const active = (lease: NonNullable<typeof previous>): MotionLicenseStatus => ({
      ...status("active"),
      plan: lease.expires === null ? "buyout" : "subscription",
      until: lease.until,
      ...(lease.expires !== null && { expires: lease.expires }),
    });
    if (request.action !== "activate" && !previous) return status("inactive");
    if (
      request.action === "status" &&
      previous?.valid &&
      lastChecked < previous.until &&
      now - previous.issued < 21600
    )
      return active(previous);
    if (request.action === "activate" && !/^MQ(-[A-Z2-7]{4}){8}$/.test(request.code))
      return status("denied");
    // Persist the installation secret before binding so a dropped response can be retried.
    if (!exists) yield* persist(cache);
    const body =
      request.action === "activate" ? { secret, code: request.code } : { secret, id: previous?.id };
    const result = yield* HttpClientRequest.post(endpoint).pipe(
      HttpClientRequest.bodyJson(body),
      Effect.flatMap((req) => http.pipe(HttpClient.withScope).execute(req)),
      Effect.flatMap((response) =>
        Effect.gen(function* () {
          if (response.status === 403) return "denied" as const;
          yield* HttpClientResponse.filterStatusOk(response);
          return yield* HttpClientResponse.schemaBodyJson(SignedLease)(response);
        }),
      ),
      Effect.timeout("8 seconds"),
      Effect.scoped,
      Effect.orElseSucceed(() => "offline" as const),
    );
    const checked = Math.floor((yield* Clock.currentTimeMillis) / 1000);
    lastChecked = Math.max(lastChecked, checked);
    if (result === "denied") {
      if (request.action !== "activate") {
        revoked = true;
        yield* persist({ secret });
      }
      return status("denied");
    }
    if (result === "offline") {
      if (request.action !== "activate" && cache.lease) {
        const cached = verifyMotionLease(cache.lease, secret, config.publicKeyDer, checked);
        if (cached?.valid && lastChecked < cached.until)
          return { ...active(cached), state: "offline" as const };
      }
      return status("offline");
    }
    const grant = verifyMotionResponse(
      result,
      secret,
      config.publicKeyDer,
      checked,
      request.action === "activate" ? undefined : previous?.id,
    );
    if (!grant) return status("denied");
    yield* persist({ secret, lease: result });
    revoked = false;
    lastChecked = checked;
    return active(grant);
  });
  const run = (request: typeof MotionLicenseRequest.Type) =>
    handle(request).pipe(
      gate.withPermits(1),
      Effect.orElseSucceed((): MotionLicenseStatus => ({ state: "storage", ...links })),
    );
  if (env.isPackaged && endpoint && config.publicKeyDer) {
    yield* Effect.gen(function* () {
      const result = yield* run({ action: "refresh" });
      const now = yield* Clock.currentTimeMillis;
      const delay = result.state === "offline" || result.state === "storage" ? 900_000 : 21_600_000;
      yield* Effect.sleep(
        result.until === undefined
          ? delay
          : Math.max(1000, Math.min(delay, result.until * 1000 - now)),
      );
    }).pipe(Effect.forever, Effect.forkScoped);
  }
  return makeIpcMethod({
    channel: MOTION_LICENSE_CHANNEL,
    payload: MotionLicenseRequest,
    result: MotionLicenseStatus,
    handler: run,
  });
});
