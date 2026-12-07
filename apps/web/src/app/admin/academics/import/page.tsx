import { getAcademicOptions } from "@campus-msot/core/academics";
import { scopeFor } from "@campus-msot/core/authz";

import { AcademicImportForm } from "@/components/academics/academic-import-form";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Import SGPA · Campus Admin" };

export default async function AdminSgpaImportPage() {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const scope = await scopeFor(access.data.viewer, "academics", "write");
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Import SGPA</h1>
      <p>
        Choose the batch and session, then upload a CSV. Review every change before confirming.
        Every changed value is audited.
      </p>
      <AcademicImportForm options={await getAcademicOptions(scope)} />
    </div>
  );
}
