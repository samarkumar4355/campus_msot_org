import { ReportContent, type ReportRouteProps } from "@/components/analytics/report-pages";

export const metadata = { title: "Report · Mirai HQ" };
export default function HqReportPage(props: ReportRouteProps) {
  return <ReportContent {...props} zone="hq" />;
}
