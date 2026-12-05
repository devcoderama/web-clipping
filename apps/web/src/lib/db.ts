import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // SQLite file diatur lewat DATABASE_URL di .env:
    // DATABASE_URL="file:/data/web-clipping.db"
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export const DATA_DIR = process.env.DATA_DIR ?? "/data";

export function videoDir(videoId: string) {
  return `${DATA_DIR}/videos/${videoId}`;
}

export function clipsDir(videoId: string) {
  return `${videoDir(videoId)}/clips`;
}
