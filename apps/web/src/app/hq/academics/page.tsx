import { SgpaPage } from "@/components/academics/sgpa-page";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "SGPA · HQ" };

interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
/** HQ views SGPA for every campus; it is entered by each campus manager. */
export default async function HqSgpaPage({ searchParams }: Props) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  return <SgpaPage zone="hq" viewer={access.data.viewer} params={await searchParams} />;
}
