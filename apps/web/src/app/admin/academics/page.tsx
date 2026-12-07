import { SgpaPage } from "@/components/academics/sgpa-page";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "SGPA · Campus Admin" };

interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
/** The campus manager enters SGPA for their own campus. */
export default async function AdminSgpaPage({ searchParams }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  return <SgpaPage zone="admin" viewer={access.data.viewer} params={await searchParams} />;
}
