"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  activateOssPolicyAction,
  disqualifyPrAction,
  resyncGithubAction,
} from "@campus-msot/core/oss";

export async function resyncGithubForm(): Promise<void> {
  await resyncGithubAction({}, { headers: await headers() });
  revalidatePath("/app/open-source");
  redirect("/app/open-source?sync=requested");
}
export async function disqualifyPrForm(form: FormData): Promise<void> {
  const result = await disqualifyPrAction(
    { prId: form.get("prId"), reason: form.get("reason") },
    { headers: await headers() },
  );
  revalidatePath("/app/open-source", "layout");
  revalidatePath("/admin/open-source", "layout");
  revalidatePath("/hq/open-source", "layout");
  const zone = form.get("zone") === "hq" ? "hq" : "admin";
  redirect(`/${zone}/students/${result.studentId}?tab=open-source&saved=pr_disqualified`);
}
export async function activateOssPolicyForm(form: FormData): Promise<void> {
  const denylist = form.get("denylist");
  if (typeof denylist !== "string") throw new Error("Owner denylist must be text");
  await activateOssPolicyAction(
    {
      internalOwnerDenylist: denylist.split(/[\s,]+/).filter(Boolean),
      excludeOtherStudents: form.get("excludeOtherStudents") === "on",
      enrolmentWindow: form.get("enrolmentWindow") === "on",
    },
    { headers: await headers() },
  );
  revalidatePath("/hq/settings/oss");
  redirect("/hq/settings/oss?saved=1");
}
