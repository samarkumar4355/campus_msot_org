import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EventTimeRange } from "./event-time";

describe("EventTimeRange", () => {
  it("renders IST and browser-local times without throwing", () => {
    render(
      <EventTimeRange
        startsAt={new Date("2028-03-15T10:30:00.000Z")}
        endsAt={new Date("2028-03-15T12:00:00.000Z")}
      />,
    );
    expect(screen.getByText("IST:")).toBeInTheDocument();
    expect(screen.getByText(/4:00 pm IST/)).toBeInTheDocument();
    expect(screen.getByTestId("event-local-time")).toHaveTextContent(/Local:/);
  });
});
