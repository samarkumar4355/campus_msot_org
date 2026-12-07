import { VerificationPage, type VerificationSearch } from "@/components/work/verification-page";

export const metadata = { title: "Verification · HQ", robots: { index: false, follow: false } };
export default function Page({ searchParams }: { searchParams: Promise<VerificationSearch> }) {
  return <VerificationPage zone="hq" searchParams={searchParams} />;
}
