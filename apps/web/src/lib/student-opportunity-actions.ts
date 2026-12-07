"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { setOpportunityBookmarkAction } from "@campus-msot/core/opportunities";

export async function setOpportunityBookmark(id: string, saved: boolean): Promise<void> {
  await setOpportunityBookmarkAction({ id, saved }, { headers: await headers() });
  revalidatePath("/app/opportunities");
  revalidatePath(`/app/opportunities/item/${id}`);
  revalidatePath("/app/opportunities/saved");
}
