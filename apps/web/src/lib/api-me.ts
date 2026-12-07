import { z } from "zod";

import { routeHandler, scopeFor } from "@campus-msot/core/authz";

export const handleGetMe = routeHandler(
  {
    key: "api.me.get",
    module: "auth",
    policy: async (viewer, _input, ctx) => {
      const scope = await ctx
        .scopeFor("auth", "read")
        .catch(() => scopeFor(viewer, "auth", "read"));
      return { scope };
    },
  },
  z.object({}),
  ({ viewer }) => {
    if (!viewer.authenticated) {
      return Promise.resolve(new Response(null, { status: 401 }));
    }
    return Promise.resolve(
      Response.json({
        userId: viewer.userId,
        email: viewer.email,
        grants: viewer.grants.map((g) => ({
          role: g.role,
          campusId: g.campusId,
          title: g.title,
        })),
        student: viewer.student
          ? {
              id: viewer.student.id,
              campusId: viewer.student.campusId,
              status: viewer.student.status,
              profileComplete: viewer.student.profileComplete,
            }
          : null,
      }),
    );
  },
);
