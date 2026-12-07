import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { EXTERNAL_LINK_REL, SafeExternalLink } from "./safe-external-link";

describe("SafeExternalLink", () => {
  it("renders https links in a new tab with safe rel, showing the hostname", async () => {
    const { container } = render(
      <SafeExternalLink href="https://github.com/msot-demo-001">GitHub profile</SafeExternalLink>,
    );
    const link = screen.getByRole("link", {
      name: "GitHub profile (github.com) (opens in a new tab)",
    });
    expect(link).toHaveAttribute("href", "https://github.com/msot-demo-001");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow ugc");
    expect(EXTERNAL_LINK_REL).toBe("noopener noreferrer nofollow ugc");
    await expectNoSeriousAxeViolations(container);
  });

  it("uses the hostname as the text when no children are given", () => {
    render(<SafeExternalLink href="https://codeforces.com/profile/msot-demo-001" />);
    expect(screen.getByRole("link")).toHaveTextContent(/^codeforces\.com/);
  });

  it.each([
    "javascript:alert(document.cookie)",
    " JAVASCRIPT:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://example.com",
    "https://user:secret@example.com/",
    "https://user@example.com/",
    "//evil.example",
    "vbscript:msgbox",
    "",
    null,
    undefined,
    `https://example.com/${"a".repeat(2100)}`,
  ])("refuses %j: no anchor is rendered", (href) => {
    const { container } = render(<SafeExternalLink href={href}>Click me</SafeExternalLink>);
    expect(container.querySelector("a")).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the fallback as plain text with the refusal reason", () => {
    const { container } = render(
      <SafeExternalLink
        href="javascript:alert(1)"
        fallback="Link hidden: not a secure https link"
      />,
    );
    expect(container.querySelector("a")).toBeNull();
    const span = screen.getByText("Link hidden: not a secure https link");
    expect(span).toHaveAttribute("data-link-refused", "not_https");
  });
});
