import { notFound } from "next/navigation";
import { z } from "zod";

import { EventAdminPage } from "@/components/events/event-pages";

interface Props {
  readonly params: Promise<{ id: string }>;
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <EventAdminPage zone="admin" id={id} />;
}
