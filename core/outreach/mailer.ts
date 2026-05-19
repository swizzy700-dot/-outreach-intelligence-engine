import nodemailer from "nodemailer";

type OutreachProvider = "gmail" | "smtp" | "sendgrid" | "mock";

interface MailerSendInput {
  to: string;
  subject: string;
  body: string;
}

interface MailerSendResult {
  messageId: string | null;
}

interface Mailer {
  provider: string;
  send(input: MailerSendInput): Promise<MailerSendResult>;
}

type ExternalMailSender = (
  input: MailerSendInput,
) => Promise<MailerSendResult>;

interface ProviderMailerOptions {
  sender?: ExternalMailSender;
}

function createMailer(
  provider: OutreachProvider = "mock",
  options: ProviderMailerOptions = {},
): Mailer {
  if (provider === "gmail") {
    return createGmailMailer(options);
  }

  if (provider === "smtp") {
    return createSmtpMailer(options);
  }

  if (provider === "sendgrid") {
    return createSendGridMailer(options);
  }

  return createMockMailer();
}

function createMockMailer(): Mailer {
  return {
    provider: "mock",
    async send(input: MailerSendInput): Promise<MailerSendResult> {
      throw new Error(
        `Mock mailer refused simulated send to ${input.to}. Configure a real provider.`,
      );
    },
  };
}

function createGmailMailer(options: ProviderMailerOptions = {}): Mailer {
  if (options.sender) {
    return createExternalProviderMailer("gmail", options);
  }

  const email = process.env.COMPANY_EMAIL;
  const password = process.env.COMPANY_EMAIL_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "Gmail credentials missing. Set COMPANY_EMAIL and COMPANY_EMAIL_PASSWORD.",
    );
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: email,
      pass: password,
    },
  });

  return {
    provider: "gmail",
    async send(input: MailerSendInput): Promise<MailerSendResult> {
      try {
        const info = await transporter.sendMail({
          from: email,
          to: input.to,
          subject: input.subject,
          text: input.body,
        });

        console.log(`[GMAIL] Email sent to ${input.to}: ${info.messageId}`);
        return {
          messageId: info.messageId || null,
        };
      } catch (error) {
        console.error(`[GMAIL] Failed to send to ${input.to}:`, error);
        throw error;
      }
    },
  };
}

function createSmtpMailer(options: ProviderMailerOptions = {}): Mailer {
  return createExternalProviderMailer("smtp", options);
}

function createSendGridMailer(options: ProviderMailerOptions = {}): Mailer {
  return createExternalProviderMailer("sendgrid", options);
}

function createExternalProviderMailer(
  provider: "gmail" | "smtp" | "sendgrid",
  options: ProviderMailerOptions,
): Mailer {
  return {
    provider,
    async send(input: MailerSendInput): Promise<MailerSendResult> {
      if (!options.sender) {
        throw new Error(`${provider} mailer requires an injected sender.`);
      }

      return options.sender(input);
    },
  };
}

function stableMessageId(email: string, subject: string): string {
  const value = `${email}:${subject}`;
  let hash = 0;

  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }

  return hash.toString(16).padStart(8, "0");
}

export { createMailer, createMockMailer, createSmtpMailer, createSendGridMailer };
