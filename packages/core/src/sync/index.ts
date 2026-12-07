// @campus-msot/core/sync: persistence for platform sync results, staleness and adapter health
// (Prompt 11.3). The worker calls these; readers derive badges with `deriveDataState`.
export {
  deriveProblemPoints,
  ensureSyncState,
  listAdapterHealth,
  recordAdapterResult,
  recordCanaryOutcome,
  sweepStaleSyncStates,
  type AdapterHealthView,
  type RecordResultOutcome,
} from "./persist";
export { canaryJob, staleSweepJob } from "./jobs";
export {
  archiveCodeforcesMetrics,
  codeforcesJobs,
  enqueueCodeforcesSync,
  enqueueFirstCodeforcesSync,
  getCodeforcesCard,
  requestCodeforcesResync,
  runtimeCodeforcesAdapter,
  type CodeforcesCardData,
} from "./codeforces";

export { githubJobs, runtimeGithubAdapter, enqueueGithubSync, persistGithubSync } from "./github";
