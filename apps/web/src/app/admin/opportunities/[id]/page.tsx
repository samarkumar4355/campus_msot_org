import { OpportunityPage } from "@/components/opportunities/opportunity-pages";

interface Props {
  readonly params: Promise<{ id: string }>;
}
export default async function Page({ params }: Props) {
  return <OpportunityPage zone="admin" id={(await params).id} />;
}
