import { OpportunityPage } from "@/components/opportunities/opportunity-pages";

interface PageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default function Page({ searchParams }: PageProps) {
  return <OpportunityPage zone="admin" searchParams={searchParams} />;
}
