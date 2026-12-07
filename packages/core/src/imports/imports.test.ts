import { describe, expect, it } from "vitest";

import {
  CLEAR_TOKEN,
  decodeImportFile,
  ImportFileRejectionError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  normalizeImportPhone,
  parseCsvWithContract,
  STUDENT_IMPORT_CONTRACT,
} from "./index";

describe("Import CSV parser & encoding checks (Prompt 9.2)", () => {
  it("strips UTF-8 BOM, normalises CRLF/CR line endings, and parses quoted fields cleanly", () => {
    const raw =
      '\uFEFFroll_no,name,email,year,section,phone,track\r\n"26msot001","Asha Rao","asha@students.mirai.test",1,A,9876543210,"Full-stack"\r26msot002,Vikram,vikram@students.mirai.test,2,B,+919876543211,Backend\r';
    const bytes = new TextEncoder().encode(raw);

    const parsed = parseCsvWithContract(bytes, STUDENT_IMPORT_CONTRACT);
    expect(parsed.headers).toEqual([
      "roll_no",
      "name",
      "email",
      "year",
      "section",
      "phone",
      "track",
    ]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]!.parsed).toEqual({
      rollNo: "26MSOT001",
      name: { kind: "set", value: "Asha Rao" },
      email: { kind: "set", value: "asha@students.mirai.test" },
      year: { kind: "set", value: 1 },
      section: { kind: "set", value: "A" },
      phone: { kind: "set", value: "+919876543210" },
      track: { kind: "set", value: "Full-stack" },
      handles: {},
    });
    expect(parsed.rows[1]!.parsed?.rollNo).toBe("26MSOT002");
  });

  it("rejects non-UTF-8 bytes, null bytes, empty files, and >2 MB files with clear guidance", () => {
    const invalidUtf8 = new Uint8Array([0x72, 0x6f, 0x6c, 0x6c, 0xff, 0xfe]);
    expect(() => decodeImportFile(invalidUtf8)).toThrowError(ImportFileRejectionError);
    try {
      decodeImportFile(invalidUtf8);
    } catch (err) {
      expect((err as ImportFileRejectionError).code).toBe("invalid_encoding");
      expect((err as ImportFileRejectionError).message).toMatch(/UTF-8/i);
    }

    expect(() => decodeImportFile(new Uint8Array(0))).toThrowError(/empty/i);
    expect(() => decodeImportFile(new Uint8Array([0x61, 0x00, 0x62]))).toThrowError(/UTF-8/i);
    expect(() => decodeImportFile(new Uint8Array(MAX_IMPORT_BYTES + 1).fill(0x61))).toThrowError(
      /2 MB/i,
    );
  });

  it("rejects CSV files with more than 5,000 data rows", () => {
    const header = "roll_no,name\n";
    const lines = Array.from(
      { length: MAX_IMPORT_ROWS + 1 },
      (_, i) => `R-${i + 1},Student ${i + 1}`,
    );
    expect(() =>
      parseCsvWithContract(header + lines.join("\n"), STUDENT_IMPORT_CONTRACT),
    ).toThrowError(/5,000 row limit/i);
  });

  it("rejects malformed CSV (inconsistent column count or unclosed quote)", () => {
    const badCsv = "roll_no,name\nR-1,OnlyOne\nR-2,Extra,Col\n";
    expect(() => parseCsvWithContract(badCsv, STUDENT_IMPORT_CONTRACT)).toThrowError(
      ImportFileRejectionError,
    );

    const unclosedQuote = 'roll_no,name\nR-1,"Unclosed\n';
    expect(() => parseCsvWithContract(unclosedQuote, STUDENT_IMPORT_CONTRACT)).toThrowError(
      ImportFileRejectionError,
    );
  });
});

describe("Student import header & row contract (Prompt 9.2)", () => {
  it("refuses removed mark columns: SGPA is the only mark kept", () => {
    expect(() =>
      parseCsvWithContract(
        "roll_no,cgpa,attendance_pct\nDEMO-001,8.5,92\n",
        STUDENT_IMPORT_CONTRACT,
      ),
    ).toThrowError(/keeps only SGPA/i);
  });

  it("sends SGPA columns to the dedicated SGPA import", () => {
    expect(() =>
      parseCsvWithContract("roll_no,semester_no,sgpa\nDEMO-001,1,8.5\n", STUDENT_IMPORT_CONTRACT),
    ).toThrowError(/dedicated SGPA import/i);
  });

  it("parses handle columns with the profile normalisers (Prompt 10.2, IMP-01)", () => {
    const csv = [
      "roll_no,github,linkedin,leetcode,codeforces,codechef,gfg,hackerrank",
      "DEMO-001,https://github.com/Asha-Dev,linkedin.com/in/asha-rao,leetcode.com/u/asha_lc/,tourist_x,Asha_CC,geeksforgeeks.org/user/asha_g,hackerrank.com/asha_hr",
      `DEMO-002,${CLEAR_TOKEN},,,,,,`,
      "DEMO-003,https://gitlab.com/asha,linkedin.com/company/acme,leetcode.com/problems/two-sum,ab,chef-1,,",
    ].join("\n");
    const parsed = parseCsvWithContract(csv, STUDENT_IMPORT_CONTRACT);

    const first = parsed.rows[0]!.parsed!;
    expect(first.handles.github).toEqual({
      kind: "set",
      value: {
        platform: "github",
        handle: "Asha-Dev",
        handleNormalized: "asha-dev",
        url: "https://github.com/Asha-Dev",
      },
    });
    expect(
      Object.fromEntries(
        Object.entries(first.handles).map(([k, v]) => [k, v?.kind === "set" ? v.value.url : null]),
      ),
    ).toEqual({
      github: "https://github.com/Asha-Dev",
      linkedin: "https://www.linkedin.com/in/asha-rao",
      leetcode: "https://leetcode.com/u/asha_lc/",
      codeforces: "https://codeforces.com/profile/tourist_x",
      codechef: "https://www.codechef.com/users/asha_cc",
      gfg: "https://www.geeksforgeeks.org/user/asha_g/",
      hackerrank: "https://www.hackerrank.com/profile/asha_hr",
    });

    // __CLEAR__ unlinks; empty cells mean no change and are omitted.
    expect(parsed.rows[1]!.parsed!.handles).toEqual({ github: { kind: "clear" } });

    // Wrong platform, wrong path and bad patterns are row errors on the right column.
    expect(parsed.rows[2]!.parsed).toBeNull();
    expect(parsed.rows[2]!.errors.map((e) => e.field).sort()).toEqual(
      ["codechef", "codeforces", "github", "leetcode", "linkedin"].sort(),
    );
    expect(parsed.rows[2]!.errors.find((e) => e.field === "github")?.message).toMatch(/GitLab/);
  });

  it("reports missing required columns, unknown columns, and duplicate headers", () => {
    expect(() =>
      parseCsvWithContract("name,email\nAsha,a@students.mirai.test\n", STUDENT_IMPORT_CONTRACT),
    ).toThrowError(/Missing required column: roll_no/i);

    expect(() =>
      parseCsvWithContract("roll_no,foo_bar\nDEMO-001,x\n", STUDENT_IMPORT_CONTRACT),
    ).toThrowError(/Unknown column\(s\): foo_bar/i);

    expect(() =>
      parseCsvWithContract("roll_no,roll_no\nDEMO-001,DEMO-001\n", STUDENT_IMPORT_CONTRACT),
    ).toThrowError(/Duplicate column/i);
  });

  it("normalises E.164 and 10-digit Indian mobile numbers and rejects invalid formats", () => {
    expect(normalizeImportPhone("9876543210")).toEqual({ ok: true, value: "+919876543210" });
    expect(normalizeImportPhone("98765-43210")).toEqual({ ok: true, value: "+919876543210" });
    expect(normalizeImportPhone("+44 7911 123456")).toEqual({ ok: true, value: "+447911123456" });
    expect(normalizeImportPhone("1234567890").ok).toBe(false);
    expect(normalizeImportPhone("98765").ok).toBe(false);
    expect(normalizeImportPhone("abc").ok).toBe(false);
  });

  it("validates row-level empty vs __CLEAR__ rules and year bounds", () => {
    const csv = [
      "roll_no,name,email,year,section,phone,track",
      `DEMO-001,,,${CLEAR_TOKEN},${CLEAR_TOKEN},${CLEAR_TOKEN},${CLEAR_TOKEN}`,
      "DEMO-002,A,not-an-email,7,A,12345,Backend",
      "DEMO-003,Valid Name,valid@students.mirai.test,2.5,A,9876543210,Backend",
      "DEMO-004,, , , , , ",
    ].join("\n");

    const parsed = parseCsvWithContract(csv, STUDENT_IMPORT_CONTRACT);
    expect(parsed.rows).toHaveLength(4);

    // Row 1: __CLEAR__ rejected on year (cannot clear required field)
    expect(parsed.rows[0]!.parsed).toBeNull();
    expect(parsed.rows[0]!.errors.some((e) => e.field === "year")).toBe(true);

    // Row 2: short name, bad email, year=7, bad phone
    expect(parsed.rows[1]!.parsed).toBeNull();
    expect(parsed.rows[1]!.errors.map((e) => e.field)).toEqual(
      expect.arrayContaining(["name", "email", "year", "phone"]),
    );

    // Row 3: decimal year rejected
    expect(parsed.rows[2]!.parsed).toBeNull();
    expect(parsed.rows[2]!.errors.some((e) => e.field === "year")).toBe(true);

    // Row 4: all optional cells empty -> empty cells parse cleanly as { kind: "empty" }
    expect(parsed.rows[3]!.parsed).toEqual({
      rollNo: "DEMO-004",
      name: { kind: "empty" },
      email: { kind: "empty" },
      year: { kind: "empty" },
      section: { kind: "empty" },
      phone: { kind: "empty" },
      track: { kind: "empty" },
      handles: {},
    });
  });
});
