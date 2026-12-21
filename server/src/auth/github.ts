import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { encryptSecret } from "./tokenCrypto.js";

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const USER_URL = "https://api.github.com/user";
const EMAILS_URL = "https://api.github.com/user/emails";

export class GithubNotConfiguredError extends Error {
  constructor() {
    super("GitHub sign-in is not configured");
    this.name = "GithubNotConfiguredError";
  }
}

type GithubProfile = {
  id: number;
  login: string;
  name: string | null;
  email: string | null;
  avatar_url: string | null;
};

type GithubEmail = {
  email: string;
  primary: boolean;
  verified: boolean;
};

function requireGithubConfig() {
  if (!env.github) {
    throw new GithubNotConfiguredError();
  }

  return env.github;
}

export function githubAuthorizeUrl(state: string): string {
  const github = requireGithubConfig();
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", github.clientId);
  url.searchParams.set("redirect_uri", github.callbackUrl);
  url.searchParams.set("scope", "read:user user:email repo");
  url.searchParams.set("state", state);
  return url.toString();
}

export function githubHeaders(accessToken: string): Headers {
  return new Headers({
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${accessToken}`,
    "User-Agent": "CodeReview-AI",
    "X-GitHub-Api-Version": "2022-11-28",
  });
}

async function exchangeCode(code: string): Promise<{ token: string; scope: string }> {
  const github = requireGithubConfig();
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: github.clientId,
      client_secret: github.clientSecret,
      code,
      redirect_uri: github.callbackUrl,
    }),
  });

  if (!response.ok) {
    throw new Error("GitHub token exchange failed");
  }

  const body: unknown = await response.json();
  if (!isTokenResponse(body)) {
    throw new Error("GitHub token exchange failed");
  }

  return { token: body.access_token, scope: body.scope ?? "" };
}

function isTokenResponse(
  value: unknown,
): value is { access_token: string; scope?: string } {
  if (typeof value !== "object" || value === null || !("access_token" in value)) {
    return false;
  }

  return typeof value.access_token === "string" && value.access_token !== "";
}

function isProfile(value: unknown): value is GithubProfile {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "number" &&
    typeof record.login === "string" &&
    (record.name === null || typeof record.name === "string") &&
    (record.email === null || typeof record.email === "string") &&
    (record.avatar_url === null || typeof record.avatar_url === "string")
  );
}

function isEmail(value: unknown): value is GithubEmail {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return (
    typeof record.email === "string" &&
    typeof record.primary === "boolean" &&
    typeof record.verified === "boolean"
  );
}

async function fetchProfile(accessToken: string): Promise<GithubProfile> {
  const response = await fetch(USER_URL, { headers: githubHeaders(accessToken) });

  if (!response.ok) {
    throw new Error("GitHub profile request failed");
  }

  const body: unknown = await response.json();
  if (!isProfile(body)) {
    throw new Error("GitHub profile request failed");
  }

  return body;
}

async function fetchVerifiedEmail(accessToken: string): Promise<string | null> {
  const response = await fetch(EMAILS_URL, {
    headers: githubHeaders(accessToken),
  });

  if (!response.ok) {
    return null;
  }

  const body: unknown = await response.json();
  if (!Array.isArray(body)) {
    return null;
  }

  const emails = body.filter(isEmail);
  const selected =
    emails.find((email) => email.primary && email.verified) ??
    emails.find((email) => email.verified);

  return selected?.email ?? null;
}

function profileEmail(profile: GithubProfile, verifiedEmail: string | null): string | null {
  if (profile.email && profile.email.trim() !== "") {
    return profile.email;
  }

  return verifiedEmail;
}

export async function signInWithGithubCode(code: string): Promise<string> {
  const { token, scope } = await exchangeCode(code);
  const profile = await fetchProfile(token);
  const email = profileEmail(profile, await fetchVerifiedEmail(token));
  const githubId = String(profile.id);

  const user = await prisma.user.upsert({
    where: { githubId },
    create: {
      githubId,
      login: profile.login,
      name: profile.name,
      email,
      avatarUrl: profile.avatar_url,
    },
    update: {
      login: profile.login,
      name: profile.name,
      email,
      avatarUrl: profile.avatar_url,
    },
  });

  const accessTokenEnc = encryptSecret(token);

  await prisma.githubCredential.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      accessTokenEnc,
      scope,
    },
    update: {
      accessTokenEnc,
      scope,
    },
  });

  return user.id;
}
