import { ReportContent, type ReportRouteProps } from "@/components/analytics/report-pages";

export const metadata = { title: "Report · Campus Admin" };
export default function CampusReportPage(props: ReportRouteProps) {
  return <ReportContent {...props} zone="admin" />;
}
