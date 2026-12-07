import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";
import { getOwnNotifications } from "@campus-msot/core/notifications";

import { EmptyState, PermissionDenied } from "@/components/ui/feedback";
import { NotificationRead } from "@/components/work/notification-read";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Notifications", robots: { index: false, follow: false } };
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const access = await checkMemberZoneAccess("/app/notifications");
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const page = Number((await searchParams).page ?? 1);
  const result = await getOwnNotifications(
    await scopeFor(access.data.viewer, "profile", "read"),
    Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1,
  );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <h1 className="text-2xl font-semibold">Notifications</h1>
      <p>{result.unread} unread</p>
      {result.items.length === 0 ? (
        <EmptyState
          title="No notifications here yet"
          description="Review decisions and correction outcomes will appear here."
          action={
            <Link href="/app/me/work" className="text-accent-text underline">
              Go to My Work
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {result.items.map((item) => (
            <li
              key={item.id}
              className="flex min-w-0 flex-col gap-3 rounded-card border border-border-subtle bg-card-bg p-4"
            >
              <h2 className="font-semibold [overflow-wrap:anywhere]">{item.payload.title}</h2>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{item.payload.message}</p>
              <p className="text-sm text-text-muted">
                {item.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} ·{" "}
                {item.readAt ? "Read" : "Unread"}
              </p>
              <Link className="text-accent-text underline" href={item.payload.href}>
                View submission
              </Link>
              {!item.readAt ? <NotificationRead id={item.id} /> : null}
            </li>
          ))}
        </ul>
      )}
      <nav aria-label="Notification pages" className="flex gap-4">
        {result.page > 1 ? (
          <Link href={`/app/notifications?page=${result.page - 1}`}>Previous</Link>
        ) : null}
        {result.page * 25 < result.total ? (
          <Link href={`/app/notifications?page=${result.page + 1}`}>Next</Link>
        ) : null}
      </nav>
    </div>
  );
}
