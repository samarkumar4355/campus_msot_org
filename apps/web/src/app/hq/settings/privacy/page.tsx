import Link from "next/link";

import { isFreshAuth } from "@campus-msot/core/auth";
import { getHqPrivacySettingsView } from "@campus-msot/core/dal";

import { PrivacyEditor } from "./privacy-editor";

import type { Metadata } from "next";

import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { formatAbsolute } from "@/lib/format-time";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Field Privacy · Mirai HQ",
  robots: { index: false, follow: false },
};

export default async function HqPrivacySettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;

  const { scope, viewer } = access.data;
  const [view, query] = await Promise.all([getHqPrivacySettingsView(scope), searchParams]);
  const fresh = isFreshAuth(viewer.session, 15);
  const saved = query.saved === "privacy";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/hq/settings" className="text-sm text-accent-text underline">
          ← Back to Settings
        </Link>
        <p className="mt-2 text-sm text-text-muted">Mirai HQ · Field visibility</p>
        <h1 className="text-2xl font-semibold">Field privacy</h1>
        <p className="text-sm text-text-muted">
          Narrow the minimum audience required to read each registered field. Settings can never
          widen past a field&apos;s hard maximum and never allow anonymous access. Student opt-ins
          apply only where the registry allows them and HQ has not narrowed the field further.
        </p>
        <p className="mt-1 text-xs text-text-muted" data-testid="privacy-meta">
          {view.isDefault || !view.updatedAt
            ? "Using registry defaults"
            : `Last changed ${formatAbsolute(view.updatedAt)}${view.updatedByName ? ` by ${view.updatedByName}` : " (seed or system)"}`}
        </p>
      </div>

      {saved ? <Notice>Field privacy settings saved.</Notice> : null}
      {!fresh ? (
        <Notice tone="info">
          Saving needs a sign-in within the last 15 minutes. You will be asked to{" "}
          <Link href="/reauth?next=%2Fhq%2Fsettings%2Fprivacy" className="underline">
            confirm your identity
          </Link>{" "}
          when you save.
        </Notice>
      ) : null}

      <PrivacyEditor fields={view.fields} />
    </div>
  );
}
