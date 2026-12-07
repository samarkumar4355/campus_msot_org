import { describe, expect, it } from "vitest";

import {
  normalizePlatformHandle,
  normalizeProfileLink,
  normalizeResumeUrl,
  type NormalizeErrorCode,
  type ProfileHandlePlatform,
} from "./normalize";

interface Valid {
  readonly input: string;
  readonly handle: string;
  readonly url: string;
}
interface Invalid {
  readonly input: string;
  readonly code: NormalizeErrorCode;
  readonly message?: RegExp;
}

const CASES: Readonly<
  Record<ProfileHandlePlatform, { valid: readonly Valid[]; invalid: readonly Invalid[] }>
> = {
  github: {
    valid: [
      { input: "octocat", handle: "octocat", url: "https://github.com/octocat" },
      { input: "@octocat", handle: "octocat", url: "https://github.com/octocat" },
      { input: "github.com/Octo-Cat", handle: "Octo-Cat", url: "https://github.com/Octo-Cat" },
      {
        input: "https://github.com/octocat/",
        handle: "octocat",
        url: "https://github.com/octocat",
      },
      {
        input: "http://www.github.com/octocat?tab=repositories",
        handle: "octocat",
        url: "https://github.com/octocat",
      },
      { input: "  a  ", handle: "a", url: "https://github.com/a" },
      {
        input: "a".repeat(39),
        handle: "a".repeat(39),
        url: `https://github.com/${"a".repeat(39)}`,
      },
    ],
    invalid: [
      { input: "", code: "empty" },
      { input: "-octocat", code: "invalid_handle" },
      { input: "octocat-", code: "invalid_handle" },
      { input: "octo--cat", code: "invalid_handle" },
      { input: "octo_cat", code: "invalid_handle" },
      { input: "a".repeat(40), code: "invalid_handle" },
      { input: "github.com/octocat/hello-world", code: "wrong_path" },
      { input: "https://github.com/orgs/acme", code: "wrong_path" },
      { input: "https://github.com/", code: "wrong_path" },
      { input: "https://gitlab.com/octocat", code: "wrong_platform", message: /GitLab/ },
      { input: "leetcode.com/u/octocat", code: "wrong_platform", message: /LeetCode/ },
      { input: "https://evil.example/octocat", code: "wrong_platform" },
      { input: "javascript:alert(1)", code: "invalid_url" },
      { input: "https://user:pw@github.com/octocat", code: "invalid_url" },
      { input: "octo cat", code: "invalid_handle" },
    ],
  },
  linkedin: {
    valid: [
      {
        input: "linkedin.com/in/asha-rao",
        handle: "asha-rao",
        url: "https://www.linkedin.com/in/asha-rao",
      },
      {
        input: "https://www.linkedin.com/in/Asha-Rao-123/",
        handle: "Asha-Rao-123",
        url: "https://www.linkedin.com/in/Asha-Rao-123",
      },
      {
        input: "https://in.linkedin.com/in/asha-rao?utm_source=share",
        handle: "asha-rao",
        url: "https://www.linkedin.com/in/asha-rao",
      },
      { input: "asha-rao", handle: "asha-rao", url: "https://www.linkedin.com/in/asha-rao" },
    ],
    invalid: [
      { input: "https://www.linkedin.com/company/acme", code: "wrong_path" },
      { input: "https://www.linkedin.com/school/iit", code: "wrong_path" },
      { input: "https://www.linkedin.com/in/", code: "wrong_path" },
      { input: "https://www.linkedin.com/feed/", code: "wrong_path" },
      { input: "linkedin.com/in/ab", code: "invalid_handle" },
      { input: "linkedin.com/in/asha_rao", code: "invalid_handle" },
      { input: "@asha-rao", code: "invalid_handle" },
      { input: "https://github.com/asha", code: "wrong_platform", message: /GitHub/ },
      { input: "https://linkedin.com.evil.example/in/asha", code: "wrong_platform" },
    ],
  },
  leetcode: {
    valid: [
      { input: "coder_1", handle: "coder_1", url: "https://leetcode.com/u/coder_1/" },
      {
        input: "leetcode.com/u/Coder-1",
        handle: "Coder-1",
        url: "https://leetcode.com/u/Coder-1/",
      },
      {
        input: "https://leetcode.com/coder_1/",
        handle: "coder_1",
        url: "https://leetcode.com/u/coder_1/",
      },
      {
        input: "https://www.leetcode.com/u/coder_1/?ref=x",
        handle: "coder_1",
        url: "https://leetcode.com/u/coder_1/",
      },
    ],
    invalid: [
      { input: "https://leetcode.com/problems/two-sum/", code: "wrong_path" },
      { input: "https://leetcode.com/u/", code: "wrong_path" },
      { input: "https://leetcode.com/contest", code: "wrong_path" },
      { input: "coder.1", code: "invalid_handle" },
      { input: "a".repeat(41), code: "invalid_handle" },
      { input: "https://leetcode.cn/u/coder", code: "wrong_platform", message: /LeetCode China/ },
      {
        input: "https://codeforces.com/profile/tourist",
        code: "wrong_platform",
        message: /Codeforces/,
      },
    ],
  },
  codeforces: {
    valid: [
      { input: "tourist", handle: "tourist", url: "https://codeforces.com/profile/tourist" },
      {
        input: "codeforces.com/profile/Um_nik",
        handle: "Um_nik",
        url: "https://codeforces.com/profile/Um_nik",
      },
      {
        input: "https://www.codeforces.com/profile/a.b-c/",
        handle: "a.b-c",
        url: "https://codeforces.com/profile/a.b-c",
      },
    ],
    invalid: [
      { input: "ab", code: "invalid_handle" },
      { input: "a".repeat(25), code: "invalid_handle" },
      { input: "https://codeforces.com/contest/1/problem/A", code: "wrong_path" },
      { input: "https://codeforces.com/tourist", code: "wrong_path" },
      { input: "codeforces.com", code: "wrong_path" },
      {
        input: "https://www.codechef.com/users/tourist",
        code: "wrong_platform",
        message: /CodeChef/,
      },
    ],
  },
  codechef: {
    valid: [
      { input: "chef_1", handle: "chef_1", url: "https://www.codechef.com/users/chef_1" },
      { input: "Chef_1", handle: "chef_1", url: "https://www.codechef.com/users/chef_1" },
      {
        input: "https://www.codechef.com/users/chef_1",
        handle: "chef_1",
        url: "https://www.codechef.com/users/chef_1",
      },
      {
        input: "codechef.com/users/chef",
        handle: "chef",
        url: "https://www.codechef.com/users/chef",
      },
    ],
    invalid: [
      { input: "chef-1", code: "invalid_handle" },
      { input: "chef.1", code: "invalid_handle" },
      { input: "https://www.codechef.com/problems/ABC", code: "wrong_path" },
      { input: "https://leetcode.com/u/chef", code: "wrong_platform", message: /LeetCode/ },
    ],
  },
  gfg: {
    valid: [
      {
        input: "geeksforgeeks.org/user/geek_1",
        handle: "geek_1",
        url: "https://www.geeksforgeeks.org/user/geek_1/",
      },
      {
        input: "https://auth.geeksforgeeks.org/user/geek_1/practice/",
        handle: "geek_1",
        url: "https://www.geeksforgeeks.org/user/geek_1/",
      },
      { input: "geek_1", handle: "geek_1", url: "https://www.geeksforgeeks.org/user/geek_1/" },
    ],
    invalid: [
      { input: "https://www.geeksforgeeks.org/problems/two-sum/1", code: "wrong_path" },
      { input: "geek 1", code: "invalid_handle" },
      {
        input: "https://www.hackerrank.com/profile/geek",
        code: "wrong_platform",
        message: /HackerRank/,
      },
    ],
  },
  hackerrank: {
    valid: [
      { input: "ranker_1", handle: "ranker_1", url: "https://www.hackerrank.com/profile/ranker_1" },
      {
        input: "hackerrank.com/profile/Ranker_1",
        handle: "Ranker_1",
        url: "https://www.hackerrank.com/profile/Ranker_1",
      },
      {
        input: "https://www.hackerrank.com/ranker_1",
        handle: "ranker_1",
        url: "https://www.hackerrank.com/profile/ranker_1",
      },
    ],
    invalid: [
      { input: "https://www.hackerrank.com/challenges/solve-me-first", code: "wrong_path" },
      { input: "https://www.hackerrank.com/dashboard", code: "wrong_path" },
      { input: "rank@er", code: "invalid_handle" },
      {
        input: "https://www.geeksforgeeks.org/user/ranker",
        code: "wrong_platform",
        message: /GeeksforGeeks/,
      },
    ],
  },
};

describe("platform handle normalisers (plan.md §11.2, AC-PROF-06)", () => {
  for (const [platform, { valid, invalid }] of Object.entries(CASES) as [
    ProfileHandlePlatform,
    (typeof CASES)[ProfileHandlePlatform],
  ][]) {
    describe(platform, () => {
      it.each(valid)("accepts $input", ({ input, handle, url }) => {
        const result = normalizePlatformHandle(platform, input);
        expect(result).toEqual({
          ok: true,
          value: { platform, handle, handleNormalized: handle.toLowerCase(), url },
        });
      });

      it.each(invalid)("rejects $input ($code)", ({ input, code, message }) => {
        const result = normalizePlatformHandle(platform, input);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.code).toBe(code);
        expect(result.error.message.length).toBeGreaterThan(10);
        if (message) expect(result.error.message).toMatch(message);
      });
    });
  }

  it("every platform rejects every other platform's profile URL (wrong platform)", () => {
    const samples: Record<ProfileHandlePlatform, string> = {
      github: "https://github.com/someone",
      linkedin: "https://www.linkedin.com/in/someone",
      leetcode: "https://leetcode.com/u/someone/",
      codeforces: "https://codeforces.com/profile/someone",
      codechef: "https://www.codechef.com/users/someone",
      gfg: "https://www.geeksforgeeks.org/user/someone/",
      hackerrank: "https://www.hackerrank.com/profile/someone",
    };
    for (const platform of Object.keys(samples) as ProfileHandlePlatform[]) {
      for (const [other, url] of Object.entries(samples) as [ProfileHandlePlatform, string][]) {
        const result = normalizePlatformHandle(platform, url);
        if (other === platform) {
          expect(result.ok, `${platform} accepts its own URL`).toBe(true);
        } else {
          expect(result.ok, `${platform} rejects ${other}`).toBe(false);
          if (!result.ok) expect(result.error.code).toBe("wrong_platform");
        }
      }
    }
  });

  it("canonical URLs round-trip to the same handle", () => {
    for (const platform of Object.keys(CASES) as ProfileHandlePlatform[]) {
      for (const { input } of CASES[platform].valid) {
        const first = normalizePlatformHandle(platform, input);
        if (!first.ok) throw new Error(`expected ${input} to be valid`);
        const second = normalizePlatformHandle(platform, first.value.url);
        expect(second).toEqual(first);
      }
    }
  });
});

describe("resume and portfolio links", () => {
  it("accepts any https URL, strips tracking parameters and warns outside the suggested hosts", () => {
    const drive = normalizeResumeUrl(
      "https://drive.google.com/file/d/abc/view?usp=sharing&utm_source=x",
    );
    expect(drive).toEqual({
      ok: true,
      value: {
        url: "https://drive.google.com/file/d/abc/view?usp=sharing",
        host: "drive.google.com",
        warning: null,
      },
    });
    for (const ok of [
      "https://1drv.ms/b/s!abc",
      "https://acme-my.sharepoint.com/:b:/p/x",
      "https://www.dropbox.com/s/abc/cv.pdf?dl=0",
    ]) {
      const result = normalizeResumeUrl(ok);
      expect(result.ok && result.value.warning).toBeNull();
    }
    const other = normalizeResumeUrl("https://files.example.test/cv.pdf?fbclid=1");
    expect(other.ok).toBe(true);
    if (other.ok) {
      expect(other.value.url).toBe("https://files.example.test/cv.pdf");
      expect(other.value.warning).toMatch(/Google Drive, OneDrive or Dropbox/);
    }
  });

  it("rejects non-https, credentials, javascript: and empty input", () => {
    for (const bad of [
      "http://drive.google.com/x",
      "javascript:alert(1)",
      "https://u:p@drive.google.com/x",
      "",
      "drive.google.com/x",
    ]) {
      expect(normalizeResumeUrl(bad).ok, bad).toBe(false);
    }
    expect(normalizeProfileLink("https://asha.example.dev/").ok).toBe(true);
    expect(normalizeProfileLink("ftp://asha.example.dev/").ok).toBe(false);
  });
});
