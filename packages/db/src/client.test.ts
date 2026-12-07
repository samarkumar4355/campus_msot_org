import { expect, it, vi } from "vitest";

import { createPool } from "./client";

it("records idle-pool error codes without logging SQL parameters, addresses or credentials", async () => {
  const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const pool = createPool("postgres://localhost/campus_msot_test");
  try {
    pool.emit(
      "error",
      Object.assign(
        new Error(
          "DEMO PRIVATE NAME demoprivate@students.mirai.test password=DEMO-PRIVATE-PASSWORD 203.0.113.9",
        ),
        { code: "ECONNRESET" },
      ),
    );
    expect(output).toHaveBeenCalledWith("[db] idle client error", { code: "ECONNRESET" });
    expect(JSON.stringify(output.mock.calls)).not.toMatch(
      /demoprivate|DEMO PRIVATE|PASSWORD|203\.0\.113/,
    );
  } finally {
    output.mockRestore();
    await pool.end();
  }
});
