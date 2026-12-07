import { VerificationPage, type VerificationSearch } from "@/components/work/verification-page";

export const metadata = {
  title: "Verification · Campus Admin",
  robots: { index: false, follow: false },
};
export default function Page({ searchParams }: { searchParams: Promise<VerificationSearch> }) {
  return <VerificationPage zone="admin" searchParams={searchParams} />;
}
