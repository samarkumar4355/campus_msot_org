/**
 * Executable AUTHZ probes for the Phase 10.3 onboarding Server Actions, run as each fixture viewer
 * (own record only: the student comes from the session, never from the input).
 */
import { probeDeps, type Probe } from "./hq-probes";

import {
  finishOnboardingAction,
  saveOnboardingOptionalAction,
  saveOnboardingRequiredAction,
} from "@/lib/onboarding-actions";
import { regenerateProfileSlugAction, saveProfileAction } from "@/lib/profile-actions";

let seq = 0;
const next = () => ++seq;

export const ONBOARDING_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "profile.save": (ctx) => {
    const n = next();
    return saveProfileAction(
      {
        github: `prb-edit-${n}`,
        linkedin: `linkedin.com/in/prb-edit-${n}`,
        resumeUrl: `https://drive.google.com/file/d/edit-${n}/view`,
        leetcode: `prb_edit_${n}`,
        codeforces: `edit_cf_${n}`,
        bio: "DEMO profile",
        interests: "Databases",
        otherLinks: "Docs | https://docs.example.test",
        shareResumeWithMembers: false,
      },
      probeDeps(ctx),
    );
  },
  "profile.regenerate_slug": (ctx) => regenerateProfileSlugAction({}, probeDeps(ctx)),
  "onboarding.save_required": (ctx) => {
    const n = next();
    return saveOnboardingRequiredAction(
      {
        github: `prb-gh-${n}`,
        linkedin: `linkedin.com/in/prb-li-${n}`,
        resumeUrl: `https://drive.google.com/file/d/prb-${n}/view`,
        leetcode: `prb_lc_${n}`,
      },
      probeDeps(ctx),
    );
  },
  "onboarding.save_optional": (ctx) =>
    saveOnboardingOptionalAction(
      {
        codeforces: `prb_cf_${next()}`,
        codechef: null,
        gfg: null,
        hackerrank: null,
        portfolioUrl: null,
        bio: "DEMO probe bio",
        skills: "TypeScript, SQL",
        track: null,
        phone: null,
      },
      probeDeps(ctx),
    ),
  "onboarding.finish": (ctx) =>
    finishOnboardingAction({ shareResumeWithMembers: false }, probeDeps(ctx)),
};
