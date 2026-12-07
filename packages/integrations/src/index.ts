// @campus-msot/integrations: the shared HTTP client, the platform adapter contract, the sync-state
// machine and the DataState → UI mapping. The server adapter is exported at `./codeforces`.
export * from "./adapters/types";
export * from "./data-state";
export * from "./http/client";
export * from "./sync/state-machine";
export * from "./canary";
