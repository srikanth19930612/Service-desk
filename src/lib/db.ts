import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";
// Every server path loads the database client, so every form's messages are the plain ones.
import "@/lib/form-messages";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Creating the client does not connect: the pool opens on the first query. `next build`
 * imports every page with no database configured (e.g. inside a Docker build), so this must
 * not throw when DATABASE_URL is missing; the startup check (env-check.ts) requires it before
 * the web server or worker serves anything.
 */
function createClient() {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
}

// Reuse one client across hot reloads in development.
export const db = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

/** Runs `work` in the caller's transaction when there is one, else in one of its own. */
export const within = <T>(outer: Prisma.TransactionClient | undefined, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => (outer ? work(outer) : db.$transaction(work));
