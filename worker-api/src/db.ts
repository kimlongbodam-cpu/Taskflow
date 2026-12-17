import { PrismaClient } from "@prisma/client";
import { PrismaD1 } from "@prisma/adapter-d1";

/** Remove Postgres-only `mode: "insensitive"` filters (SQLite LIKE is already case-insensitive for ASCII). */
function stripInsensitive(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(stripInsensitive);
    return;
  }
  if (!value || typeof value !== "object" || value instanceof Date) return;
  const obj = value as Record<string, unknown>;
  if (obj.mode === "insensitive") delete obj.mode;
  for (const v of Object.values(obj)) stripInsensitive(v);
}

const lowerFirst = (s: string) => s[0].toLowerCase() + s.slice(1);

function build(d1: D1Database) {
  const base = new PrismaClient({ adapter: new PrismaD1(d1) });
  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const a = args as Record<string, unknown> | undefined;
          if (a && "where" in a) stripInsensitive(a.where);
          // SQLite has no createMany({ skipDuplicates }): insert row by row and ignore unique conflicts.
          if (operation === "createMany" && a?.skipDuplicates) {
            const rows = (Array.isArray(a.data) ? a.data : [a.data]) as Record<string, unknown>[];
            const delegate = (base as unknown as Record<string, { create(x: unknown): Promise<unknown> }>)[lowerFirst(model)];
            let count = 0;
            for (const data of rows) {
              try {
                await delegate.create({ data });
                count++;
              } catch (e) {
                if ((e as { code?: string }).code !== "P2002") throw e;
              }
            }
            return { count } as never;
          }
          return query(args);
        },
      },
    },
  });
}

export type Db = ReturnType<typeof build>;

/**
 * D1 has no interactive transactions. Run `$transaction(async (tx) => …)` callbacks
 * sequentially on the same client (statements are individually atomic; optimistic
 * version checks still guard concurrent updates). Array-form batches pass through.
 */
function withSequentialTransactions(db: Db): Db {
  const proxy: Db = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "$transaction") {
        return (arg: unknown, opts?: unknown) =>
          typeof arg === "function"
            ? (arg as (tx: Db) => Promise<unknown>)(proxy)
            : (target.$transaction as (a: unknown, o?: unknown) => Promise<unknown>)(arg, opts);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  return proxy;
}

/**
 * A fresh Prisma client per request: Prisma's query batching keeps promises around, and
 * Workers refuse to settle a promise in a different request than the one that created it.
 */
export function getDb(d1: D1Database): Db {
  return withSequentialTransactions(build(d1));
}
