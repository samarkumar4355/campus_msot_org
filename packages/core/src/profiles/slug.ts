import { randomInt } from "node:crypto";

const SLUG_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
const SUFFIX_LENGTH = 4;

export const PROFILE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4}$/;

/**
 * Derive the `firstname-lastname` base from a student's full name (never from roll number or email).
 * Trailing pure-digit tokens (e.g. `"001"` in `"DEMO Student 001"`) are dropped when non-numeric
 * tokens exist so the generated slug stays human-readable.
 */
export function buildProfileSlugBase(fullName: string): string {
  const rawTokens = fullName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  if (!rawTokens || rawTokens.length === 0) return "student";

  const tokens = [...rawTokens];
  while (tokens.length > 1 && /^[0-9]+$/.test(tokens[tokens.length - 1]!)) {
    tokens.pop();
  }

  const first = tokens[0]!.slice(0, 30);
  const last = tokens.length > 1 ? tokens[tokens.length - 1]!.slice(0, 30) : null;
  return last ? `${first}-${last}` : first;
}

/** Generate a random `firstname-lastname-<4 chars>` slug using CSPRNG characters. */
export function generateProfileSlug(fullName: string): string {
  const base = buildProfileSlugBase(fullName);
  let suffix = "";
  for (let i = 0; i < SUFFIX_LENGTH; i++) {
    suffix += SLUG_ALPHABET[randomInt(0, SLUG_ALPHABET.length)]!;
  }
  return `${base}-${suffix}`;
}
