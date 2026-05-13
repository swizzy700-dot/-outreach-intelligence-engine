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
      return {
        messageId: `mock_${stableMessageId(input.to, input.subject)}`,
      };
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
  provider: "smtp" | "sendgrid",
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
