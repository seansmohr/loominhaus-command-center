import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export function prismaTokenCache() {
  return {
    async read(key: string) {
      const row = await prisma.oauthToken.findUnique({ where: { cacheKey: key } });
      if (!row) return null;
      return {
        accessToken: row.accessToken,
        expiresAt: row.expiresAt ? row.expiresAt.getTime() : null,
        scope: row.scope ?? undefined,
      };
    },
    async write(
      key: string,
      token: { accessToken: string; expiresAt: number | null; scope?: string },
    ) {
      await prisma.oauthToken.upsert({
        where: { cacheKey: key },
        create: {
          cacheKey: key,
          accessToken: token.accessToken,
          expiresAt: token.expiresAt ? new Date(token.expiresAt) : null,
          scope: token.scope,
        },
        update: {
          accessToken: token.accessToken,
          expiresAt: token.expiresAt ? new Date(token.expiresAt) : null,
          scope: token.scope,
        },
      });
    },
  };
}
