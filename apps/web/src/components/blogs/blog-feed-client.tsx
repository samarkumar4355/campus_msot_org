"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import type { BlogPostSummary } from "@campus-msot/core/blogs";

import { buttonClasses } from "@/components/ui/button-styles";
import { StatusChip } from "@/components/ui/status-chip";

interface BlogFeedClientProps {
  readonly posts: readonly BlogPostSummary[];
  readonly canCreate: boolean;
}

function formatPublishDate(date: Date | string): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(date));
}

export function BlogFeedClient({ posts, canCreate }: BlogFeedClientProps) {
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  const allTags = useMemo(() => {
    const tagSet = new Map<string, string>();
    for (const post of posts) {
      for (const tag of post.tags) {
        const key = tag.toLowerCase();
        if (!tagSet.has(key)) {
          tagSet.set(key, tag);
        }
      }
    }
    return Array.from(tagSet.values()).sort((a, b) => a.localeCompare(b));
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return posts.filter((post) => {
      if (selectedTag && !post.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase())) {
        return false;
      }
      if (!query) return true;
      return (
        post.title.toLowerCase().includes(query) ||
        post.excerpt.toLowerCase().includes(query) ||
        post.author.name.toLowerCase().includes(query) ||
        post.tags.some((t) => t.toLowerCase().includes(query))
      );
    });
  }, [posts, search, selectedTag]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <label htmlFor="blog-search" className="sr-only">
            Search blogs
          </label>
          <input
            id="blog-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search articles by title, author, or tag..."
            className="w-full rounded-control border border-border-subtle bg-surface px-3 py-2 text-sm text-foreground placeholder:text-text-muted focus:border-border-strong focus:outline-none"
          />
        </div>
        {canCreate ? (
          <Link href="/blogs/new" className={buttonClasses("primary", "md")}>
            Write a Blog
          </Link>
        ) : null}
      </div>

      {allTags.length > 0 ? (
        <nav aria-label="Blog tags" className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedTag(null)}
            className={`rounded-control border px-3 py-1.5 text-sm ${
              selectedTag === null
                ? "border-border-strong bg-surface-sunken font-medium text-foreground"
                : "border-border-subtle text-text-muted hover:text-foreground"
            }`}
          >
            All
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag((current) => (current === tag ? null : tag))}
              className={`rounded-control border px-3 py-1.5 text-sm ${
                selectedTag === tag
                  ? "border-border-strong bg-surface-sunken font-medium text-foreground"
                  : "border-border-subtle text-text-muted hover:text-foreground"
              }`}
            >
              {tag}
            </button>
          ))}
        </nav>
      ) : null}

      {filteredPosts.length === 0 ? (
        <section className="rounded-card border border-border-subtle bg-card-bg p-6">
          <p className="text-sm text-text-muted">
            {posts.length === 0
              ? "No blog posts have been published yet."
              : "No blog posts match your search or tag filter."}
          </p>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {filteredPosts.map((post) => (
            <li
              key={post.id}
              className="flex flex-col justify-between gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <span className="font-medium text-foreground">{post.author.name}</span>
                  {post.author.isVerified ? (
                    <StatusChip tone="success" size="sm">
                      Verified
                    </StatusChip>
                  ) : null}
                  <span aria-hidden="true">·</span>
                  <time dateTime={new Date(post.createdAt).toISOString()}>
                    {formatPublishDate(post.createdAt)}
                  </time>
                </div>

                <h2 className="text-lg font-semibold leading-snug">
                  <Link
                    href={`/blogs/${encodeURIComponent(post.slug)}`}
                    className="hover:text-accent-text hover:underline"
                  >
                    {post.title}
                  </Link>
                </h2>

                <p className="line-clamp-3 text-sm text-text-muted">{post.excerpt}</p>

                {post.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {post.tags.map((tag) => (
                      <StatusChip key={tag} tone="neutral" size="sm">
                        {tag}
                      </StatusChip>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="pt-1">
                <Link
                  href={`/blogs/${encodeURIComponent(post.slug)}`}
                  className="text-sm font-medium text-accent-text hover:underline"
                >
                  Read article →
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
