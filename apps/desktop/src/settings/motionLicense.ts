// @effect-diagnostics-next-line nodeBuiltinImport:off - Verify Ed25519 SPKI signatures with Node's native crypto implementation.
import * as NodeCrypto from "node:crypto";
import * as Schema from "effect/Schema";
export const newInstallationSecret = () => NodeCrypto.randomBytes(32).toString("hex");

export const SignedLease = Schema.Struct({ payload: Schema.String, signature: Schema.String });
export const LicenseCache = Schema.Struct({
  secret: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  lease: Schema.optionalKey(SignedLease),
});
const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      product: Schema.Literal("mewq-motion-v1"),
      id: Schema.String.check(Schema.isPattern(/^[a-f0-9]{32}$/)),
      device: Schema.String,
      issued: Schema.Int,
      until: Schema.Int,
      expires: Schema.NullOr(Schema.Int),
    }),
  ),
);

export function verifyMotionLease(
  lease: typeof SignedLease.Type,
  secret: string,
  publicKeyDer: string,
  now: number,
) {
  try {
    const key = NodeCrypto.createPublicKey({
      key: Buffer.from(publicKeyDer, "base64"),
      format: "der",
      type: "spki",
    });
    const body = Buffer.from(lease.payload, "base64");
    const signature = Buffer.from(lease.signature, "base64");
    if (
      key.asymmetricKeyType !== "ed25519" ||
      !Number.isSafeInteger(now) ||
      body.toString("base64") !== lease.payload ||
      signature.length !== 64 ||
      signature.toString("base64") !== lease.signature ||
      !NodeCrypto.verify(null, body, key, signature)
    )
      return null;
    const grant = decode(body.toString("utf8"));
    if (
      grant.device !== NodeCrypto.createHash("sha256").update(secret).digest("hex") ||
      grant.issued < 0 ||
      grant.issued > now + 300 ||
      grant.until <= grant.issued ||
      grant.until - grant.issued > 7 * 86400 ||
      (grant.expires !== null && grant.until > grant.expires)
    )
      return null;
    return { ...grant, valid: now < grant.until };
  } catch {
    return null;
  }
}

export function verifyMotionResponse(
  lease: typeof SignedLease.Type,
  secret: string,
  publicKeyDer: string,
  now: number,
  expectedId?: string,
) {
  const grant = verifyMotionLease(lease, secret, publicKeyDer, now);
  if (
    !grant?.valid ||
    grant.issued < now - 300 ||
    (expectedId !== undefined && grant.id !== expectedId)
  )
    return null;
  return grant;
}

export function httpsAddress(value: string) {
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
}
