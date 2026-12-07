import nodemailer, {
  type SendMailOptions,
  type SentMessageInfo,
  type Transporter,
} from "nodemailer";
import { describe, expect, it } from "vitest";

import { loadServerEnv } from "@campus-msot/config/env";

import { createLogger } from "../log";
import {
  createMailer,
  MailConfigError,
  MailDeliveryError,
  passwordResetNotificationTemplate,
  passwordResetTemplate,
  resolveMailConfig,
  sendMail,
  sendPasswordResetEmail,
  sendPasswordResetNotificationEmail,
  sendStudentActivationEmail,
  studentActivationTemplate,
} from "./index";

function captureLogger() {
  const lines: Record<string, unknown>[] = [];
  const destination = {
    write(chunk: string) {
      lines.push(JSON.parse(chunk) as Record<string, unknown>);
    },
  };
  return { logger: createLogger({ name: "mail-test", level: "info", destination }), lines };
}

describe("resolveMailConfig", () => {
  it("falls back to Mailpit defaults in development and test", () => {
    const config = resolveMailConfig(loadServerEnv({}));
    expect(config).toEqual({
      host: "localhost",
      port: 1025,
      secure: false,
      from: "Campus MSOT <no-reply@mirai.test>",
    });
  });

  it("reads explicit SMTP_* and MAIL_FROM and enables TLS on port 465", () => {
    const config = resolveMailConfig(
      loadServerEnv({
        NODE_ENV: "production",
        APP_BASE_URL: "https://campus.example.test",
        DATABASE_URL: "postgres://a:b@db.example.test:5432/msot",
        DATABASE_URL_MIGRATOR: "postgres://o:b@db.example.test:5432/msot",
        BETTER_AUTH_SECRET: "x".repeat(32),
        GITHUB_OAUTH_CLIENT_ID: "DEMO-local-only",
        GITHUB_OAUTH_CLIENT_SECRET: "DEMO-local-only",
        GITHUB_SYNC_TOKEN: "DEMO-local-only",
        SENTRY_DSN: "https://public@sentry.example.test/1",
        SENTRY_RELEASE: "DEMO-test",
        SMTP_HOST: "smtp.example.test",
        SMTP_PORT: "465",
        SMTP_USER: "postmaster",
        SMTP_PASSWORD: "super-secret-smtp-password",
        MAIL_FROM: "Campus MSOT <no-reply@example.test>",
      }),
    );
    expect(config).toEqual({
      host: "smtp.example.test",
      port: 465,
      secure: true,
      auth: { user: "postmaster", pass: "super-secret-smtp-password" },
      from: "Campus MSOT <no-reply@example.test>",
    });
  });

  it("requires SMTP_HOST, SMTP_PORT, and MAIL_FROM in production", () => {
    const env = { ...loadServerEnv({}), NODE_ENV: "production" as const };
    expect(() => resolveMailConfig(env)).toThrow(MailConfigError);
  });

  it("rejects partial SMTP auth credentials without echoing values", () => {
    const env = loadServerEnv({ SMTP_USER: "only-user-set" });
    try {
      resolveMailConfig(env);
    } catch (error) {
      expect(error).toBeInstanceOf(MailConfigError);
      expect(String(error)).not.toContain("only-user-set");
      return;
    }
    throw new Error("expected MailConfigError");
  });
});

describe("email templates", () => {
  it("renders escaped HTML and plain text for password reset", () => {
    const tpl = passwordResetTemplate({
      recipientName: '<script>alert("x")</script>',
      resetUrl: "https://campus.example.test/reset-password?token=tok_123&a=1",
      expiresInMinutes: 30,
    });
    expect(tpl.subject).toBe("Reset your Campus MSOT password");
    expect(tpl.text).toContain("https://campus.example.test/reset-password?token=tok_123&a=1");
    expect(tpl.text).toContain("30 minutes");
    expect(tpl.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(tpl.html).toContain(
      'href="https://campus.example.test/reset-password?token=tok_123&amp;a=1"',
    );
    expect(tpl.html).not.toContain("<script>");
  });

  it("renders escaped HTML and plain text for reset notification", () => {
    const tpl = passwordResetNotificationTemplate({
      recipientName: "Asha",
      resetAt: new Date("2026-11-27T04:00:00.000Z"),
    });
    expect(tpl.subject).toBe("Your Campus MSOT password was changed");
    expect(tpl.text).toContain("All active sessions have been signed out");
    expect(tpl.text).toContain("IST");
    expect(tpl.html).toContain("Hi Asha,");
  });

  it("renders escaped HTML and plain text for student activation", () => {
    const tpl = studentActivationTemplate({
      recipientName: "Asha <Student>",
      activationUrl: "https://campus.example.test/activate/verify?token=act_123&x=1",
      expiresInMinutes: 30,
    });
    expect(tpl.subject).toBe("Activate your Campus MSOT student account");
    expect(tpl.text).toContain("https://campus.example.test/activate/verify?token=act_123&x=1");
    expect(tpl.text).toContain("30 minutes");
    expect(tpl.html).toContain("Hi Asha &lt;Student&gt;,");
    expect(tpl.html).toContain(
      'href="https://campus.example.test/activate/verify?token=act_123&amp;x=1"',
    );
  });
});

describe("sendMail", () => {
  it("delivers plain text + HTML via Nodemailer and logs safely without tokens", async () => {
    const { logger, lines } = captureLogger();
    const captured: Array<{ envelope?: { to?: string[] }; subject?: string }> = [];
    const baseTransport = nodemailer.createTransport({ jsonTransport: true });
    const spyTransport = {
      ...baseTransport,
      async sendMail(mailOptions: SendMailOptions) {
        const info = await baseTransport.sendMail(mailOptions);
        captured.push(JSON.parse(String(info.message)) as { envelope?: { to?: string[] } });
        return {
          ...info,
          accepted: [typeof mailOptions.to === "string" ? mailOptions.to : ""],
        };
      },
    } as unknown as Transporter<SentMessageInfo>;
    const mailer = createMailer({
      transport: spyTransport,
      defaultFrom: "Campus MSOT <no-reply@mirai.test>",
      logger,
    });

    const secretToken = "secret-reset-token-abc123xyz";
    const resetUrl = `http://localhost:3000/reset-password?token=${secretToken}`;
    const result = await sendPasswordResetEmail(mailer, {
      to: "student@students.mirai.test",
      recipientName: "Student One",
      resetUrl,
      expiresInMinutes: 30,
      requestId: "req-42",
    });

    expect(result.messageId).toBeTruthy();
    expect(result.accepted).toContain("student@students.mirai.test");
    expect(captured).toHaveLength(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      event: "mail.sent",
      template: "password_reset",
      recipientDomain: "students.mirai.test",
      messageId: "<[REDACTED]>",
      requestId: "req-42",
    });
    const serializedLogs = JSON.stringify(lines);
    expect(serializedLogs).not.toContain(result.messageId);
    expect(serializedLogs).not.toContain(secretToken);
    expect(serializedLogs).not.toContain("reset-password");
    expect(serializedLogs).not.toContain("student@students.mirai.test");
  });

  it("supports sendMail and sendPasswordResetNotificationEmail directly", async () => {
    const { logger, lines } = captureLogger();
    const capturedMessages: string[] = [];
    const baseTransport = nodemailer.createTransport({ jsonTransport: true });
    const spyTransport = {
      ...baseTransport,
      sendMail: async (mailOptions: SendMailOptions) => {
        const info = await baseTransport.sendMail(mailOptions);
        capturedMessages.push(String(info.message));
        return info;
      },
    } as unknown as Transporter<SentMessageInfo>;

    const mailer = createMailer({
      transport: spyTransport,
      defaultFrom: "Campus MSOT <no-reply@mirai.test>",
      logger,
    });

    await sendPasswordResetNotificationEmail(mailer, {
      to: "user@staff.mirai.test",
      resetAt: new Date("2026-11-27T04:00:00.000Z"),
    });
    await sendStudentActivationEmail(mailer, {
      to: "student@students.mirai.test",
      recipientName: "Student One",
      activationUrl: "http://localhost:3000/activate/verify?token=act-secret",
      expiresInMinutes: 30,
    });
    await sendMail(
      {
        to: "user@staff.mirai.test",
        template: "custom_check",
        subject: "Check",
        text: "plain",
        html: "<p>plain</p>",
      },
      mailer,
    );

    expect(capturedMessages).toHaveLength(3);
    const parsed = JSON.parse(capturedMessages[0]!) as {
      subject: string;
      text: string;
      html: string;
    };
    expect(parsed.subject).toBe("Your Campus MSOT password was changed");
    expect(parsed.text).toContain("All active sessions have been signed out");
    expect(parsed.html).toContain("<p");
    expect(lines.map((l) => l.template)).toEqual([
      "password_reset_notification",
      "student_activation",
      "custom_check",
    ]);
    expect(JSON.stringify(lines)).not.toContain("act-secret");
  });

  it("logs failure metadata without leaking bodies or tokens and wraps transport errors", async () => {
    const { logger, lines } = captureLogger();
    const secretToken = "never-log-this-token-999";
    const failingTransport = {
      sendMail() {
        const err = new Error(`SMTP rejected body containing ${secretToken}`);
        (err as Error & { code: string }).code = "ECONNREFUSED";
        return Promise.reject(err);
      },
    } as unknown as Transporter<SentMessageInfo>;

    const mailer = createMailer({
      transport: failingTransport,
      defaultFrom: "Campus MSOT <no-reply@mirai.test>",
      logger,
    });

    await expect(
      sendPasswordResetEmail(mailer, {
        to: "victim@students.mirai.test",
        resetUrl: `http://localhost:3000/reset-password?token=${secretToken}`,
        expiresInMinutes: 30,
      }),
    ).rejects.toThrow(MailDeliveryError);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      event: "mail.failed",
      template: "password_reset",
      recipientDomain: "students.mirai.test",
      errorName: "Error",
      errorCode: "ECONNREFUSED",
    });
    expect(JSON.stringify(lines)).not.toContain(secretToken);
  });
});
