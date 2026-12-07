import Link from "next/link";

import { BlogForm } from "@/components/community/community-forms";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Write a post · Campus Admin" };

export default async function NewBlogPage() {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Link className="text-accent-text underline" href="/admin/blogs">
        Back to blogs
      </Link>
      <h1 className="text-2xl font-semibold">Write a post</h1>
      <BlogForm />
    </div>
  );
}
