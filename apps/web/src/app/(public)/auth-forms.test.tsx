import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { ActivateRequestForm } from "./activate/activate-request-form";
import { ActivateVerifyForm } from "./activate/verify/activate-verify-form";
import { ForgotPasswordForm } from "./forgot-password/forgot-password-form";
import { LoginForm } from "./login/login-form";
import { MfaSetupForm } from "./mfa/setup/mfa-setup-form";
import { MfaVerifyForm } from "./mfa/verify/mfa-verify-form";
import { ReauthForm } from "./reauth/reauth-form";
import { ResetPasswordForm } from "./reset-password/reset-password-form";
import { SetPasswordForm } from "./set-password/set-password-form";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/activation-actions", () => ({
  requestActivationFormAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  verifyActivationFormAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
}));

vi.mock("@/lib/auth-actions", () => ({
  loginAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  logoutAction: vi.fn(() => Promise.resolve()),
  forgotPasswordAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  resetPasswordAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  setPasswordAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  enableTotpAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  verifyTotpSetupAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  verifyMfaLoginAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
  reauthAction: vi.fn(() => Promise.resolve({ status: "idle" as const })),
}));

describe("auth forms", () => {
  it("LoginForm renders accessible Email, Password, hidden next, and forgot/activate links", async () => {
    const { container } = render(<LoginForm nextPath="/app" />);
    expect(screen.getByLabelText(/Email/)).toHaveAttribute("type", "email");
    expect(screen.getByLabelText(/Password/)).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
    expect(screen.getByRole("link", { name: "Activate student account" })).toHaveAttribute(
      "href",
      "/activate",
    );
    expect(container.querySelector('input[name="next"]')).toHaveAttribute("value", "/app");
    await expectNoSeriousAxeViolations(container);
  });

  it("ActivateRequestForm renders accessible Official email and submit button", async () => {
    const { container } = render(<ActivateRequestForm />);
    expect(screen.getByLabelText(/Official email/)).toHaveAttribute("type", "email");
    expect(screen.getByRole("button", { name: "Send activation link" })).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("ActivateVerifyForm renders accessible Roll number, Password, Confirm password, and hidden token", async () => {
    const { container } = render(<ActivateVerifyForm token="act-tok-123" />);
    expect(screen.getByLabelText(/Roll number/)).toHaveAttribute("type", "text");
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute("type", "password");
    expect(screen.getByLabelText(/^Confirm password/)).toHaveAttribute("type", "password");
    expect(container.querySelector('input[name="token"]')).toHaveAttribute("value", "act-tok-123");
    expect(screen.getByRole("button", { name: "Activate account" })).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("ForgotPasswordForm renders accessible Email and submit button", async () => {
    const { container } = render(<ForgotPasswordForm />);
    expect(screen.getByLabelText(/Email/)).toHaveAttribute("type", "email");
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("ResetPasswordForm renders accessible password inputs and hidden token", async () => {
    const { container } = render(<ResetPasswordForm token="tok-123" />);
    expect(screen.getByLabelText(/^New password/)).toHaveAttribute("type", "password");
    expect(screen.getByLabelText(/^Confirm new password/)).toHaveAttribute("type", "password");
    expect(container.querySelector('input[name="token"]')).toHaveAttribute("value", "tok-123");
    expect(screen.getByRole("button", { name: "Reset password" })).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("SetPasswordForm renders accessible password inputs and hidden token", async () => {
    const { container } = render(<SetPasswordForm token="set-tok-123" />);
    expect(screen.getByLabelText(/^New password/)).toHaveAttribute("type", "password");
    expect(screen.getByLabelText(/^Confirm password/)).toHaveAttribute("type", "password");
    expect(container.querySelector('input[name="token"]')).toHaveAttribute("value", "set-tok-123");
    expect(screen.getByRole("button", { name: "Set password" })).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("MfaSetupForm renders accessible password confirmation step", async () => {
    const { container } = render(<MfaSetupForm />);
    expect(screen.getByLabelText(/Current password/)).toHaveAttribute("type", "password");
    expect(
      screen.getByRole("button", { name: "Continue to authenticator setup" }),
    ).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("MfaVerifyForm toggles between authenticator code and backup code", async () => {
    const { container } = render(<MfaVerifyForm nextPath="/admin" />);
    expect(container.querySelector('input[name="next"]')).toHaveAttribute("value", "/admin");
    expect(screen.getByLabelText(/6-digit authenticator code/)).toHaveAttribute(
      "inputmode",
      "numeric",
    );
    await expectNoSeriousAxeViolations(container);

    fireEvent.click(screen.getByLabelText("Recovery backup code"));
    expect(
      screen.getByLabelText(/Recovery backup code/, { selector: 'input[type="text"]' }),
    ).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("ReauthForm supports password and TOTP when TOTP is enabled, and password-only otherwise", async () => {
    const { container, rerender } = render(<ReauthForm nextPath="/admin" hasTotp={true} />);
    expect(container.querySelector('input[name="next"]')).toHaveAttribute("value", "/admin");
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute("type", "password");
    await expectNoSeriousAxeViolations(container);

    fireEvent.click(screen.getByLabelText("Authenticator code (6 digits)"));
    expect(screen.getByLabelText(/6-digit authenticator code/)).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);

    rerender(<ReauthForm nextPath="/settings" hasTotp={false} />);
    expect(container.querySelector('input[type="hidden"][name="method"]')).toHaveAttribute(
      "value",
      "password",
    );
    await expectNoSeriousAxeViolations(container);
  });
});
