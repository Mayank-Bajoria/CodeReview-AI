import { readAiReviewConfig } from "../review/providerConfig.js";

function readString(value: string | undefined, fallback: string): string {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }
  return value;
}

function readPort(value: string | undefined): number {
  const raw = readString(value, "3000");
  const port = Number(raw);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }

  return port;
}

function readDatabaseUrl(value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    throw new Error("DATABASE_URL is required");
  }

  return value;
}

function readRequired(name: string, value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is required`);
  }

  return value.trim();
}

function readSessionSecret(value: string | undefined): string {
  const secret = readRequired("SESSION_SECRET", value);

  if (secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters");
  }

  return secret;
}

function readEncryptionKey(value: string | undefined): Buffer {
  const encoded = readRequired("TOKEN_ENCRYPTION_KEY", value);
  const key = Buffer.from(encoded, "base64");

  if (key.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be base64 that decodes to 32 bytes");
  }

  return key;
}

function readGithubOAuth(): GithubOAuthConfig | null {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim() ?? "";
  const callbackUrl = readString(
    process.env.GITHUB_CALLBACK_URL,
    "http://localhost:3000/api/auth/github/callback",
  );

  if (clientId === "" || clientSecret === "") {
    return null;
  }

  return { clientId, clientSecret, callbackUrl };
}

function readWebhookSecret(): string | null {
  const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim() ?? "";

  if (secret === "") {
    return null;
  }

  if (secret.length < 16) {
    throw new Error("GITHUB_WEBHOOK_SECRET must be at least 16 characters");
  }

  return secret;
}

export type GithubOAuthConfig = {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
};

const nodeEnv = readString(process.env.NODE_ENV, "development");

export const env = {
  nodeEnv,
  isProduction: nodeEnv === "production",
  port: readPort(process.env.PORT),
  clientOrigin: readString(process.env.CLIENT_ORIGIN, "http://localhost:5173"),
  databaseUrl: readDatabaseUrl(process.env.DATABASE_URL),
  sessionSecret: readSessionSecret(process.env.SESSION_SECRET),
  tokenEncryptionKey: readEncryptionKey(process.env.TOKEN_ENCRYPTION_KEY),
  github: readGithubOAuth(),
  githubWebhookSecret: readWebhookSecret(),
  aiReview: readAiReviewConfig(process.env),
};
