"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import type { BlogPostDetail } from "@campus-msot/core/blogs";

import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-styles";

type BlogEditorProps =
  | {
      readonly mode: "create";
      readonly post?: undefined;
    }
  | {
      readonly mode: "edit";
      readonly post: BlogPostDetail;
    };

export function BlogEditor({ mode, post }: BlogEditorProps) {
  const router = useRouter();
  const [title, setTitle] = useState(post?.title ?? "");
  const [excerpt, setExcerpt] = useState(post?.excerpt ?? "");
  const [tagsInput, setTagsInput] = useState(post?.tags.join(", ") ?? "");
  const [coverImage, setCoverImage] = useState(post?.coverImage ?? "");
  const [content, setContent] = useState(post?.content ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancelHref = mode === "edit" ? `/blogs/${encodeURIComponent(post.slug)}` : "/blogs";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    const trimmedExcerpt = excerpt.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle || !trimmedExcerpt || !trimmedContent) {
      setError("Title, excerpt, and content are required.");
      return;
    }

    const tags = tagsInput
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    const trimmedCover = coverImage.trim();
    const payload = {
      title: trimmedTitle,
      excerpt: trimmedExcerpt,
      content: trimmedContent,
      tags,
      coverImage: trimmedCover.length > 0 ? trimmedCover : null,
    };

    setSubmitting(true);
    try {
      const endpoint =
        mode === "edit" ? `/api/blogs/${encodeURIComponent(post.id)}` : "/api/blogs";
      const response = await fetch(endpoint, {
        method: mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => null)) as {
        post?: { slug: string };
        error?: string;
      } | null;

      if (!response.ok || !data?.post) {
        setError(data?.error ?? "Unable to save blog post.");
        setSubmitting(false);
        return;
      }

      router.push(`/blogs/${encodeURIComponent(data.post.slug)}`);
      router.refresh();
    } catch {
      setError("Network error while saving your blog post. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
      className="space-y-5 rounded-card border border-border-subtle bg-card-bg p-6"
    >
      {error ? (
        <div
          role="alert"
          className="rounded-control border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger-fg"
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="blog-title" className="block text-sm font-medium text-foreground">
          Title
        </label>
        <input
          id="blog-title"
          type="text"
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="e.g. How our campus team prepared for ICPC regionals"
          className="w-full rounded-control border border-border-subtle bg-surface px-3 py-2 text-sm text-foreground placeholder:text-text-muted focus:border-border-strong focus:outline-none"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="blog-excerpt" className="block text-sm font-medium text-foreground">
          Excerpt
        </label>
        <textarea
          id="blog-excerpt"
          required
          maxLength={500}
          rows={2}
          value={excerpt}
          onChange={(event) => setExcerpt(event.target.value)}
          placeholder="A short summary shown in the blog feed..."
          className="w-full rounded-control border border-border-subtle bg-surface px-3 py-2 text-sm text-foreground placeholder:text-text-muted focus:border-border-strong focus:outline-none"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="blog-tags" className="block text-sm font-medium text-foreground">
            Tags (comma-separated)
          </label>
          <input
            id="blog-tags"
            type="text"
            value={tagsInput}
            onChange={(event) => setTagsInput(event.target.value)}
            placeholder="algorithms, internships, nextjs"
            className="w-full rounded-control border border-border-subtle bg-surface px-3 py-2 text-sm text-foreground placeholder:text-text-muted focus:border-border-strong focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="blog-cover" className="block text-sm font-medium text-foreground">
            Cover image URL (optional)
          </label>
          <input
            id="blog-cover"
            type="url"
            value={coverImage}
            onChange={(event) => setCoverImage(event.target.value)}
            placeholder="https://..."
            className="w-full rounded-control border border-border-subtle bg-surface px-3 py-2 text-sm text-foreground placeholder:text-text-muted focus:border-border-strong focus:outline-none"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="blog-content" className="block text-sm font-medium text-foreground">
          Content
        </label>
        <textarea
          id="blog-content"
          required
          rows={12}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          placeholder="Write your article..."
          className="w-full rounded-control border border-border-subtle bg-surface px-3 py-2 text-sm text-foreground placeholder:text-text-muted focus:border-border-strong focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <Link href={cancelHref} className={buttonClasses("secondary", "md")}>
          Cancel
        </Link>
        <Button type="submit" variant="primary" size="md" disabled={submitting}>
          {submitting
            ? mode === "edit"
              ? "Saving..."
              : "Publishing..."
            : mode === "edit"
              ? "Save Changes"
              : "Publish Blog"}
        </Button>
      </div>
    </form>
  );
}
