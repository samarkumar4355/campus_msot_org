import { cookies } from "next/headers";

import type { HqCampusOption } from "@campus-msot/core/dal";

/**
 * The HQ campus selector (plan.md §5.5, §11.12; DS-5). The choice is a cookie and is used only to
 * filter what HQ lists show. It never reaches `scopeFor()`: the Super Admin's scope stays "all", and
 * no Server Action reads it.
 */
export const HQ_CAMPUS_COOKIE = "msot.hq_campus";

/** The selected campus if the cookie names a selectable (non-archived) campus, else null (= all). */
export async function readHqCampusFilter<T extends Pick<HqCampusOption, "id" | "label">>(
  options: readonly T[],
): Promise<T | null> {
  const value = (await cookies()).get(HQ_CAMPUS_COOKIE)?.value;
  if (!value) return null;
  return options.find((option) => option.id === value) ?? null;
}
