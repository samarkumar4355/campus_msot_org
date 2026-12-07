import Link from "next/link";

import { ActivityHeatmap } from "./activity-heatmap";
import { CodingHistoryChart } from "./coding-history-chart";

import type { MemberCodingCard, StudentMemberProfile } from "@campus-msot/core/dal";

import { DataStateBadge } from "@/components/ui/data-state-badge";
import { Notice } from "@/components/ui/notice";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAbsolute } from "@/lib/format-time";

const PLATFORM_ORDER: Readonly<Record<MemberCodingCard["platform"], number>> = {
  codeforces: 0,
  leetcode: 1,
  codechef: 2,
  gfg: 3,
  hackerrank: 4,
};

const PLATFORM_LABELS: Readonly<Record<MemberCodingCard["platform"], string>> = {
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
  gfg: "GeeksforGeeks",
  hackerrank: "HackerRank",
};

const OSS_LIMITATIONS =
  "Counts include public repositories only. Private contributions are not visible to us.";

const cardClass = "min-w-0 rounded-2xl border border-border-subtle bg-card-bg p-5 sm:p-6";
const statBoxClass = "rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5";
const capsuleClass =
  "rounded-full border border-border-subtle bg-surface px-3 py-1 text-xs font-medium";

function metricText(value: number | string | null): string {
  return value === null ? "Not available" : String(value);
}

function formatTeamNote(team: readonly { readonly name: string; readonly role: string }[]): string {
  if (team.length === 0) return "Solo project";
  return team
    .map((member) => (member.role ? `${member.name} (${member.role})` : member.name))
    .join(", ");
}

function codingFields(card: MemberCodingCard): readonly (readonly [string, string])[] {
  if (card.platform === "leetcode") {
    return [
      ["Solved", metricText(card.solvedTotal)],
      [
        "Easy / Medium / Hard",
        [card.solvedEasy, card.solvedMedium, card.solvedHard].map(metricText).join(" / "),
      ],
      ["Problem points", metricText(card.problemPoints)],
      ["Contest rating", metricText(card.rating)],
      ["Contests", metricText(card.contestsCount)],
      ["Badge", metricText(card.rankTitle)],
      ["Streak", metricText(card.streakCurrent)],
      ["Max streak", metricText(card.streakMax)],
      ["Global rank", metricText(card.globalRank)],
      ["Active days", "Not available"],
      ["Topic coverage", "Not available"],
      ["Recent solved", "Not available"],
    ];
  }
  if (card.platform === "codeforces") {
    return [
      ["Rating", metricText(card.rating)],
      ["Max rating", metricText(card.maxRating)],
      ["Rank title", metricText(card.rankTitle)],
      ["Global rank", metricText(card.globalRank)],
      ["Solved", metricText(card.solvedTotal)],
      ["Contests", metricText(card.contestsCount)],
      ["Latest rating change", metricText(card.lastContestDelta)],
      ["Current streak", metricText(card.streakCurrent)],
      ["Max streak", metricText(card.streakMax)],
      ["Active days", "Not available"],
      ["Topic coverage", "Not available"],
      ["Recent solved", "Not available"],
    ];
  }
  if (card.platform === "codechef") {
    return [
      ["Rating", metricText(card.rating)],
      ["Highest rating", metricText(card.maxRating)],
      ["Stars", card.stars === null ? "Not available" : `${card.stars} ★`],
      ["Global rank", metricText(card.globalRank)],
      ["Solved", metricText(card.solvedTotal)],
      ["Contests", metricText(card.contestsCount)],
      ["Current streak", metricText(card.streakCurrent)],
      ["Max streak", metricText(card.streakMax)],
      ["Active days", "Not available"],
      ["Topic coverage", "Not available"],
      ["Recent solved", "Not available"],
    ];
  }
  return [["Solved", metricText(card.solvedTotal)]];
}

export function buildMemberProfileSubtitle(profile: StudentMemberProfile): string {
  const yearOrBatch = [
    profile.yearOfStudy !== null ? `Year ${profile.yearOfStudy}` : null,
    profile.batchLabel,
  ]
    .filter(Boolean)
    .join(" · ");
  return [profile.campusLabel, yearOrBatch || null, profile.track].filter(Boolean).join(" · ");
}

interface StudentProfileViewProps {
  readonly profile: StudentMemberProfile;
  readonly asModal?: boolean;
}

export function StudentProfileView({ profile, asModal = false }: StudentProfileViewProps) {
  const subtitle = buildMemberProfileSubtitle(profile);
  const { about, openSource } = profile;
  const ossMetrics = openSource.metrics;

  return (
    <div
      className="flex min-w-0 flex-col gap-6 [overflow-wrap:anywhere]"
      data-testid="student-member-profile"
    >
      {!asModal ? (
        <div className="flex flex-col gap-3">
          <Link href="/app/students" className="text-sm text-accent-text underline">
            Back to student directory
          </Link>
          <header className="space-y-1">
            <p className="text-sm text-text-muted">Member Profile</p>
            <h1 className="text-2xl font-semibold">{profile.fullName ?? "Student profile"}</h1>
            {subtitle ? <p className="text-sm text-text-muted">{subtitle}</p> : null}
          </header>
        </div>
      ) : null}

      {profile.isOwn ? (
        <div data-testid="own-profile-members-hint">
          <Notice tone="info">
            <span>
              You are viewing the members view of your profile. Update details or manage resume
              sharing in{" "}
              <Link href="/app/me/profile" className="font-medium underline">
                Edit Profile
              </Link>
              .
            </span>
          </Notice>
        </div>
      ) : null}

      {profile.links.length > 0 ? (
        <section aria-label="External profiles and links">
          <ul className="flex flex-wrap gap-2 text-sm">
            {profile.links.map((link, index) => (
              <li
                key={`${index}:${link.platform}:${link.url}`}
                className="inline-flex max-w-full items-center rounded-full border border-border-subtle bg-surface-raised px-3.5 py-1.5 font-medium transition-colors hover:border-accent-text"
              >
                <SafeExternalLink href={link.url}>{link.label}</SafeExternalLink>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={cardClass} aria-labelledby="profile-about-heading">
        <h2 id="profile-about-heading" className="text-lg font-semibold">
          About
        </h2>
        <p className="mt-2 whitespace-pre-wrap text-sm">
          {about.bio ?? <span className="text-text-muted">No bio added yet.</span>}
        </p>
        {about.skills.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-xs font-medium tracking-wide text-text-muted uppercase">Skills</h3>
            <ul className="mt-2 flex flex-wrap gap-2" aria-label="Skills">
              {about.skills.map((skill) => (
                <li key={skill} className={capsuleClass}>
                  {skill}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {about.interests.length > 0 ? (
          <p className="mt-3 text-sm text-text-muted">Interests: {about.interests.join(", ")}</p>
        ) : null}
      </section>

      <section aria-labelledby="profile-cp-heading" className="space-y-4">
        <h2 id="profile-cp-heading" className="text-lg font-semibold">
          Competitive programming
        </h2>
        <div className="flex flex-col gap-6">
          {[...profile.coding]
            .sort((a, b) => (PLATFORM_ORDER[a.platform] ?? 99) - (PLATFORM_ORDER[b.platform] ?? 99))
            .map((card) => (
              <article key={card.platform} className={cardClass}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold">{PLATFORM_LABELS[card.platform]}</h3>
                    <p className="text-sm text-text-muted">{card.handle ?? "Not linked"}</p>
                  </div>
                  <DataStateBadge
                    state={card.state}
                    at={card.lastSuccessAt ?? card.asOf}
                    size="sm"
                  />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
                  {codingFields(card).map(([label, val]) => (
                    <div key={label} className={statBoxClass}>
                      <dt className="text-xs text-text-muted">{label}</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{val}</dd>
                    </div>
                  ))}
                  <div className={statBoxClass}>
                    <dt className="text-xs text-text-muted">Updated</dt>
                    <dd className="mt-0.5 font-semibold">
                      {card.asOf ? formatAbsolute(card.asOf) : "Not available"}
                    </dd>
                  </div>
                </dl>
                {card.platform === "leetcode" ||
                card.platform === "codeforces" ||
                card.platform === "codechef" ? (
                  <>
                    <CodingHistoryChart platform={card.platform} history={card.history} />
                    <ActivityHeatmap
                      title={`${PLATFORM_LABELS[card.platform]} activity heatmap`}
                      unitLabel="submissions"
                      days={card.activityHeatmap}
                      emptyMessage={`Daily ${PLATFORM_LABELS[card.platform]} activity heatmap is not available yet (only weekly snapshots are stored).`}
                    />
                  </>
                ) : null}
                {card.profileUrl ? (
                  <p className="mt-4 text-sm">
                    <SafeExternalLink href={card.profileUrl}>Open public profile</SafeExternalLink>
                  </p>
                ) : null}
              </article>
            ))}
        </div>
      </section>

      <section className={cardClass} aria-labelledby="profile-oss-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="profile-oss-heading" className="text-lg font-semibold">
              Open Source
            </h2>
            <p className="text-sm text-text-muted">
              {openSource.handle ?? "GitHub not linked"}
              {openSource.handle
                ? ` · ${openSource.ownershipVerified ? "Ownership verified" : "Ownership unverified"}`
                : ""}
            </p>
          </div>
          <DataStateBadge state={openSource.state} at={openSource.lastSuccessAt} size="sm" />
        </div>

        <dl className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {(
            [
              ["Total PRs", ossMetrics?.totalQualifying],
              ["Opened PRs", ossMetrics?.open],
              ["Merged PRs", ossMetrics?.merged],
              ["Closed", ossMetrics?.closedUnmerged],
              ["PR Repositories", ossMetrics?.reposCount],
              ["Organisations", ossMetrics?.orgsCount],
            ] as const
          ).map(([label, val]) => (
            <div key={label} className={statBoxClass}>
              <dt className="text-xs text-text-muted">{label}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {val === undefined || val === null ? "Not available" : val}
              </dd>
            </div>
          ))}
        </dl>

        {openSource.publicProfile ? (
          <div className="mb-4 rounded-control border border-border-subtle bg-surface p-4">
            {openSource.publicProfile.status === "ok" ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    {openSource.publicProfile.avatarUrl ? (
                      <img
                        src={openSource.publicProfile.avatarUrl}
                        alt={`${openSource.handle ?? "GitHub"} avatar`}
                        className="h-12 w-12 rounded-full border border-border-subtle object-cover"
                      />
                    ) : null}
                    <div>
                      <h3 className="text-sm font-semibold">Public GitHub Profile</h3>
                      {openSource.publicProfile.bio ? (
                        <p className="mt-1 text-sm text-text-muted">
                          {openSource.publicProfile.bio}
                        </p>
                      ) : (
                        <p className="mt-1 text-sm text-text-muted">No public bio.</p>
                      )}
                    </div>
                  </div>
                  <dl className="flex flex-wrap gap-2.5 text-sm">
                    <div className={statBoxClass}>
                      <dt className="text-xs text-text-muted">Public repos</dt>
                      <dd className="font-semibold tabular-nums">
                        {metricText(openSource.publicProfile.publicReposCount)}
                      </dd>
                    </div>
                    <div className={statBoxClass}>
                      <dt className="text-xs text-text-muted">Followers</dt>
                      <dd className="font-semibold tabular-nums">
                        {metricText(openSource.publicProfile.followers)}
                      </dd>
                    </div>
                    <div className={statBoxClass}>
                      <dt className="text-xs text-text-muted">Following</dt>
                      <dd className="font-semibold tabular-nums">
                        {metricText(openSource.publicProfile.following)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <h4 className="text-sm font-semibold">Public repositories</h4>
                  {openSource.publicProfile.repos.length > 0 ? (
                    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                      {openSource.publicProfile.repos.map((repo) => (
                        <li
                          key={repo.id}
                          className="rounded-control border border-border-subtle bg-card-bg p-3 text-sm"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <SafeExternalLink href={repo.htmlUrl}>{repo.name}</SafeExternalLink>
                            <span className="text-xs text-text-muted tabular-nums">
                              ★ {repo.stars} · Forks {repo.forks}
                            </span>
                          </div>
                          {repo.description ? (
                            <p className="mt-1 line-clamp-2 text-xs text-text-muted">
                              {repo.description}
                            </p>
                          ) : null}
                          {repo.language ? (
                            <p className="mt-1 text-xs text-text-muted">{repo.language}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-sm text-text-muted">No public repositories found.</p>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-text-muted">
                Public GitHub profile data is currently{" "}
                {openSource.publicProfile.status === "rate_limited"
                  ? "rate-limited by GitHub"
                  : openSource.publicProfile.status === "not_found"
                    ? "not found on GitHub"
                    : "unavailable"}
                .
              </p>
            )}
          </div>
        ) : null}

        <ActivityHeatmap
          title="GitHub contribution heatmap"
          unitLabel="contributions"
          days={openSource.activityHeatmap}
          emptyMessage={
            openSource.activity
              ? `${openSource.activity.contributions365d} contributions in the last 365 days. Daily heatmap cells require synced GitHub GraphQL activity (unavailable via unauthenticated REST API).`
              : "Contribution heatmap is unavailable without synced GitHub activity data."
          }
        />

        {(openSource.topOrganisations.length > 0 || openSource.topRepositories.length > 0) && (
          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Top organisations</h3>
              {openSource.topOrganisations.length > 0 ? (
                <ul className="mt-2 space-y-1 text-sm">
                  {openSource.topOrganisations.map((org) => (
                    <li key={org.login} className="flex items-center justify-between gap-2">
                      <SafeExternalLink href={org.htmlUrl}>{org.login}</SafeExternalLink>
                      <span className="text-text-muted tabular-nums">{org.count} PRs</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-text-muted">No organisation PRs yet.</p>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold">Top repositories</h3>
              {openSource.topRepositories.length > 0 ? (
                <ul className="mt-2 space-y-1 text-sm">
                  {openSource.topRepositories.map((repo) => (
                    <li key={repo.fullName} className="flex items-center justify-between gap-2">
                      <SafeExternalLink href={repo.htmlUrl}>{repo.fullName}</SafeExternalLink>
                      <span className="text-text-muted tabular-nums">{repo.count} PRs</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-text-muted">No qualifying repositories yet.</p>
              )}
            </div>
          </div>
        )}

        <p className="text-sm text-text-muted">{OSS_LIMITATIONS}</p>

        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          {profile.isOwn && openSource.handle ? (
            <Link
              href={`/app/open-source/${encodeURIComponent(openSource.handle)}`}
              className="text-accent-text underline"
            >
              View Open Source details
            </Link>
          ) : (
            <Link href="/app/open-source" className="text-accent-text underline">
              Open Source Tracker
            </Link>
          )}
          {openSource.profileUrl ? (
            <SafeExternalLink href={openSource.profileUrl}>GitHub profile</SafeExternalLink>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="profile-certificates-heading" className="space-y-3">
        <h2 id="profile-certificates-heading" className="text-lg font-semibold">
          Certificates
        </h2>
        {profile.certificates.length === 0 ? (
          <p className={cardClass + " text-sm text-text-muted"}>No verified certificates yet.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {profile.certificates.map((item) => (
              <li key={item.id} className={cardClass}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{item.title}</p>
                  <StatusChip tone="success" size="sm">
                    Verified
                  </StatusChip>
                </div>
                <p className="mt-1 text-xs text-text-muted">
                  {[
                    item.issuer,
                    item.area,
                    item.grade,
                    item.issuedOn,
                    item.credentialId ? `ID ${item.credentialId}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {item.verificationUrl ? (
                  <p className="mt-3 text-sm">
                    <SafeExternalLink href={item.verificationUrl}>
                      Verification link
                    </SafeExternalLink>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="profile-extra-achievements-heading" className="space-y-5">
        <h2 id="profile-extra-achievements-heading" className="text-lg font-semibold">
          Extra achievements &amp; work
        </h2>

        {profile.achievements.length === 0 &&
        profile.hackathons.length === 0 &&
        profile.projects.length === 0 ? (
          <p className={cardClass + " text-sm text-text-muted"}>
            No verified extra achievements, hackathons or projects yet.
          </p>
        ) : (
          <div className="space-y-5">
            {profile.achievements.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-text-muted">Verified achievements</h3>
                <ul className="grid gap-3 md:grid-cols-2">
                  {profile.achievements.map((item) => (
                    <li key={item.id} className={cardClass}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold">{item.title}</p>
                        <StatusChip tone="success" size="sm">
                          Verified
                        </StatusChip>
                      </div>
                      <p className="mt-1 text-xs text-text-muted">
                        {[item.resultRank, item.issuer, item.eventName, item.achievedOn]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {item.description ? <p className="mt-2 text-sm">{item.description}</p> : null}
                      <div className="mt-3 flex flex-wrap gap-4 text-sm">
                        {item.proofUrl ? (
                          <SafeExternalLink href={item.proofUrl}>Proof link</SafeExternalLink>
                        ) : null}
                        {item.relatedUrl ? (
                          <SafeExternalLink href={item.relatedUrl}>Related link</SafeExternalLink>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {profile.hackathons.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-text-muted">Verified hackathons</h3>
                <ul className="grid gap-3 md:grid-cols-2">
                  {profile.hackathons.map((item) => (
                    <li key={item.id} className={cardClass}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold">{item.title}</p>
                        <StatusChip tone="success" size="sm">
                          Verified
                        </StatusChip>
                      </div>
                      <p className="mt-1 text-xs text-text-muted">
                        {[item.eventName, item.organiser, item.level, item.result, item.eventDate]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {item.proofUrl ? (
                        <p className="mt-3 text-sm">
                          <SafeExternalLink href={item.proofUrl}>Proof link</SafeExternalLink>
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {profile.projects.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-text-muted">Verified projects</h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {profile.projects.map((proj) => (
                    <article key={proj.id} className={cardClass}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="font-semibold">{proj.title}</h4>
                          <p className="text-xs text-text-muted">
                            {[proj.category, proj.role].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <StatusChip tone="success" size="sm">
                          Verified
                        </StatusChip>
                      </div>
                      {proj.shortDesc ? <p className="mt-2 text-sm">{proj.shortDesc}</p> : null}
                      {proj.longDesc ? (
                        <p className="mt-2 whitespace-pre-wrap text-sm text-text-muted">
                          {proj.longDesc}
                        </p>
                      ) : null}
                      {proj.techTags.length > 0 ? (
                        <ul className="mt-3 flex flex-wrap gap-1.5 text-xs" aria-label="Tech tags">
                          {proj.techTags.map((tag) => (
                            <li
                              key={tag}
                              className="rounded-control border border-border-subtle bg-surface px-2 py-0.5"
                            >
                              {tag}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <p className="mt-3 text-xs text-text-muted">
                        Team: {formatTeamNote(proj.team)}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-4 text-sm">
                        {proj.liveUrl ? (
                          <SafeExternalLink href={proj.liveUrl}>Live site</SafeExternalLink>
                        ) : null}
                        {proj.repoUrl ? (
                          <SafeExternalLink href={proj.repoUrl}>Repository</SafeExternalLink>
                        ) : null}
                        {proj.demoVideoUrl ? (
                          <SafeExternalLink href={proj.demoVideoUrl}>Demo video</SafeExternalLink>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
