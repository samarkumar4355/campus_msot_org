export const SHELL_SAMPLES = [
  { id: "public", title: "PublicShell" },
  { id: "member", title: "MemberShell" },
  { id: "admin", title: "AdminShell" },
  { id: "hq", title: "HqShell" },
] as const;

export type ShellSampleId = (typeof SHELL_SAMPLES)[number]["id"];
