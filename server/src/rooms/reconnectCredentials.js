import { createHash, randomBytes } from "node:crypto";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function issueReconnectCredential() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashReconnectCredential(token) };
}

export function hashReconnectCredential(token) {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}
