import { listScoringConfigVersions } from "@campus-msot/core/scoring";

import { ReadinessConfigEditor } from "@/components/readiness/readiness-config-editor";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export default async function HqReadinessConfigPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const versions = await listScoringConfigVersions();
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-text-muted">Mirai HQ · Readiness</p>
        <h1 className="text-2xl font-semibold">Scoring configuration</h1>
        <p className="text-sm text-text-muted">
          Versions are immutable after activation. Activating requires recent authentication and is
          audited.
        </p>
      </div>
      <ReadinessConfigEditor versions={versions} />
    </div>
  );
}
