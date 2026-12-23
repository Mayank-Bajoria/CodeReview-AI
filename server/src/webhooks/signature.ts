import { createHmac } from "node:crypto";
import { secretsMatch } from "../auth/compare.js";

const SIGNATURE_PREFIX = "sha256=";

export function signGithubBody(body: Buffer, secret: string): string {
  const digest = createHmac("sha256", secret).update(body).digest("hex");
  return `${SIGNATURE_PREFIX}${digest}`;
}

export function verifyGithubSignature(
  body: Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader?.startsWith(SIGNATURE_PREFIX) || secret.trim() === "") {
    return false;
  }

  const received = signatureHeader.slice(SIGNATURE_PREFIX.length);
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  return secretsMatch(expected, received);
}
