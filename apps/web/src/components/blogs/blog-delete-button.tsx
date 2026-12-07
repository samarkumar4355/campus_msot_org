"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface BlogDeleteButtonProps {
  readonly postId: string;
}

export function BlogDeleteButton({ postId }: BlogDeleteButtonProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setError(null);
    const response = await fetch(`/api/blogs/${encodeURIComponent(postId)}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      let message = "Failed to delete blog post.";
      try {
        const body = (await response.json()) as { error?: string };
        if (typeof body.error === "string" && body.error.length > 0) {
          message = body.error;
        }
      } catch {
        // ignore JSON parse failure
      }
      setError(message);
      throw new Error(message);
    }
    router.push("/blogs");
    router.refresh();
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <ConfirmDialog
        trigger={
          <Button type="button" variant="danger" size="sm">
            Delete Post
          </Button>
        }
        title="Delete blog post"
        description="Delete this post for policy/content violation?"
        confirmLabel="Delete Post"
        tone="danger"
        onConfirm={handleDelete}
      />
      {error ? (
        <p role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}
