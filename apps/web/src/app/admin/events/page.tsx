import { EventAdminPage } from "@/components/events/event-pages";

interface PageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default function Page({ searchParams }: PageProps) {
  return <EventAdminPage zone="admin" searchParams={searchParams} />;
}
