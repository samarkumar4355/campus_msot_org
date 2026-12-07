"use client";

import type { StudentDetailTab } from "@/lib/student-detail-tabs";
import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export { STUDENT_DETAIL_TABS, type StudentDetailTab } from "@/lib/student-detail-tabs";

/** Student record sections. */
export function StudentDetailTabs({
  initial,
  profilePanel,
  codingPanel,
  readinessPanel,
  academicPanel,
  activityPanel,
  openSourcePanel,
  workPanels,
}: {
  readonly initial: StudentDetailTab;
  readonly profilePanel: ReactNode;
  readonly codingPanel?: ReactNode;
  readonly readinessPanel?: ReactNode;
  readonly academicPanel?: ReactNode;
  readonly activityPanel: ReactNode;
  readonly openSourcePanel?: ReactNode;
  readonly workPanels?: { work: ReactNode; achievements: ReactNode; certificates: ReactNode };
}) {
  return (
    <Tabs defaultValue={initial === "academics" && !academicPanel ? "profile" : initial}>
      <TabsList aria-label="Student record sections">
        <TabsTrigger value="profile">Profile &amp; Roster</TabsTrigger>
        <TabsTrigger value="coding">Coding</TabsTrigger>
        <TabsTrigger value="readiness">Readiness</TabsTrigger>
        {academicPanel && <TabsTrigger value="academics">Academic summary</TabsTrigger>}
        <TabsTrigger value="activity">Activity</TabsTrigger>
        <TabsTrigger value="open-source">Open Source</TabsTrigger>
        <TabsTrigger value="work">Work</TabsTrigger>
        <TabsTrigger value="achievements">Achievements</TabsTrigger>
        <TabsTrigger value="certificates">Certificates</TabsTrigger>
      </TabsList>
      <TabsContent value="profile">{profilePanel}</TabsContent>
      <TabsContent value="coding">{codingPanel ?? "No coding data available."}</TabsContent>
      <TabsContent value="readiness">
        {readinessPanel ?? "No readiness score available."}
      </TabsContent>
      {academicPanel && <TabsContent value="academics">{academicPanel}</TabsContent>}
      <TabsContent value="activity">{activityPanel}</TabsContent>
      <TabsContent value="open-source">
        {openSourcePanel ?? "No GitHub data available."}
      </TabsContent>
      <TabsContent value="work">{workPanels?.work ?? "No work submitted."}</TabsContent>
      <TabsContent value="achievements">
        {workPanels?.achievements ?? "No achievements submitted."}
      </TabsContent>
      <TabsContent value="certificates">
        {workPanels?.certificates ?? "No certificates submitted."}
      </TabsContent>
    </Tabs>
  );
}
