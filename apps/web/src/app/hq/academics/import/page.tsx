import { getAcademicOptions } from "@campus-msot/core/academics";
import { scopeFor } from "@campus-msot/core/authz";

import { AcademicImportForm } from "@/components/academics/academic-import-form";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export default async function AcademicImportPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const scope = await scopeFor(access.data.viewer, "academics", "read");
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Import academic records</h1>
      <p>
        Choose the campus, batch and session, then upload a CSV. Review every change before
        confirming. Blank cells keep existing values; __CLEAR__ clears optional summary fields.
        Every changed value is audited.
      </p>
      <AcademicImportForm options={await getAcademicOptions(scope)} />
    </div>
  );
}
