import { getActiveScoringConfig } from "@campus-msot/core/scoring";

import { ReadinessConfigEditor } from "@/components/readiness/readiness-config-editor";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export default async function AdminReadinessConfigPage() {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const active = await getActiveScoringConfig();
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-text-muted">Campus administration · Readiness</p>
        <h1 className="text-2xl font-semibold">Active scoring configuration</h1>
      </div>
      <ReadinessConfigEditor versions={[active]} readonlyMode />
    </div>
  );
}
