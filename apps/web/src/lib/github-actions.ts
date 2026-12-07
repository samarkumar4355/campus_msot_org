"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  type createGithubChallenge,
  startGithubAction,
  GITHUB_STATE_COOKIE,
  unlinkGithubAction,
} from "@campus-msot/core/github";

export async function startGithubVerificationForm(form: FormData): Promise<void> {
  const returnPath =
    form.get("returnPath") === "/app/onboarding" ? "/app/onboarding" : "/app/me/profile";
  let challenge: Awaited<ReturnType<typeof createGithubChallenge>>;
  try {
    challenge = await startGithubAction({ returnPath }, { headers: await headers() });
  } catch {
    redirect(`${returnPath}?github=unavailable`);
  }
  (await cookies()).set(GITHUB_STATE_COOKIE, challenge.state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  redirect(challenge.url);
}
export async function unlinkGithubVerificationForm(form: FormData): Promise<void> {
  const returnPath =
    form.get("returnPath") === "/app/onboarding" ? "/app/onboarding" : "/app/me/profile";
  await unlinkGithubAction({}, { headers: await headers() });
  redirect(`${returnPath}?github=unlinked`);
}
