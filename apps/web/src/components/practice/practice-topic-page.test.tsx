import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { PracticeTopicPreview } from "./practice-topic-page";

import { getPracticeTopic } from "@/lib/practice-catalog";

describe("practice topic preview", () => {
  it("shows the topic and a path back to its track without claiming lessons are live", async () => {
    const result = getPracticeTopic("dsa", "arrays-and-strings");
    if (!result) throw new Error("Expected the DSA arrays topic to be present in the catalogue.");

    const { container } = render(
      <PracticeTopicPreview track={result.track} topic={result.topic} />,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Arrays and strings" })).toBeVisible();
    expect(screen.getByRole("link", { name: result.track.title })).toHaveAttribute(
      "href",
      "/practice/dsa",
    );
    expect(screen.getByRole("region", { name: "Planned lesson structure" })).toBeVisible();
    expect(screen.getAllByText("Not published")).toHaveLength(3);
    expect(
      screen.getByText(/lesson content, examples, and practice questions are not published yet/i),
    ).toBeVisible();
    await expectNoSeriousAxeViolations(container);
  });
});
