import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_SCORING_CONFIG_V1, type ScoringConfigVersionRow } from "@campus-msot/core/scoring";

import { ReadinessConfigEditor } from "./readiness-config-editor";

import { activateScoringConfig, saveScoringConfigDraft } from "@/lib/readiness-config-actions";

vi.mock("@/lib/readiness-config-actions", () => ({
  activateScoringConfig: vi.fn(),
  duplicateScoringConfig: vi.fn(),
  previewScoringDraft: vi.fn(),
  requestFullScoringPreview: vi.fn(),
  getScoringPreviewJob: vi.fn(),
  saveScoringConfigDraft: vi.fn(),
}));

const draft: ScoringConfigVersionRow = {
  id: "00000000-0000-4000-8000-000000000002",
  version: 2,
  status: "draft",
  config: DEFAULT_SCORING_CONFIG_V1,
  note: null,
  createdBy: null,
  activatedBy: null,
  activatedAt: null,
  createdAt: new Date("2026-12-01"),
};

describe("ReadinessConfigEditor", () => {
  it("saves the edited weights before activating the draft", async () => {
    const save = vi.mocked(saveScoringConfigDraft);
    const activate = vi.mocked(activateScoringConfig);
    save.mockResolvedValue({ ok: true, data: { before: {}, after: {} } });
    activate.mockResolvedValue({ ok: false, message: "Activation stopped", reauth: false });
    render(<ReadinessConfigEditor versions={[draft]} />);
    fireEvent.change(screen.getByLabelText("academics"), { target: { value: "14" } });
    fireEvent.change(screen.getByLabelText("dsa"), { target: { value: "36" } });
    fireEvent.click(screen.getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      id: draft.id,
      config: { weights: { academics: 14, dsa: 36 } },
    });
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(activate.mock.invocationCallOrder[0]!);
  });
  it("AC-RDY-04 blocks saving and activation when weights do not total 100", () => {
    render(<ReadinessConfigEditor versions={[draft]} />);
    expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled();
    const weight = screen.getByLabelText("academics");
    fireEvent.change(weight, { target: { value: "14" } });
    expect(screen.getByTestId("weight-total")).toHaveTextContent("94");
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Activate" })).toBeDisabled();
  });
});
