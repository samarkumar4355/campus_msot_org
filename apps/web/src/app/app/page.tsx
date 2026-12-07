import Link from "next/link";

import { scoresUpdating } from "@campus-msot/core/scoring";

import { StudentDashboard } from "@/components/readiness/student-dashboard";
import { StatusChip } from "@/components/ui/status-chip";
import { loadStudentDashboard } from "@/lib/student-readiness";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Member Portal", robots: { index: false, follow: false } };

export default async function MemberHomePage() {
  const access = await checkMemberZoneAccess("/app");
  if (!access.allowed) return null;
  const { viewer } = access.data;
  const [dashboard, updating] = await Promise.all([loadStudentDashboard(viewer), scoresUpdating()]);
  const counts = {
    verified: dashboard.work.filter((item) => item.status === "verified").length,
    review: dashboard.work.filter((item) => item.status === "pending").length,
    fixing: dashboard.work.filter(
      (item) => item.status === "rejected" || item.status === "correction_pending",
    ).length,
  };
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <header>
        <p className="text-sm text-text-muted">Member Portal</p>
        <h1 className="text-2xl font-semibold">Welcome, {viewer.name}</h1>
        <p className="text-sm text-text-muted" data-testid="member-context">
          {dashboard.context.campusLabel} · {dashboard.context.batchLabel ?? "No active batch"}
        </p>
        <StatusChip tone="success">Profile complete</StatusChip>
        <p className="mt-2">
          <Link href="/app/me/profile" className="text-accent-text underline">
            Edit Profile
          </Link>
        </p>
      </header>
      {updating ? (
        <p role="status" className="rounded border border-border-strong p-3">
          Scores updating…
        </p>
      ) : null}
      <StudentDashboard readiness={dashboard.readiness} snapshots={dashboard.snapshots} />
      <section aria-labelledby="work-heading" className="space-y-3">
        <h2 id="work-heading" className="text-xl font-semibold">
          My work
        </h2>
        <p>
          {counts.verified} verified · {counts.review} in review · {counts.fixing} needs fixing
        </p>
        {dashboard.work.length === 0 ? (
          <p className="text-sm text-text-muted">No work submitted yet.</p>
        ) : null}
        <Link href="/app/me/work" className="text-accent-text underline">
          View your work
        </Link>
      </section>
      <section aria-labelledby="activity-heading" className="space-y-3">
        <h2 id="activity-heading" className="text-xl font-semibold">
          Recent activity
        </h2>
        {dashboard.notifications.length ? (
          <ul className="space-y-2">
            {dashboard.notifications.map((item) => (
              <li key={item.id} className="rounded-card border border-border-subtle bg-card-bg p-3">
                <Link href={item.payload.href} className="text-accent-text underline">
                  {item.payload.title}
                </Link>
                <p className="text-sm text-text-muted">{item.payload.message}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">No recent decisions or notifications.</p>
        )}
        <Link href="/app/notifications" className="text-accent-text underline">
          All notifications
        </Link>
      </section>
      <section aria-labelledby="events-heading" className="space-y-2">
        <h2 id="events-heading" className="text-xl font-semibold">
          Events &amp; Clubs
        </h2>
        <p className="text-sm text-text-muted">
          Browse upcoming campus events, global Mirai programmes, and student clubs.
        </p>
        <div className="flex flex-wrap gap-4">
          <Link href="/app/students" className="text-accent-text underline">
            Browse student directory
          </Link>
          <Link href="/app/events" className="text-accent-text underline">
            View campus &amp; global events
          </Link>
          <Link href="/app/clubs" className="text-accent-text underline">
            Explore campus clubs
          </Link>
        </div>
      </section>
      <section aria-labelledby="products-heading" className="space-y-2">
        <h2 id="products-heading" className="text-xl font-semibold">
          Products
        </h2>
        <p className="text-sm text-text-muted">
          See what students across every campus are building, and share your own.
        </p>
        <div className="flex flex-wrap gap-4">
          <Link href="/app/products" className="text-accent-text underline">
            Browse products
          </Link>
          <Link href="/app/products/new" className="text-accent-text underline">
            Add your product
          </Link>
        </div>
      </section>
    </div>
  );
}
