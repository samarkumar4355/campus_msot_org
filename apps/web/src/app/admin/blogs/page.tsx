import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";
import { listCampusBlogs } from "@campus-msot/core/community";

import { buttonClasses } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Blogs · Campus Admin" };

const DATE = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const SAVED: Readonly<Record<string, string>> = {
  created: "Post published.",
  updated: "Post saved.",
  deleted: "Post deleted.",
};

interface Props {
  readonly searchParams: Promise<{ saved?: string }>;
}
export default async function AdminBlogsPage({ searchParams }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const posts = await listCampusBlogs(await scopeFor(access.data.viewer, "blogs", "read"));
  const saved = SAVED[(await searchParams).saved ?? ""];
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Blogs</h1>
          <p className="text-text-muted">
            Posts from {access.data.campusName}. They are public at{" "}
            <Link className="underline" href="/campus-blogs">
              /campus-blogs
            </Link>{" "}
            as soon as you publish.
          </p>
        </div>
        <Link className={buttonClasses("primary", "md")} href="/admin/blogs/new">
          Write a post
        </Link>
      </header>
      {saved ? <Notice>{saved}</Notice> : null}
      {posts.length ? (
        <ul className="flex flex-col gap-3">
          {posts.map((post) => (
            <li key={post.id} className="rounded-card border border-border-subtle bg-card-bg p-4">
              <p className="font-medium [overflow-wrap:anywhere]">
                <Link className="underline" href={`/admin/blogs/${post.id}`}>
                  {post.title}
                </Link>
              </p>
              <p className="text-sm text-text-muted">
                /campus-blogs/{post.slug} · {DATE.format(post.publishedAt)}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p>No posts yet. Write the first one.</p>
      )}
    </div>
  );
}
