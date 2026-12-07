import nodemailer, { type SentMessageInfo, type Transporter } from "nodemailer";

import { loadServerEnv } from "@campus-msot/config/env";

import { createLogger, type Logger } from "../log";
import { resolveMailConfig, type MailTransportConfig } from "./config";
import {
  passwordResetNotificationTemplate,
  passwordResetTemplate,
  staffGrantNoticeTemplate,
  staffInviteTemplate,
  studentActivationTemplate,
  type PasswordResetNotificationTemplateInput,
  type PasswordResetTemplateInput,
  type StaffGrantNoticeTemplateInput,
  type StaffInviteTemplateInput,
  type StudentActivationTemplateInput,
} from "./templates";

export class MailDeliveryError extends Error {
  override name = "MailDeliveryError";
}

export interface SendMailInput {
  to: string;
  template: string;
  subject: string;
  text: string;
  html: string;
  from?: string;
  requestId?: string;
}

export interface SendMailResult {
  messageId: string;
  accepted: string[];
  rejected: string[];
}

export interface Mailer {
  readonly defaultFrom: string;
  sendMail(input: SendMailInput): Promise<SendMailResult>;
}

export interface CreateMailerOptions {
  transport: Transporter<SentMessageInfo>;
  defaultFrom: string;
  logger?: Logger;
}

function recipientDomain(email: string): string {
  const at = email.lastIndexOf("@");
  if (at === -1 || at === email.length - 1) return "unknown";
  return email.slice(at + 1).toLowerCase();
}

function normalizeAddresses(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return values.filter((item): item is string => typeof item === "string");
}

function errorMetadata(error: unknown): { errorName: string; errorCode?: string } {
  if (error instanceof Error) {
    const code =
      "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : undefined;
    return { errorName: error.name, ...(code ? { errorCode: code } : {}) };
  }
  return { errorName: "UnknownError" };
}

/** Create a Nodemailer SMTP transport from resolved `SMTP_*` config. */
export function createSmtpTransport(config: MailTransportConfig): Transporter<SentMessageInfo> {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.auth ? { auth: config.auth } : {}),
  });
}

/**
 * Wrap a Nodemailer transport with structured logging that never logs message bodies, URLs, or
 * tokens (only template name, recipient domain, messageId, and error codes).
 */
export function createMailer(options: CreateMailerOptions): Mailer {
  const logger = options.logger ?? createLogger({ name: "mail", level: "info" });

  return {
    defaultFrom: options.defaultFrom,
    async sendMail(input: SendMailInput): Promise<SendMailResult> {
      const to = input.to.trim();
      const from = (input.from ?? options.defaultFrom).trim();
      if (!to || !from || !input.subject.trim()) {
        throw new MailDeliveryError("sendMail requires non-empty to, from, and subject");
      }

      const domain = recipientDomain(to);
      try {
        const info = await options.transport.sendMail({
          from,
          to,
          subject: input.subject,
          text: input.text,
          html: input.html,
        });
        const accepted = normalizeAddresses(info.accepted);
        const rejected = normalizeAddresses(info.rejected);
        logger.info(
          {
            event: "mail.sent",
            template: input.template,
            recipientDomain: domain,
            messageId: info.messageId,
            acceptedCount: accepted.length,
            rejectedCount: rejected.length,
            ...(input.requestId ? { requestId: input.requestId } : {}),
          },
          "email sent",
        );
        return { messageId: info.messageId, accepted, rejected };
      } catch (error) {
        logger.error(
          {
            event: "mail.failed",
            template: input.template,
            recipientDomain: domain,
            ...errorMetadata(error),
            ...(input.requestId ? { requestId: input.requestId } : {}),
          },
          "email delivery failed",
        );
        throw new MailDeliveryError("Failed to deliver email", { cause: error });
      }
    },
  };
}

let runtimeMailer: Mailer | undefined;

/**
 * Process-wide SMTP mailer configured from `SMTP_*` and `MAIL_FROM`. Created lazily on first use
 * so commands that never send email need no mail configuration.
 */
export function getMailer(): Mailer {
  if (!runtimeMailer) {
    const env = loadServerEnv();
    const config = resolveMailConfig(env);
    runtimeMailer = createMailer({
      transport: createSmtpTransport(config),
      defaultFrom: config.from,
      logger: createLogger({ name: "mail", level: env.LOG_LEVEL }),
    });
  }
  return runtimeMailer;
}

export async function sendMail(input: SendMailInput, mailer: Mailer = getMailer()) {
  return mailer.sendMail(input);
}

export async function sendPasswordResetEmail(
  mailer: Mailer,
  params: PasswordResetTemplateInput & { to: string; requestId?: string },
): Promise<SendMailResult> {
  const rendered = passwordResetTemplate(params);
  return mailer.sendMail({
    to: params.to,
    template: "password_reset",
    ...rendered,
    ...(params.requestId ? { requestId: params.requestId } : {}),
  });
}

export async function sendPasswordResetNotificationEmail(
  mailer: Mailer,
  params: PasswordResetNotificationTemplateInput & { to: string; requestId?: string },
): Promise<SendMailResult> {
  const rendered = passwordResetNotificationTemplate(params);
  return mailer.sendMail({
    to: params.to,
    template: "password_reset_notification",
    ...rendered,
    ...(params.requestId ? { requestId: params.requestId } : {}),
  });
}

export async function sendStudentActivationEmail(
  mailer: Mailer,
  params: StudentActivationTemplateInput & { to: string; requestId?: string },
): Promise<SendMailResult> {
  const rendered = studentActivationTemplate(params);
  return mailer.sendMail({
    to: params.to,
    template: "student_activation",
    ...rendered,
    ...(params.requestId ? { requestId: params.requestId } : {}),
  });
}

export async function sendStaffInviteEmail(
  mailer: Mailer,
  params: StaffInviteTemplateInput & { to: string; requestId?: string },
): Promise<SendMailResult> {
  const rendered = staffInviteTemplate(params);
  return mailer.sendMail({
    to: params.to,
    template: "staff_invite",
    ...rendered,
    ...(params.requestId ? { requestId: params.requestId } : {}),
  });
}

export async function sendStaffGrantNoticeEmail(
  mailer: Mailer,
  params: StaffGrantNoticeTemplateInput & { to: string; requestId?: string },
): Promise<SendMailResult> {
  const rendered = staffGrantNoticeTemplate(params);
  return mailer.sendMail({
    to: params.to,
    template: "staff_grant_notice",
    ...rendered,
    ...(params.requestId ? { requestId: params.requestId } : {}),
  });
}
