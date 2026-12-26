// @effect-diagnostics-next-line nodeBuiltinImport:off - Create disposable Ed25519 signing fixtures.
import * as NodeCrypto from "node:crypto";
import { expect, it } from "vite-plus/test";
import {
  httpsAddress,
  newInstallationSecret,
  verifyMotionLease,
  verifyMotionResponse,
} from "./motionLicense.ts";

it("binds an authenticated grant to its product, installation and offline window", () => {
  const { publicKey, privateKey } = NodeCrypto.generateKeyPairSync("ed25519");
  const der = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const secret = newInstallationSecret();
  const claims = {
    issued: 1000,
    until: 2000,
    expires: null,
    device: NodeCrypto.createHash("sha256").update(secret).digest("hex"),
    id: "a".repeat(32),
    product: "mewq-motion-v1",
  };
  function sign(values: unknown) {
    const body = Buffer.from(JSON.stringify(values));
    return {
      payload: body.toString("base64"),
      signature: NodeCrypto.sign(null, body, privateKey).toString("base64"),
    };
  }
  const token = sign(claims);
  expect(verifyMotionResponse(token, secret, der, 1100, claims.id)?.valid).toBe(true);
  expect(verifyMotionResponse(token, secret, der, 1100, "b".repeat(32))).toBeNull();
  expect(verifyMotionResponse(token, secret, der, 1301)).toBeNull();
  expect(verifyMotionLease(token, secret, der, 1301)?.valid).toBe(true);
  expect(
    verifyMotionLease({ ...token, signature: token.signature + "!" }, secret, der, 1100),
  ).toBeNull();
  const subscription = sign({ ...claims, expires: 1200, until: 1200 });
  expect(verifyMotionLease(subscription, secret, der, 1199)?.valid).toBe(true);
  expect(verifyMotionLease(subscription, secret, der, 1200)?.valid).toBe(false);
  expect(verifyMotionLease(token, secret, der, 1100)?.valid).toBe(true);
  expect(verifyMotionLease(token, secret, der, 2000)?.valid).toBe(false);
  expect(verifyMotionLease(token, newInstallationSecret(), der, 1100)).toBeNull();
  expect(
    verifyMotionLease(
      { ...token, payload: sign({ ...claims, until: 2200 }).payload },
      secret,
      der,
      1100,
    ),
  ).toBeNull();
  for (const override of [
    { product: "another" },
    { expires: 1700 },
    { until: 1000000 },
    { issued: 1500 },
  ]) {
    expect(verifyMotionLease(sign({ ...claims, ...override }), secret, der, 1100)).toBeNull();
  }
  expect(httpsAddress("http://example.com")).toBeUndefined();
  expect(httpsAddress("https://name:pass@example.com")).toBeUndefined();
});
