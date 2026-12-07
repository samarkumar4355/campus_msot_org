/**
 * Onboarding wizard (Prompt 10.3; plan.md §6.3, §11.2, PROF-01…04). Three steps, each saved on
 * the server:
 *
 * 1. required links: GitHub, LinkedIn, Resume URL, LeetCode (`saveOnboardingRequired`);
 * 2. optional: Codeforces, CodeChef, GFG, HackerRank, portfolio, bio, skills, track, phone
 *    (`saveOnboardingOptional`, skippable);
 * 3. "How others see you" (`getOwnMemberPreview`, the `members` projector) and the sharing opt-in;
 *    `finishOnboarding` sets `profile_completed_at`, which opens the profile gate.
 *
 * Every function acts on `scope.ownStudentId` only. Roster fields (name, roll number, email,
 * campus, batch, section) are read-only here.
 */
import { and, eq } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import {
  ForbiddenError,
  NotFoundError,
  PROF01_FIELD_COUNT,
  computeProfileCompletionPercent,
  project,
  ValidationError,
  type Scope,
} from "../authz";
import {
  generateProfileSlug,
  normalizePhone,
  normalizePlatformHandle,
  normalizeProfileLink,
  normalizeResumeUrl,
  PLATFORM_LABELS,
  type NormalizedHandle,
  type ProfileHandlePlatform,
} from "../profiles";
import { editProfileSchema, type EditProfileInput } from "../profiles/edit";
import {
  HANDLE_CONFLICT_MESSAGE,
  listStudentHandles,
  setOwnHandles,
  type StudentHandleView,
} from "./external-accounts";
import { assertValidScope } from "./index";
import { consumeProfileSave } from "./profile-rate-limit";
import {
  getHqFieldAudiences,
  getOwnFieldVisibility,
  setOwnFieldVisibility,
  validateProfileVisibility,
} from "./profile-visibility";
import { RuleViolationError } from "./rules";

const { batch, campus, enrolment, section, student, studentProfile } = schema;

export const PROFILE_TEXT_LIMITS = {
  bioMaxChars: 600,
  skillsMax: 30,
  skillMaxChars: 40,
  trackMaxChars: 80,
} as const;

export const ONBOARDING_REQUIRED_PLATFORMS = ["github", "linkedin", "leetcode"] as const;
export const ONBOARDING_OPTIONAL_PLATFORMS = [
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
] as const;

function ownStudentId(scope: Scope): string {
  assertValidScope(scope);
  if (!scope.ownStudentId) {
    throw new ForbiddenError("A linked student record is required.", "no_student_record");
  }
  return scope.ownStudentId;
}

function readTracks(settings: Record<string, unknown>): readonly string[] | null {
  const raw = settings.tracks;
  if (!Array.isArray(raw)) return null;
  const tracks = raw
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim());
  return tracks.length > 0 ? tracks : null;
}

// ── Read ─────────────────────────────────────────────────────────────────────────────────────

export interface OwnProfileSnapshot {
  readonly studentId: string;
  readonly roster: {
    readonly fullName: string;
    readonly rollNo: string;
    readonly officialEmail: string;
    readonly campusLabel: string;
    readonly batchLabel: string | null;
    readonly sectionCode: string | null;
  };
  readonly phone: string | null;
  readonly profile: {
    readonly bio: string | null;
    readonly skills: readonly string[];
    readonly interests: readonly string[];
    readonly otherLinks: readonly { readonly label: string; readonly url: string }[];
    readonly track: string | null;
    readonly resumeUrl: string | null;
    readonly portfolioUrl: string | null;
    readonly shareResumeWithMembers: boolean;
    readonly profileSlug: string | null;
    readonly profileSlugRegeneratedAt: Date | null;
    readonly profileCompletedAt: Date | null;
  };
  readonly handles: readonly StudentHandleView[];
  /** Configured campus tracks, or `null` when the campus has none (free text, ≤ 80 chars). */
  readonly trackOptions: readonly string[] | null;
  /** Required items still missing (labels), in PROF-01 order. */
  readonly missingRequired: readonly string[];
  readonly completionPercent: number;
}

/** The signed-in student's own profile, roster fields and handles (onboarding, Edit Profile). */
export async function getOwnProfileSnapshot(
  scope: Scope,
  db: Executor = getDb(),
): Promise<OwnProfileSnapshot> {
  const studentId = ownStudentId(scope);
  const [row] = await db
    .select({
      student,
      campusName: campus.name,
      campusLabel: campus.displayLabel,
      campusSettings: campus.settings,
    })
    .from(student)
    .innerJoin(campus, eq(campus.id, student.campusId))
    .where(eq(student.id, studentId))
    .limit(1);
  if (!row) throw new NotFoundError("Student not found.");

  const [profileRow] = await db
    .select()
    .from(studentProfile)
    .where(eq(studentProfile.studentId, studentId))
    .limit(1);
  const [enrolled] = await db
    .select({ batchId: enrolment.batchId, batchLabel: batch.label, sectionCode: section.code })
    .from(enrolment)
    .innerJoin(batch, eq(batch.id, enrolment.batchId))
    .leftJoin(section, eq(section.id, enrolment.sectionId))
    .where(and(eq(enrolment.studentId, studentId), eq(enrolment.isActive, true)))
    .limit(1);
  const handles = await listStudentHandles(scope, studentId, db);
  const visibility = await getOwnFieldVisibility(scope, db);
  const resumeAudience =
    visibility.studentAudiences?.["student_profile.resumeUrl"] ??
    visibility.studentAudiences?.resumeUrl ??
    visibility.audiences?.["student_profile.resumeUrl"] ??
    visibility.audiences?.resumeUrl;
  const leetcode = handles.find((h) => h.platform === "leetcode");

  const missingRequired: string[] = [];
  if (!profileRow?.githubUrl) missingRequired.push("GitHub");
  if (!profileRow?.linkedinUrl) missingRequired.push("LinkedIn");
  if (!profileRow?.resumeUrl) missingRequired.push("Resume URL");
  if (!leetcode) missingRequired.push("LeetCode");
  if (!enrolled) missingRequired.push("Batch (assigned by your campus admin)");

  return {
    studentId,
    roster: {
      fullName: row.student.fullName,
      rollNo: row.student.rollNo,
      officialEmail: row.student.officialEmail,
      campusLabel: row.campusLabel ?? row.campusName,
      batchLabel: enrolled?.batchLabel ?? null,
      sectionCode: enrolled?.sectionCode ?? null,
    },
    phone: row.student.phone,
    profile: {
      bio: profileRow?.bio ?? null,
      skills: profileRow?.skills ?? [],
      interests: profileRow?.interests ?? [],
      otherLinks: profileRow?.otherLinks ?? [],
      track: profileRow?.track ?? null,
      resumeUrl: profileRow?.resumeUrl ?? null,
      portfolioUrl: profileRow?.portfolioUrl ?? null,
      shareResumeWithMembers: resumeAudience
        ? resumeAudience === "members"
        : (profileRow?.shareResumeWithMembers ?? false),
      profileSlug: profileRow?.profileSlug ?? null,
      profileSlugRegeneratedAt: profileRow?.profileSlugRegeneratedAt ?? null,
      profileCompletedAt: profileRow?.profileCompletedAt ?? null,
    },
    handles,
    trackOptions: readTracks(row.campusSettings),
    missingRequired,
    completionPercent: computeProfileCompletionPercent({
      fullName: row.student.fullName,
      officialEmail: row.student.officialEmail,
      campusId: row.student.campusId,
      rollNo: row.student.rollNo,
      batchId: enrolled?.batchId ?? null,
      githubUrl: profileRow?.githubUrl,
      linkedinUrl: profileRow?.linkedinUrl,
      resumeUrl: profileRow?.resumeUrl,
      leetcodeHandle: leetcode?.handle ?? null,
    }),
  };
}

export interface MemberPreview {
  readonly fullName: string | null;
  readonly campusLabel: string;
  readonly batchLabel: string | null;
  readonly track: string | null;
  readonly bio: string | null;
  readonly skills: readonly string[];
  readonly interests: readonly string[];
  readonly links: readonly { readonly label: string; readonly url: string }[];
}

/**
 * "How other students see you" (plan.md §6.3 step 3, §4.5): built only from fields the `members`
 * projector allows, with the student's own resume opt-in applied. Email, phone and roll number
 * can never appear (their maximum audience is campus admin).
 */
export async function getOwnMemberPreview(
  scope: Scope,
  db: Executor = getDb(),
  options: { readonly shareResumeWithMembers?: boolean } = {},
): Promise<MemberPreview> {
  const snapshot = await getOwnProfileSnapshot(scope, db);
  const [studentRow] = await db.select().from(student).where(eq(student.id, snapshot.studentId));
  const [profileRow] = await db
    .select()
    .from(studentProfile)
    .where(eq(studentProfile.studentId, snapshot.studentId));
  const share = options.shareResumeWithMembers ?? snapshot.profile.shareResumeWithMembers;

  const [hqAudiences, storedVisibility] = await Promise.all([
    getHqFieldAudiences(db),
    getOwnFieldVisibility(scope, db),
  ]);
  const visibility = {
    hqAudiences,
    studentAudiences: {
      ...storedVisibility.studentAudiences,
      ...(options.shareResumeWithMembers === undefined
        ? {}
        : {
            "student_profile.resumeUrl": share
              ? ("members" as const)
              : ("campus_admin_student" as const),
          }),
    },
    shareResumeWithMembers: share,
  };
  const s = project(
    studentRow as unknown as Record<string, unknown>,
    "student",
    "members",
    visibility,
  );
  const p = profileRow
    ? project(
        profileRow as unknown as Record<string, unknown>,
        "student_profile",
        "members",
        visibility,
      )
    : {};

  const links: { label: string; url: string }[] = [];
  for (const h of snapshot.handles) {
    if (h.platform === "linkedin") continue;
    if (h.platform === "github" && typeof p.githubUrl !== "string") continue;
    const projected = project(
      { platform: h.platform, profileUrl: h.url },
      "external_account",
      "members",
      visibility,
    );
    if (typeof projected.platform === "string" && typeof projected.profileUrl === "string")
      links.push({ label: PLATFORM_LABELS[h.platform], url: projected.profileUrl });
  }
  if (typeof p.linkedinUrl === "string")
    links.splice(1, 0, { label: "LinkedIn", url: p.linkedinUrl });
  if (typeof p.portfolioUrl === "string") links.push({ label: "Portfolio", url: p.portfolioUrl });
  if (typeof p.resumeUrl === "string") links.push({ label: "Resume", url: p.resumeUrl });

  if (Array.isArray(p.otherLinks))
    links.push(...(p.otherLinks as { label: string; url: string }[]));

  return {
    fullName: typeof s.fullName === "string" ? s.fullName : null,
    campusLabel: typeof s.campusId === "string" ? snapshot.roster.campusLabel : "",
    batchLabel: snapshot.roster.batchLabel,
    track: typeof p.track === "string" ? p.track : null,
    bio: typeof p.bio === "string" ? p.bio : null,
    skills: Array.isArray(p.skills) ? (p.skills as string[]) : [],
    interests: Array.isArray(p.interests) ? (p.interests as string[]) : [],
    links,
  };
}

// ── Writes ───────────────────────────────────────────────────────────────────────────────────

type FieldIssue = { path: string; message: string };

function normalizeHandleField(
  platform: ProfileHandlePlatform,
  raw: string | null | undefined,
  issues: FieldIssue[],
  required: boolean,
): NormalizedHandle | null {
  const value = raw?.trim() ?? "";
  if (value === "") {
    if (required) {
      issues.push({ path: platform, message: `${PLATFORM_LABELS[platform]} is required.` });
    }
    return null;
  }
  const result = normalizePlatformHandle(platform, value);
  if (!result.ok) {
    issues.push({ path: platform, message: result.error.message });
    return null;
  }
  return result.value;
}

function throwIfIssues(issues: readonly FieldIssue[]): void {
  if (issues.length > 0) throw new ValidationError("Check the highlighted fields.", [...issues]);
}

export type OnboardingSaveResult =
  | {
      readonly status: "saved";
      readonly studentId: string;
      readonly campusId: string;
      readonly changed: readonly string[];
      readonly resumeWarning: string | null;
    }
  | {
      readonly status: "conflict";
      readonly studentId: string;
      readonly campusId: string;
      readonly conflicts: readonly ProfileHandlePlatform[];
      readonly message: typeof HANDLE_CONFLICT_MESSAGE;
    };

export interface OnboardingRequiredInput {
  readonly github: string;
  readonly linkedin: string;
  readonly resumeUrl: string;
  readonly leetcode: string;
}

function normalizeRequiredProfile(input: OnboardingRequiredInput) {
  const issues: FieldIssue[] = [];
  const github = normalizeHandleField("github", input.github, issues, true);
  const linkedin = normalizeHandleField("linkedin", input.linkedin, issues, true);
  const leetcode = normalizeHandleField("leetcode", input.leetcode, issues, true);
  let resumeUrl: string | null = null;
  let resumeWarning: string | null = null;
  if (!input.resumeUrl?.trim()) {
    issues.push({ path: "resumeUrl", message: "Resume URL is required." });
  } else {
    const resume = normalizeResumeUrl(input.resumeUrl);
    if (resume.ok) {
      resumeUrl = resume.value.url;
      resumeWarning = resume.value.warning;
    } else {
      issues.push({ path: "resumeUrl", message: resume.error.message });
    }
  }
  throwIfIssues(issues);

  return { github, linkedin, leetcode, resumeUrl, resumeWarning };
}

/** Step 1: the four required links. All are validated before anything is written. */
export async function saveOnboardingRequired(
  scope: Scope,
  tx: Executor,
  input: OnboardingRequiredInput,
): Promise<OnboardingSaveResult> {
  const { github, linkedin, leetcode, resumeUrl, resumeWarning } = normalizeRequiredProfile(input);
  await consumeProfileSave(ownStudentId(scope), tx);

  const handles = await setOwnHandles(scope, tx, { github, linkedin, leetcode });
  if (handles.conflicts.length > 0) {
    return {
      status: "conflict",
      studentId: handles.studentId,
      campusId: handles.campusId,
      conflicts: handles.conflicts,
      message: HANDLE_CONFLICT_MESSAGE,
    };
  }
  await tx
    .insert(studentProfile)
    .values({ studentId: handles.studentId, resumeUrl })
    .onConflictDoUpdate({ target: studentProfile.studentId, set: { resumeUrl } });

  return {
    status: "saved",
    studentId: handles.studentId,
    campusId: handles.campusId,
    changed: [
      ...handles.changes.filter((c) => c.status !== "unchanged").map((c) => c.platform),
      "resumeUrl",
    ],
    resumeWarning,
  };
}

export interface OnboardingOptionalInput {
  readonly codeforces?: string | null;
  readonly codechef?: string | null;
  readonly gfg?: string | null;
  readonly hackerrank?: string | null;
  readonly portfolioUrl?: string | null;
  readonly bio?: string | null;
  /** Comma- or newline-separated, or an array. */
  readonly skills?: string | readonly string[] | null;
  readonly track?: string | null;
  readonly phone?: string | null;
}

function parseSkills(raw: OnboardingOptionalInput["skills"], issues: FieldIssue[]): string[] {
  const list: readonly string[] =
    typeof raw === "string"
      ? raw.split(/[,\n]/)
      : Array.isArray(raw)
        ? (raw as readonly string[])
        : [];
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const item of list) {
    const skill = item.trim();
    if (!skill || seen.has(skill.toLowerCase())) continue;
    seen.add(skill.toLowerCase());
    if (skill.length > PROFILE_TEXT_LIMITS.skillMaxChars) {
      issues.push({
        path: "skills",
        message: `Keep each skill under ${PROFILE_TEXT_LIMITS.skillMaxChars} characters ("${skill.slice(0, 20)}…").`,
      });
      continue;
    }
    skills.push(skill);
  }
  if (skills.length > PROFILE_TEXT_LIMITS.skillsMax) {
    issues.push({
      path: "skills",
      message: `List at most ${PROFILE_TEXT_LIMITS.skillsMax} skills (you entered ${skills.length}).`,
    });
  }
  return skills;
}

function normalizeOptionalProfile(
  input: OnboardingOptionalInput,
  settings: Record<string, unknown>,
) {
  const issues: FieldIssue[] = [];
  const handles = {
    codeforces: normalizeHandleField("codeforces", input.codeforces, issues, false),
    codechef: normalizeHandleField("codechef", input.codechef, issues, false),
    gfg: normalizeHandleField("gfg", input.gfg, issues, false),
    hackerrank: normalizeHandleField("hackerrank", input.hackerrank, issues, false),
  };

  let portfolioUrl: string | null = null;
  if (input.portfolioUrl?.trim()) {
    const link = normalizeProfileLink(input.portfolioUrl);
    if (link.ok) portfolioUrl = link.value.url;
    else issues.push({ path: "portfolioUrl", message: link.error.message });
  }

  const bio = input.bio?.trim() || null;
  if (bio && bio.length > PROFILE_TEXT_LIMITS.bioMaxChars) {
    issues.push({
      path: "bio",
      message: `Keep your bio under ${PROFILE_TEXT_LIMITS.bioMaxChars} characters (now ${bio.length}).`,
    });
  }
  const skills = parseSkills(input.skills, issues);

  let track = input.track?.trim() || null;
  const tracks = readTracks(settings);
  if (track && tracks) {
    const canonical = tracks.find((t) => t.toLowerCase() === track!.toLowerCase());
    if (!canonical) {
      issues.push({ path: "track", message: `Choose one of: ${tracks.join(", ")}.` });
    } else {
      track = canonical;
    }
  } else if (track && track.length > PROFILE_TEXT_LIMITS.trackMaxChars) {
    issues.push({
      path: "track",
      message: `Keep the track under ${PROFILE_TEXT_LIMITS.trackMaxChars} characters.`,
    });
  }

  let phone: string | null = null;
  if (input.phone?.trim()) {
    const parsed = normalizePhone(input.phone);
    if (parsed.ok) phone = parsed.value;
    else issues.push({ path: "phone", message: parsed.message });
  }
  throwIfIssues(issues);

  return { handles, portfolioUrl, bio, skills, track, phone };
}

/**
 * Step 2 (optional, skippable): optional platforms (empty = not linked), portfolio, bio, skills,
 * track and phone. Each submitted field replaces the stored value; nothing here is required.
 */
export async function saveOnboardingOptional(
  scope: Scope,
  tx: Executor,
  input: OnboardingOptionalInput,
): Promise<OnboardingSaveResult> {
  const studentId = ownStudentId(scope);
  const [campusRow] = await tx
    .select({ settings: campus.settings })
    .from(student)
    .innerJoin(campus, eq(campus.id, student.campusId))
    .where(eq(student.id, studentId))
    .limit(1);
  if (!campusRow) throw new NotFoundError("Student not found.");
  const { handles, portfolioUrl, bio, skills, track, phone } = normalizeOptionalProfile(
    input,
    campusRow.settings,
  );
  await consumeProfileSave(studentId, tx);

  const handleResult = await setOwnHandles(scope, tx, handles);
  if (handleResult.conflicts.length > 0) {
    return {
      status: "conflict",
      studentId: handleResult.studentId,
      campusId: handleResult.campusId,
      conflicts: handleResult.conflicts,
      message: HANDLE_CONFLICT_MESSAGE,
    };
  }

  await tx
    .insert(studentProfile)
    .values({ studentId, portfolioUrl, bio, skills, track })
    .onConflictDoUpdate({
      target: studentProfile.studentId,
      set: { portfolioUrl, bio, skills, track },
    });
  await tx.update(student).set({ phone }).where(eq(student.id, studentId));

  return {
    status: "saved",
    studentId,
    campusId: handleResult.campusId,
    changed: [
      ...handleResult.changes.filter((c) => c.status !== "unchanged").map((c) => c.platform),
      "portfolioUrl",
      "bio",
      "skills",
      "track",
      "phone",
    ],
    resumeWarning: null,
  };
}

/**
 * Called once when a student first completes their profile. Phase 11 passes a hook that enqueues
 * the first platform sync (plan.md §6.3 step 5); until then no hook is passed and nothing happens.
 */
export interface ProfileCompletionHooks {
  readonly enqueueFirstSync?: (event: {
    readonly studentId: string;
    readonly platforms: readonly ProfileHandlePlatform[];
  }) => Promise<void>;
}

export interface FinishOnboardingResult {
  readonly studentId: string;
  readonly campusId: string;
  readonly completedAt: Date;
  /** `true` when this call completed the profile for the first time. */
  readonly firstCompletion: boolean;
  readonly shareResumeWithMembers: boolean;
}

/**
 * Step 3: save the sharing opt-in and mark the profile complete (`profile_completed_at`). Refused
 * while a required item (PROF-01) is missing.
 */
export async function finishOnboarding(
  scope: Scope,
  tx: Executor,
  input: { readonly shareResumeWithMembers: boolean; readonly now?: Date },
  hooks: ProfileCompletionHooks = {},
): Promise<FinishOnboardingResult> {
  const studentId = ownStudentId(scope);
  await tx.select({ id: student.id }).from(student).where(eq(student.id, studentId)).for("update");
  const snapshot = await getOwnProfileSnapshot(scope, tx);
  if (snapshot.missingRequired.length > 0) {
    throw new RuleViolationError(
      `Add ${snapshot.missingRequired.join(", ")} first (step 1).`,
      undefined,
      "profile_required_missing",
    );
  }
  if (snapshot.completionPercent !== 100) {
    throw new RuleViolationError(
      `Your profile is ${snapshot.completionPercent}% complete (${PROF01_FIELD_COUNT} required items). Contact your campus admin.`,
      undefined,
      "profile_required_missing",
    );
  }
  const [campusRow] = await tx
    .select({ campusId: student.campusId })
    .from(student)
    .where(eq(student.id, snapshot.studentId));

  await consumeProfileSave(studentId, tx, input.now);
  await setOwnFieldVisibility(scope, tx, [
    {
      fieldKey: "student_profile.resumeUrl",
      audience: input.shareResumeWithMembers ? "members" : "campus_admin",
    },
  ]);
  const completedAt = snapshot.profile.profileCompletedAt ?? input.now ?? new Date();
  const firstCompletion = snapshot.profile.profileCompletedAt === null;
  await tx
    .update(studentProfile)
    .set({ shareResumeWithMembers: input.shareResumeWithMembers, profileCompletedAt: completedAt })
    .where(eq(studentProfile.studentId, snapshot.studentId));

  if (firstCompletion && hooks.enqueueFirstSync) {
    await hooks.enqueueFirstSync({
      studentId: snapshot.studentId,
      platforms: snapshot.handles.map((h) => h.platform),
    });
  }
  return {
    studentId: snapshot.studentId,
    campusId: campusRow!.campusId,
    completedAt,
    firstCompletion,
    shareResumeWithMembers: input.shareResumeWithMembers,
  };
}

/** Edit Profile: validate everything before a single atomic batch of handle/profile changes. */
export async function saveOwnProfile(
  scope: Scope,
  tx: Executor,
  raw: EditProfileInput,
): Promise<OnboardingSaveResult> {
  const parsed = editProfileSchema.safeParse(raw);
  if (!parsed.success)
    throw new ValidationError(
      "Check the highlighted fields.",
      parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    );
  const input = parsed.data;
  const studentId = ownStudentId(scope);
  const required = normalizeRequiredProfile(input);
  const [campusRow] = await tx
    .select({ settings: campus.settings })
    .from(student)
    .innerJoin(campus, eq(campus.id, student.campusId))
    .where(eq(student.id, studentId))
    .limit(1);
  if (!campusRow) throw new NotFoundError("Student not found.");
  const optional = normalizeOptionalProfile(input, campusRow.settings);
  const choices = input.fieldVisibility.some(
    (choice) => choice.fieldKey === "student_profile.resumeUrl",
  )
    ? input.fieldVisibility
    : [
        ...input.fieldVisibility,
        {
          fieldKey: "student_profile.resumeUrl",
          audience: input.shareResumeWithMembers ? ("members" as const) : ("campus_admin" as const),
        },
      ];
  validateProfileVisibility(choices);
  await consumeProfileSave(studentId, tx);
  const handles = await setOwnHandles(scope, tx, {
    github: required.github,
    linkedin: required.linkedin,
    leetcode: required.leetcode,
    ...optional.handles,
  });
  if (handles.conflicts.length > 0)
    return {
      status: "conflict",
      studentId,
      campusId: handles.campusId,
      conflicts: handles.conflicts,
      message: HANDLE_CONFLICT_MESSAGE,
    };
  const values = {
    bio: optional.bio,
    skills: optional.skills,
    interests: input.interests,
    track: optional.track,
    resumeUrl: required.resumeUrl,
    portfolioUrl: optional.portfolioUrl,
    otherLinks: input.otherLinks,
    shareResumeWithMembers: choices.some(
      (choice) => choice.fieldKey === "student_profile.resumeUrl" && choice.audience === "members",
    ),
  };
  await tx
    .insert(studentProfile)
    .values({ studentId, ...values })
    .onConflictDoUpdate({ target: studentProfile.studentId, set: values });
  await tx.update(student).set({ phone: optional.phone }).where(eq(student.id, studentId));
  await setOwnFieldVisibility(scope, tx, choices);
  return {
    status: "saved",
    studentId,
    campusId: handles.campusId,
    changed: [...Object.keys(values), "handles", "phone", "fieldVisibility"],
    resumeWarning: required.resumeWarning,
  };
}

export interface SlugRegenerateResult {
  readonly studentId: string;
  readonly campusId: string;
  readonly beforeSlug: string;
  readonly afterSlug: string;
  readonly regeneratedAt: Date;
}

/**
 * Regenerate the student's unique profile slug once (`student_profile.profile_slug`).
 * Never derives the slug from roll number or email; locks the profile row to prevent races.
 */
export async function regenerateOwnProfileSlug(
  scope: Scope,
  tx: Executor,
): Promise<SlugRegenerateResult> {
  const studentId = ownStudentId(scope);
  const [stu] = await tx
    .select({ id: student.id, campusId: student.campusId, fullName: student.fullName })
    .from(student)
    .where(eq(student.id, studentId))
    .limit(1);
  if (!stu) throw new NotFoundError("Student not found.");

  const [profile] = await tx
    .select({
      studentId: studentProfile.studentId,
      profileSlug: studentProfile.profileSlug,
      profileSlugRegeneratedAt: studentProfile.profileSlugRegeneratedAt,
    })
    .from(studentProfile)
    .where(eq(studentProfile.studentId, studentId))
    .for("update")
    .limit(1);

  if (!profile) {
    throw new NotFoundError("Complete your profile first before regenerating your profile link.");
  }
  if (profile.profileSlugRegeneratedAt !== null) {
    throw new RuleViolationError(
      "You have already regenerated your profile link once.",
      "profileSlug",
      "slug_already_regenerated",
    );
  }

  let candidate = "";
  for (let attempt = 0; attempt < 16; attempt++) {
    const next = generateProfileSlug(stu.fullName);
    if (next === profile.profileSlug) continue;
    const [existing] = await tx
      .select({ studentId: studentProfile.studentId })
      .from(studentProfile)
      .where(eq(studentProfile.profileSlug, next))
      .limit(1);
    if (!existing) {
      candidate = next;
      break;
    }
  }
  if (!candidate) {
    throw new Error("Could not allocate a unique profile slug.");
  }

  const regeneratedAt = new Date();
  await tx
    .update(studentProfile)
    .set({ profileSlug: candidate, profileSlugRegeneratedAt: regeneratedAt })
    .where(eq(studentProfile.studentId, studentId));

  return {
    studentId,
    campusId: stu.campusId,
    beforeSlug: profile.profileSlug,
    afterSlug: candidate,
    regeneratedAt,
  };
}
