import { createHash } from "node:crypto";

import { tryGetCurrentAuthEndpointContext } from "@better-auth/core/context";

import type { DBAdapter, DBTransactionAdapter, Where } from "better-auth/adapters";

const REFERENCE_PREFIX = "session-ref:";
const REVOCATION_PATHS = new Set(["/revoke-session", "/revoke-other-sessions"]);

/** High-entropy random session tokens need a one-way digest, not password hashing. */
export function hashSessionToken(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Better Auth 1.7.28 expects raw tokens back after lookup/create/refresh. Unknown tokens in its
 * server-only session list become revocation references, never authentication credentials.
 * References can only select the authenticated owner's rows in the two revocation endpoints.
 */
function wrap(adapter: DBTransactionAdapter): DBTransactionAdapter {
  function query(where: Where[] | undefined): { where: Where[]; tokens: Map<string, string> } {
    const context = tryGetCurrentAuthEndpointContext();
    const current = context?.context.session;
    const tokens = new Map<string, string>();
    if (current) tokens.set(hashSessionToken(current.session.token), current.session.token);
    let referenceOwner: string | undefined;
    const convert = (value: unknown): unknown => {
      if (typeof value !== "string") return value;
      if (
        value.startsWith(REFERENCE_PREFIX) &&
        /^sha256:[a-f0-9]{64}$/.test(value.slice(REFERENCE_PREFIX.length)) &&
        current &&
        REVOCATION_PATHS.has(context?.path ?? "")
      ) {
        referenceOwner = current.user.id;
        const stored = value.slice(REFERENCE_PREFIX.length);
        tokens.set(stored, value);
        return stored;
      }
      const stored = hashSessionToken(value);
      tokens.set(stored, value);
      return stored;
    };
    const mapped = (where ?? []).map((condition): Where => {
      if (condition.field !== "token") return condition;
      return {
        ...condition,
        value: Array.isArray(condition.value)
          ? condition.value.map(convert)
          : convert(condition.value),
      } as Where;
    });
    if (referenceOwner) mapped.push({ field: "userId", value: referenceOwner });
    return { where: mapped, tokens };
  }

  function output<T>(result: T, tokens: ReadonlyMap<string, string>): T {
    if (!record(result) || typeof result.token !== "string") return result;
    return {
      ...result,
      token: tokens.get(result.token) ?? `${REFERENCE_PREFIX}${result.token}`,
    };
  }

  function write<T extends Record<string, unknown>>(data: T, tokens: Map<string, string>): T {
    if (typeof data.token !== "string") return data;
    const stored = hashSessionToken(data.token);
    tokens.set(stored, data.token);
    return { ...data, token: stored };
  }

  return {
    ...adapter,
    async create(input) {
      if (input.model !== "session") return adapter.create(input);
      const tokens = new Map<string, string>();
      return output(await adapter.create({ ...input, data: write(input.data, tokens) }), tokens);
    },
    async findOne(input) {
      if (input.model !== "session") return adapter.findOne(input);
      const { where, tokens } = query(input.where);
      return output(await adapter.findOne({ ...input, where }), tokens);
    },
    async findMany<T>(input: Parameters<DBTransactionAdapter["findMany"]>[0]): Promise<T[]> {
      if (input.model !== "session") return adapter.findMany<T>(input);
      const { where, tokens } = query(input.where);
      return (await adapter.findMany<T>({ ...input, where })).map((row) => output(row, tokens));
    },
    async count(input) {
      return adapter.count(
        input.model === "session" ? { ...input, where: query(input.where).where } : input,
      );
    },
    async update(input) {
      if (input.model !== "session") return adapter.update(input);
      const { where, tokens } = query(input.where);
      return output(
        await adapter.update({ ...input, where, update: write(input.update, tokens) }),
        tokens,
      );
    },
    async updateMany(input) {
      if (input.model !== "session") return adapter.updateMany(input);
      const { where, tokens } = query(input.where);
      return adapter.updateMany({ ...input, where, update: write(input.update, tokens) });
    },
    async delete(input) {
      return adapter.delete(
        input.model === "session" ? { ...input, where: query(input.where).where } : input,
      );
    },
    async deleteMany(input) {
      return adapter.deleteMany(
        input.model === "session" ? { ...input, where: query(input.where).where } : input,
      );
    },
    async consumeOne(input) {
      if (input.model !== "session") return adapter.consumeOne(input);
      const { where, tokens } = query(input.where);
      return output(await adapter.consumeOne({ ...input, where }), tokens);
    },
    async incrementOne(input) {
      if (input.model !== "session") return adapter.incrementOne(input);
      const { where, tokens } = query(input.where);
      return output(
        await adapter.incrementOne({ ...input, where, set: write(input.set ?? {}, tokens) }),
        tokens,
      );
    },
  };
}

export function hashedSessionAdapter(adapter: DBAdapter): DBAdapter {
  return {
    ...wrap(adapter),
    transaction: (callback) => adapter.transaction((transaction) => callback(wrap(transaction))),
  };
}
