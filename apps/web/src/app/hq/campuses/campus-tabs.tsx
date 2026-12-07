"use client";

import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const CAMPUS_TABS = ["sessions", "batches", "sections", "year-map"] as const;
export type CampusTab = (typeof CAMPUS_TABS)[number];

const LABELS: Record<CampusTab, string> = {
  sessions: "Sessions",
  batches: "Batches",
  sections: "Sections",
  "year-map": "Year map",
};

/** Structure tabs; the initial tab comes from `?tab=` so forms return to where they were used. */
export function CampusTabs({
  initial,
  panels,
}: {
  initial: CampusTab;
  panels: Record<CampusTab, ReactNode>;
}) {
  return (
    <Tabs defaultValue={initial}>
      <TabsList aria-label="Campus structure">
        {CAMPUS_TABS.map((tab) => (
          <TabsTrigger key={tab} value={tab}>
            {LABELS[tab]}
          </TabsTrigger>
        ))}
      </TabsList>
      {CAMPUS_TABS.map((tab) => (
        <TabsContent key={tab} value={tab}>
          {panels[tab]}
        </TabsContent>
      ))}
    </Tabs>
  );
}
