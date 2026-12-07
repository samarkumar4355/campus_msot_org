import Link from "next/link";

import { StudentDashboard } from "@/components/readiness/student-dashboard";
import { loadStudentDashboard } from "@/lib/student-readiness";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "My Readiness", robots: { index: false, follow: false } };

export default async function ReadinessDetailPage() {
  const access = await checkMemberZoneAccess("/app/me/readiness");
  if (!access.allowed) return null;
  const { readiness, snapshots } = await loadStudentDashboard(access.data.viewer);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header>
        <p className="text-sm text-text-muted">Member Portal</p>
        <h1 className="text-2xl font-semibold">My Readiness</h1>
        <Link href="/app" className="text-accent-text underline">
          Back to overview
        </Link>
      </header>
      <StudentDashboard readiness={readiness} snapshots={snapshots} detail />
    </div>
  );
}
