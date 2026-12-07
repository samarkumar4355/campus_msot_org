import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { PracticeQuestionsPreview, PracticeRoadmapsPreview } from "./practice-index-pages";

import { PRACTICE_TRACKS } from "@/lib/practice-catalog";

describe("practice index previews", () => {
  it("shows question-bank discovery without implying questions are published", async () => {
    const { container } = render(<PracticeQuestionsPreview tracks={PRACTICE_TRACKS} />);

    expect(screen.getByRole("heading", { level: 1, name: "Practice questions" })).toBeVisible();
    expect(screen.getByRole("link", { name: /Data Structures/ })).toHaveAttribute(
      "href",
      "/practice/dsa",
    );
    const trackRegion = screen.getByRole("region", {
      name: "Subjects in the question-bank preview",
    });
    expect(trackRegion).toBeVisible();
    const trackCards = trackRegion.querySelectorAll('a[href^="/practice/"]');
    expect(trackCards).toHaveLength(PRACTICE_TRACKS.length);
    for (const [index, card] of trackCards.entries()) {
      expect(card.querySelector("img")).toHaveAttribute("alt", "");
      expect(card.querySelector("img")).toHaveAttribute("loading", index === 0 ? "eager" : "lazy");
    }
    expect(
      screen.getByText(/no questions, answer keys, or attempt tracking are available/i),
    ).toBeVisible();
    await expectNoSeriousAxeViolations(container);
  });

  it("shows planned role roadmaps without invented steps or progress", async () => {
    const { container } = render(<PracticeRoadmapsPreview />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Role-based learning paths" }),
    ).toBeVisible();
    expect(screen.getByText("Frontend developer")).toBeVisible();
    expect(screen.getAllByText("Planned")).toHaveLength(5);
    expect(screen.getByRole("region", { name: "Role paths in planning" })).toBeVisible();
    expect(
      screen.getByText(/no step-by-step plans or progress tracking are published/i),
    ).toBeVisible();
    await expectNoSeriousAxeViolations(container);
  });
});
