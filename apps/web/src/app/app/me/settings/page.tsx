import { listOwnSessions, summarizeUserAgent } from "@campus-msot/core/auth";

import { ChangePasswordForm, RevokeSessionForm } from "./settings-forms";

import type { Metadata } from "next";

import { OwnDataDownload } from "@/components/exports/own-data-export";
import { SubmitButton } from "@/components/ui/form";
import { CheckCircleIcon } from "@/components/ui/icons";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAbsolute, formatRelative } from "@/lib/format-time";
import { signOutEverywhereFormAction } from "@/lib/settings-actions";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
};

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-control border border-success-border bg-success-bg p-3 text-sm text-success-fg"
    >
      <CheckCircleIcon className="mt-0.5" />
      <p>{children}</p>
    </div>
  );
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ revoked?: string; passwordChanged?: string }>;
}) {
  const access = await checkMemberZoneAccess("/app/me/settings");
  if (!access.allowed) return null;
  const { viewer } = access.data;
  const params = await searchParams;
  const now = new Date();
  const sessions = await listOwnSessions(undefined, viewer.userId, now);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-sm text-text-muted">Account</p>
        <h1 className="text-2xl font-semibold">Settings</h1>
      </div>

      {params.revoked === "1" ? <Notice>That session has been signed out.</Notice> : null}
      {params.passwordChanged === "1" ? (
        <Notice>Your password was changed and your other sessions were signed out.</Notice>
      ) : null}

      <OwnDataDownload />
      <section aria-labelledby="sessions-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="sessions-heading" className="text-xl font-semibold">
              Active sessions
            </h2>
            <p className="text-sm text-text-muted">
              Devices signed in to your account. Sign out any you do not recognise.
            </p>
          </div>
          <form action={signOutEverywhereFormAction}>
            <SubmitButton variant="danger" size="sm" loadingText="Signing out…">
              Sign out everywhere
            </SubmitButton>
          </form>
        </div>

        <ul className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle bg-card-bg">
          {sessions.map((session) => {
            const device = summarizeUserAgent(session.userAgent);
            const isCurrent = session.id === viewer.session.id;
            const lastActive = session.lastActiveAt ?? session.createdAt;
            return (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 p-4"
                data-testid="session-row"
              >
                <div className="flex flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {device.label}
                    {isCurrent ? <StatusChip tone="info">This device</StatusChip> : null}
                  </p>
                  <p className="text-sm text-text-muted">
                    Signed in {formatAbsolute(session.createdAt)} · Last active{" "}
                    {formatRelative(lastActive, now)}
                  </p>
                </div>
                {isCurrent ? null : (
                  <RevokeSessionForm sessionId={session.id} label={device.label} />
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="password-heading" className="flex flex-col gap-4">
        <div>
          <h2 id="password-heading" className="text-xl font-semibold">
            Change password
          </h2>
          <p className="text-sm text-text-muted">
            Requires a sign-in or identity confirmation within the last 15 minutes. All your other
            sessions are signed out.
          </p>
        </div>
        <ChangePasswordForm />
      </section>
    </div>
  );
}
