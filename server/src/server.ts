import "dotenv/config";
import { deleteExpiredSessions } from "./auth/prismaSessionStore.js";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";

const app = createApp();

try {
  await prisma.$connect();
} catch (error) {
  console.error("Failed to connect to PostgreSQL");
  console.error(error);
  process.exit(1);
}

await deleteExpiredSessions();

const cleanupTimer = setInterval(() => {
  void deleteExpiredSessions().catch(() => {
    console.error("Failed to clean up expired sessions");
  });
}, 60 * 60 * 1000);
cleanupTimer.unref();

const server = app.listen(env.port, () => {
  console.log(`Server is running on http://localhost:${env.port}`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => {
  void shutdown();
});

process.on("SIGTERM", () => {
  void shutdown();
});
