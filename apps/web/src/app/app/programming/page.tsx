import { redirect } from "next/navigation";

import { checkMemberZoneAccess } from "@/lib/zone-guards";

export default async function ProgrammingRedirectPage() {
  const access = await checkMemberZoneAccess("/app/programming");
  if (!access.allowed) return null;
  redirect("/app/programming/leetcode");
}
