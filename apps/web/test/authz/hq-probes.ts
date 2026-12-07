/**
 * Executable AUTHZ probes for HQ Server Actions (Phase 7). Each probe prepares its own target rows
 * inside the matrix transaction and then calls the REAL `webAction` as the given fixture viewer, so
 * the matrix checks the deployed policy rather than a re-implementation of it.
 *
 * A probe resolves → "allow"; ForbiddenError / UnauthenticatedError → "deny". Anything else (a
 * validation or rule error) fails the matrix, because it means the probe input is wrong.
 */
import { randomUUID } from "node:crypto";

import { issueStaffInviteToken } from "@campus-msot/core/auth";
import {
  schema,
  type AuthzFixtureSet,
  type withAuthzRollback,
} from "@campus-msot/core/authz/testing";

import type { ActionRuntimeDeps, Viewer } from "@campus-msot/core/authz";

import {
  assignStudentAdminAction,
  changeAdminTitleAction,
  inviteStaffAdminAction,
  revokeAdminGrantAction,
} from "@/lib/hq-admin-actions";
import {
  activateCampusAction,
  archiveCampusAction,
  createBatchAction,
  createCampusAction,
  createSectionAction,
  createSessionAction,
  deactivateCampusAction,
  deleteSectionAction,
  renameSectionAction,
  restoreCampusAction,
  setBatchYearAction,
  setCurrentSessionAction,
  updateBatchAction,
  updateCampusAction,
  updateSessionAction,
} from "@/lib/hq-campus-actions";
import {
  addEmailDomainAction,
  setEmailDomainActiveAction,
  updateAccessSettingsAction,
  updatePrivacySettingsAction,
  updateRateLimitSettingsAction,
  updateSecuritySettingsAction,
  updateStalenessSettingsAction,
} from "@/lib/hq-settings-actions";
import { acceptStaffInviteAction } from "@/lib/staff-invite-actions";

/** The matrix transaction (or a savepoint of it). */
export type Tx = Parameters<Parameters<typeof withAuthzRollback>[0]>[0];

export interface ProbeContext {
  readonly tx: Tx;
  readonly fixtures: AuthzFixtureSet;
  readonly viewer: Viewer;
}

export type Probe = (ctx: ProbeContext) => Promise<unknown>;

let seq = 0;
const nextSeq = () => ++seq;

export function probeDeps(ctx: ProbeContext): ActionRuntimeDeps {
  return {
    db: ctx.tx,
    getViewer: () => Promise.resolve(ctx.viewer),
    withTransaction: (fn) => fn(ctx.tx as never),
    headers: new Headers({ "x-request-id": `matrix-${randomUUID()}` }),
  };
}

async function makeProbeCampus(tx: Tx, status: "active" | "inactive" | "archived" = "active") {
  const n = nextSeq();
  const [row] = await tx
    .insert(schema.campus)
    .values({ slug: `probe-campus-${n}`, name: `PROBE Campus ${n}`, status })
    .returning();
  return row!;
}

async function makeProbeBatch(tx: Tx) {
  const campus = await makeProbeCampus(tx);
  const [row] = await tx
    .insert(schema.batch)
    .values({ campusId: campus.id, startYear: 2030, endYear: 2034, label: "2030–2034" })
    .returning();
  return { campus, batch: row! };
}

async function makeProbeSection(tx: Tx) {
  const { campus, batch } = await makeProbeBatch(tx);
  const [row] = await tx
    .insert(schema.section)
    .values({ batchId: batch.id, code: "P" })
    .returning();
  return { campus, batch, section: row! };
}

async function makeProbeSession(tx: Tx) {
  const year = 2050 + nextSeq();
  const [row] = await tx
    .insert(schema.academicSession)
    .values({
      label: `${year}-${String((year + 1) % 100).padStart(2, "0")}`,
      startsOn: `${year}-07-01`,
      endsOn: `${year + 1}-06-30`,
    })
    .returning();
  return row!;
}

const campusFields = (slug: string) => ({
  name: "PROBE Campus",
  slug,
  displayLabel: null,
  city: null,
  state: null,
  description: null,
  status: "active",
});

/** Every Phase 7.2 action key → its probe. */
export const HQ_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "campus.create": (ctx) =>
    createCampusAction(campusFields(`probe-new-${nextSeq()}`), probeDeps(ctx)),
  "campus.update": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    return updateCampusAction(
      { campusId: campus.id, ...campusFields(campus.slug) },
      probeDeps(ctx),
    );
  },
  "campus.activate": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx, "inactive");
    return activateCampusAction({ campusId: campus.id }, probeDeps(ctx));
  },
  "campus.deactivate": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    return deactivateCampusAction({ campusId: campus.id }, probeDeps(ctx));
  },
  "campus.archive": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    return archiveCampusAction({ campusId: campus.id }, probeDeps(ctx));
  },
  "campus.restore": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx, "archived");
    return restoreCampusAction({ campusId: campus.id }, probeDeps(ctx));
  },
  "session.create": (ctx) => {
    const year = 2050 + nextSeq();
    return createSessionAction(
      {
        label: `${year}-${String((year + 1) % 100).padStart(2, "0")}`,
        startsOn: `${year}-07-01`,
        endsOn: `${year + 1}-06-30`,
      },
      probeDeps(ctx),
    );
  },
  "session.update": async (ctx) => {
    const session = await makeProbeSession(ctx.tx);
    return updateSessionAction(
      {
        sessionId: session.id,
        label: session.label,
        startsOn: session.startsOn,
        endsOn: session.endsOn,
      },
      probeDeps(ctx),
    );
  },
  "session.set_current": async (ctx) => {
    const session = await makeProbeSession(ctx.tx);
    return setCurrentSessionAction({ sessionId: session.id, rows: [] }, probeDeps(ctx));
  },
  "batch.create": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    return createBatchAction(
      {
        campusId: campus.id,
        startYear: 2031,
        endYear: 2035,
        programId: null,
        label: null,
        status: "active",
      },
      probeDeps(ctx),
    );
  },
  "batch.update": async (ctx) => {
    const { batch } = await makeProbeBatch(ctx.tx);
    return updateBatchAction(
      {
        batchId: batch.id,
        startYear: 2030,
        endYear: 2034,
        programId: null,
        label: "Renamed",
        status: "active",
      },
      probeDeps(ctx),
    );
  },
  "batch.year_set": async (ctx) => {
    const { batch } = await makeProbeBatch(ctx.tx);
    const session = await makeProbeSession(ctx.tx);
    return setBatchYearAction(
      { batchId: batch.id, sessionId: session.id, yearOfStudy: 1 },
      probeDeps(ctx),
    );
  },
  "section.create": async (ctx) => {
    const { campus, batch } = await makeProbeBatch(ctx.tx);
    return createSectionAction(
      { campusId: campus.id, batchId: batch.id, code: "Q" },
      probeDeps(ctx),
    );
  },
  "section.rename": async (ctx) => {
    const { section } = await makeProbeSection(ctx.tx);
    return renameSectionAction({ sectionId: section.id, code: "R" }, probeDeps(ctx));
  },
  "section.delete": async (ctx) => {
    const { section } = await makeProbeSection(ctx.tx);
    return deleteSectionAction({ sectionId: section.id }, probeDeps(ctx));
  },
};

// ── Phase 7.3: admin management ─────────────────────────────────────────────────────────────────

async function makeProbeUser(tx: Tx, status: "active" | "disabled" = "active") {
  const n = nextSeq();
  const [row] = await tx
    .insert(schema.user)
    .values({
      name: `PROBE User ${n}`,
      email: `probe.user.${n}.${randomUUID().slice(0, 6)}@staff.example.test`,
      emailVerified: status === "active",
      status,
    })
    .returning();
  return row!;
}

async function makeProbeGrant(tx: Tx, userId: string, campusId: string) {
  const [row] = await tx
    .insert(schema.roleAssignment)
    .values({ userId, role: "campus_admin", campusId, title: "campus_manager" })
    .returning();
  return row!;
}

/** Every Phase 7.3 action key → its probe. */
export const HQ_ADMIN_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "role.assign_student": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    const person = await makeProbeUser(ctx.tx);
    const n = nextSeq();
    const [student] = await ctx.tx
      .insert(schema.student)
      .values({
        campusId: campus.id,
        rollNo: `PROBE-${n}`,
        fullName: `PROBE Student ${n}`,
        officialEmail: person.email,
        status: "active",
        userId: person.id,
      })
      .returning();
    return assignStudentAdminAction(
      { campusId: campus.id, studentId: student!.id, title: "president", note: null },
      probeDeps(ctx),
    );
  },
  "role.invite_staff": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    return inviteStaffAdminAction(
      {
        campusId: campus.id,
        name: "PROBE Staff",
        email: `probe.invite.${nextSeq()}.${randomUUID().slice(0, 6)}@outside.example.test`,
        title: "campus_manager",
        domainException: true,
        exceptionReason: "Authorization matrix probe (synthetic address).",
      },
      probeDeps(ctx),
    );
  },
  "role.revoke": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    const person = await makeProbeUser(ctx.tx);
    const grant = await makeProbeGrant(ctx.tx, person.id, campus.id);
    return revokeAdminGrantAction({ grantId: grant.id, reason: "matrix probe" }, probeDeps(ctx));
  },
  "role.title_change": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    const person = await makeProbeUser(ctx.tx);
    const grant = await makeProbeGrant(ctx.tx, person.id, campus.id);
    return changeAdminTitleAction(
      { grantId: grant.id, title: "faculty_coordinator" },
      probeDeps(ctx),
    );
  },
  // Public: the token is the credential. Every fixture accepts its own fresh invite for real.
  "auth.staff_invite_accept": async (ctx) => {
    const campus = await makeProbeCampus(ctx.tx);
    const person = await makeProbeUser(ctx.tx, "disabled");
    await makeProbeGrant(ctx.tx, person.id, campus.id);
    const { rawToken } = await issueStaffInviteToken(ctx.tx, person.id);
    return acceptStaffInviteAction(
      {
        token: rawToken,
        name: "PROBE Staff",
        newPassword: "probe-password-2026",
        confirmPassword: "probe-password-2026",
      },
      probeDeps(ctx),
    );
  },
};

/** Every Phase 7.4 action key → its probe. */
export const HQ_SETTINGS_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "settings.domain_add": (ctx) =>
    addEmailDomainAction(
      { domain: `probe-${nextSeq()}.example.test`, kind: "staff", campusHintId: null },
      probeDeps(ctx),
    ),
  "settings.domain_set_active": async (ctx) => {
    const [row] = await ctx.tx
      .insert(schema.allowedEmailDomain)
      .values({ domain: `probe-toggle-${nextSeq()}.example.test`, kind: "student", active: true })
      .returning({ id: schema.allowedEmailDomain.id });
    return setEmailDomainActiveAction({ domainId: row!.id, active: false }, probeDeps(ctx));
  },
  "settings.update_access": (ctx) =>
    updateAccessSettingsAction({ crossCampus: false, studentScope: "campus" }, probeDeps(ctx)),
  "settings.update_staleness": (ctx) =>
    updateStalenessSettingsAction({ apiHours: 48, manualDays: 30 }, probeDeps(ctx)),
  "settings.update_rate_limits": (ctx) =>
    updateRateLimitSettingsAction(
      {
        loginPerEmailLimit: 6,
        loginPerEmailMinutes: 15,
        loginPerIpLimit: 30,
        loginPerIpMinutes: 15,
        activationPerEmailLimit: 5,
        activationPerEmailMinutes: 60,
        activationPerIpLimit: 20,
        activationPerIpMinutes: 60,
        resetPerEmailLimit: 3,
        resetPerEmailMinutes: 60,
        rollNumberAttemptsPerToken: 5,
      },
      probeDeps(ctx),
    ),
  "settings.update_security": (ctx) =>
    updateSecuritySettingsAction({ requireMfaForCampusAdmins: true }, probeDeps(ctx)),
  "settings.update_privacy": (ctx) =>
    updatePrivacySettingsAction(
      { audiences: { "student_profile.bio": "campus_admin_student" } },
      probeDeps(ctx),
    ),
};
