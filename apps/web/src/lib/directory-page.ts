import { ForbiddenError, scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import {
  directoryQuerySchema,
  getDirectoryFilterOptions,
  listDirectory,
  type DirectoryFilterOptions,
  type DirectoryQuery,
  type DirectoryResult,
} from "@campus-msot/core/dal";

export type DirectorySearchParams = Record<string, string | string[] | undefined>;

function scalarParams(params: DirectorySearchParams): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
}

export type DirectoryPageData =
  | {
      readonly allowed: true;
      readonly result: DirectoryResult;
      readonly options: DirectoryFilterOptions;
      readonly query: DirectoryQuery;
    }
  | {
      readonly allowed: false;
      readonly message: string;
    };

export async function loadDirectoryPage(
  viewer: AuthenticatedViewer,
  rawSearchParams: DirectorySearchParams,
): Promise<DirectoryPageData> {
  const parsed = directoryQuerySchema.safeParse(scalarParams(rawSearchParams));
  const query = parsed.success ? parsed.data : directoryQuerySchema.parse({});

  try {
    const scope = await scopeFor(viewer, "directory", "read", {
      studentContext: true,
      requestedCampusId: query.campusId,
    });
    const [result, options] = await Promise.all([
      listDirectory(scope, query),
      getDirectoryFilterOptions(scope, { campusId: query.campusId }),
    ]);
    return { allowed: true, result, options, query };
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { allowed: false, message: error.message };
    }
    throw error;
  }
}
