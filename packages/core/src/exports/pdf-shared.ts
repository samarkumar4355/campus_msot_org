export const PDF_PROMPT_ROWS = 2_000;
export const PDF_TTL_MS = 24 * 60 * 60 * 1_000;
export function humanize(value: string): string {
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[._-]/g, " ")
    .replace(/^./, (first) => first.toUpperCase());
}
