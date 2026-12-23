import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { signGithubBody, verifyGithubSignature } from "./signature.js";

const secret = "local-webhook-secret";
const body = Buffer.from('{"action":"opened"}');

describe("GitHub webhook signatures", () => {
  it("accepts a signature for the raw body", () => {
    const signature = signGithubBody(body, secret);
    assert.equal(verifyGithubSignature(body, signature, secret), true);
  });

  it("rejects a body that was changed after signing", () => {
    const signature = signGithubBody(body, secret);
    const changed = Buffer.from('{"action":"closed"}');
    assert.equal(verifyGithubSignature(changed, signature, secret), false);
  });

  it("rejects a signature created with a different secret", () => {
    const signature = signGithubBody(body, "another-webhook-secret");
    assert.equal(verifyGithubSignature(body, signature, secret), false);
  });

  it("rejects missing, empty, and non-SHA256 signatures", () => {
    assert.equal(verifyGithubSignature(body, undefined, secret), false);
    assert.equal(verifyGithubSignature(body, "sha256=", secret), false);
    assert.equal(verifyGithubSignature(body, "sha1=abc", secret), false);
    assert.equal(verifyGithubSignature(body, signGithubBody(body, secret), ""), false);
  });
});
