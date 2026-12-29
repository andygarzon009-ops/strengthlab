import { PrismaClient } from "@/app/generated/prisma";
import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

function createPrismaClient() {
  // The Supabase pooler allows 200 clients across every server instance. With
  // pg's defaults (10 each, released by a timer that stops when Vercel
  // suspends the instance) idle instances hoarded them until pages crashed
  // with EMAXCONN. So: few per instance, and attachDatabasePool keeps the
  // instance awake just long enough to hand idle ones back.
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL!,
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 15_000,
  });
  attachDatabasePool(pool);
  const adapter = new PrismaPg(pool, { schema: "public" });
  return new PrismaClient({ adapter } as any);
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
