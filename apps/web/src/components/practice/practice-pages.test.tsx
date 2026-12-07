import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { PracticeHub, PracticeTrackPreview } from "./practice-pages";

import { getPracticeTrack, PRACTICE_TRACKS } from "@/lib/practice-catalog";

describe("practice pages", () => {
  it("shows track links and clearly identifies the hub as a preview", async () => {
    const { container } = render(<PracticeHub tracks={PRACTICE_TRACKS} />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Prepare to explain your thinking, not just your answer.",
      }),
    ).toBeVisible();
    expect(screen.getByText("6 planned tracks")).toBeVisible();
    expect(screen.getByText("18 topic outlines")).toBeVisible();
    expect(screen.getByRole("region", { name: "How the curriculum is designed" })).toBeVisible();
    expect(screen.getByRole("link", { name: /Browse the tracks/ })).toHaveAttribute(
      "href",
      "#practice-tracks",
    );
    expect(screen.getByRole("link", { name: /System Design/ })).toHaveAttribute(
      "href",
      "/practice/system-design",
    );
    expect(screen.getByRole("link", { name: /Question bank/ })).toHaveAttribute(
      "href",
      "/practice/questions",
    );
    expect(screen.getByRole("link", { name: /Role roadmaps/ })).toHaveAttribute(
      "href",
      "/practice/roadmaps",
    );
    const trackCards = screen
      .getByRole("region", { name: "Choose a track" })
      .querySelectorAll('a[href^="/practice/"]');
    expect(trackCards).toHaveLength(PRACTICE_TRACKS.length);
    for (const card of trackCards) {
      expect(card.querySelector("img")).toHaveAttribute("alt", "");
      expect(card.querySelector("img")).toHaveAttribute("loading", "lazy");
    }
    expect(
      screen.getByText(/original lessons and practice material are still being prepared/i),
    ).toBeVisible();
    await expectNoSeriousAxeViolations(container);
  });

  it("shows a track outline and a return path without claiming lessons are live", async () => {
    const track = getPracticeTrack("dsa");
    if (!track) throw new Error("Expected the DSA track to be present in the practice catalogue.");

    const { container } = render(<PracticeTrackPreview track={track} />);

    expect(screen.getByRole("heading", { level: 1, name: track.title })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
    expect(screen.getByRole("link", { name: /Arrays and strings/ })).toHaveAttribute(
      "href",
      "/practice/dsa/arrays-and-strings",
    );
    expect(screen.getByRole("region", { name: "Track topic outlines" })).toBeVisible();
    expect(screen.getByText("3 topic outlines")).toBeVisible();
    expect(
      screen.getByText(/lessons, practice questions, and progress tools are not published/i),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Practice" })).toHaveAttribute("href", "/practice");
    await expectNoSeriousAxeViolations(container);
  });
});
