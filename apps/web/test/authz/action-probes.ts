import { schema } from "@campus-msot/core/authz/testing";

import { ACADEMIC_ACTION_PROBES } from "./academic-probes";
import { CLUB_AND_LANDING_ACTION_PROBES } from "./club-landing-probes";
import { CODEFORCES_ACTION_PROBES } from "./codeforces-probes";
import { COMMUNITY_ACTION_PROBES } from "./community-probes";
import { EVENT_ACTION_PROBES } from "./event-probes";
import { GITHUB_ACTION_PROBES } from "./github-probes";
import { HANDLE_ACTION_PROBES } from "./handle-probes";
import {
  HQ_ACTION_PROBES,
  HQ_ADMIN_ACTION_PROBES,
  HQ_SETTINGS_ACTION_PROBES,
  type Probe,
} from "./hq-probes";
import { probeDeps } from "./hq-probes";
import { IMPORT_ACTION_PROBES } from "./import-probes";
import { JOB_ACTION_PROBES } from "./jobs-probes";
import { ONBOARDING_ACTION_PROBES } from "./onboarding-probes";
import { OPPORTUNITY_ACTION_PROBES } from "./opportunity-probes";
import { PRODUCT_ACTION_PROBES } from "./product-probes";
import { SCORING_ACTION_PROBES } from "./scoring-probes";
import { STUDENT_ACTION_PROBES } from "./student-probes";
import { WORK_ACTION_PROBES } from "./work-probes";

import { revokeOwnSessionAction } from "@/lib/settings-actions";

export const ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "auth.session_revoke": async (ctx) => {
    const [session] = await ctx.tx
      .insert(schema.session)
      .values({
        userId: ctx.viewer.userId ?? ctx.fixtures.fixtures.stuG1.userId!,
        token: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
      })
      .returning({ id: schema.session.id });
    if (!session) throw new Error("Missing session probe.");
    return revokeOwnSessionAction({ sessionId: session.id }, probeDeps(ctx));
  },
  ...WORK_ACTION_PROBES,
  ...ACADEMIC_ACTION_PROBES,
  ...SCORING_ACTION_PROBES,
  ...CODEFORCES_ACTION_PROBES,
  ...GITHUB_ACTION_PROBES,
  ...HQ_ACTION_PROBES,
  ...HQ_ADMIN_ACTION_PROBES,
  ...HQ_SETTINGS_ACTION_PROBES,
  ...STUDENT_ACTION_PROBES,
  ...IMPORT_ACTION_PROBES,
  ...HANDLE_ACTION_PROBES,
  ...ONBOARDING_ACTION_PROBES,
  ...OPPORTUNITY_ACTION_PROBES,
  ...EVENT_ACTION_PROBES,
  ...CLUB_AND_LANDING_ACTION_PROBES,
  ...JOB_ACTION_PROBES,
  ...COMMUNITY_ACTION_PROBES,
  ...PRODUCT_ACTION_PROBES,
};
