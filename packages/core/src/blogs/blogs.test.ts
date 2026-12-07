import { describe, expect, it } from "vitest";

import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
  type AnonymousViewer,
  type AuthenticatedViewer,
} from "../authz";
import {
  canCreateBlogPost,
  canDeleteBlogPost,
  canEditBlogPost,
  createBlogPost,
  deleteBlogPost,
  slugifyBlogTitle,
  updateBlogPost,
} from "./index";

import type { Executor } from "@campus-msot/db";

const ANONYMOUS: AnonymousViewer = {
  authenticated: false,
  userId: null,
  emailVerified: false,
  twoFactorEnabled: false,
  grants: [],
};

function makeViewer(overrides: Partial<AuthenticatedViewer> = {}): AuthenticatedViewer {
  return {
    authenticated: true,
    userId: "01900000-0000-7000-8000-000000000001",
    email: "student@example.edu",
    name: "Test Student",
    emailVerified: true,
    twoFactorEnabled: false,
    session: {
      id: "01900000-0000-7000-8000-000000000099",
      createdAt: new Date(),
      lastActiveAt: new Date(),
      reauthAt: null,
    },
    grants: [],
    ...overrides,
  };
}

const UNUSED_DB = {} as Executor;

function mockSelectDb(rows: unknown[]): Executor {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(rows),
        }),
      }),
    }),
  } as unknown as Executor;
}

describe("blogs RBAC and validation", () => {
  it("slugifies titles safely", () => {
    expect(slugifyBlogTitle("Hello, World! Campus Tech 2026")).toBe("hello-world-campus-tech-2026");
    expect(slugifyBlogTitle("   ---   ")).toBe("blog-post");
  });

  it("evaluates capability helpers accurately", () => {
    const unverified = makeViewer({ emailVerified: false });
    const verifiedStudent = makeViewer({ emailVerified: true });
    const admin = makeViewer({
      userId: "01900000-0000-7000-8000-000000000002",
      grants: [
        {
          id: "01900000-0000-7000-8000-000000000010",
          role: "campus_admin",
          campusId: "01900000-0000-7000-8000-000000000020",
          title: "campus_manager",
        },
      ],
    });

    expect(canCreateBlogPost(ANONYMOUS)).toBe(false);
    expect(canCreateBlogPost(unverified)).toBe(false);
    expect(canCreateBlogPost(verifiedStudent)).toBe(true);

    expect(canEditBlogPost(verifiedStudent, verifiedStudent.userId)).toBe(true);
    expect(canEditBlogPost(admin, verifiedStudent.userId)).toBe(false);

    expect(canDeleteBlogPost(verifiedStudent)).toBe(false);
    expect(canDeleteBlogPost(admin)).toBe(true);
  });

  it("enforces createBlogPost auth, verification, and input validation", async () => {
    await expect(createBlogPost(ANONYMOUS, {}, UNUSED_DB)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    await expect(
      createBlogPost(makeViewer({ emailVerified: false }), {}, UNUSED_DB),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      createBlogPost(makeViewer({ emailVerified: true }), { title: "" }, UNUSED_DB),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("enforces author-only edit (even rejecting non-author admins)", async () => {
    const authorId = "01900000-0000-7000-8000-000000000001";
    const postId = "01900000-0000-7000-8000-000000000055";
    const adminViewer = makeViewer({
      userId: "01900000-0000-7000-8000-000000000002",
      grants: [{ id: "g1", role: "super_admin", campusId: null, title: null }],
    });

    await expect(updateBlogPost(ANONYMOUS, postId, {}, UNUSED_DB)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    await expect(
      updateBlogPost(
        adminViewer,
        postId,
        { title: "Hijack" },
        mockSelectDb([{ id: postId, authorId }]),
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      updateBlogPost(
        makeViewer({ userId: authorId }),
        postId,
        { title: "Valid" },
        mockSelectDb([]),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("enforces admin-only delete", async () => {
    const postId = "01900000-0000-7000-8000-000000000055";
    const authorViewer = makeViewer();

    await expect(deleteBlogPost(ANONYMOUS, postId, UNUSED_DB)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    await expect(deleteBlogPost(authorViewer, postId, UNUSED_DB)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});
