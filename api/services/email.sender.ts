import nodemailer from "nodemailer";
import { logger } from "./logger.service";

export type EmailPayload = {
  to: string;
  subject: string;
  body: string;
};

export type EmailProvider = "gmail" | "smtp" | "sendgrid" | "mock";

type SendResult = { success: true; messageId: string } | { success: false; error: string };

interface EmailTransporter {
  provider: EmailProvider;
  send(payload: EmailPayload): Promise<SendResult>;
}

// ============================================
// LAZY INITIALIZATION - Only creates when needed
// ============================================
let transporter: EmailTransporter | null = null;
let initError: string | null = null;

function getTransporter(): EmailTransporter | null {
  if (transporter) return transporter;
  if (initError) return null;

  const provider = (process.env.EMAIL_PROVIDER as EmailProvider) || "gmail";

  try {
    switch (provider) {
      case "gmail":
        transporter = createGmailTransporter();
        break;
      case "smtp":
        transporter = createSmtpTransporter();
        break;
      case "sendgrid":
        transporter = createSendgridTransporter();
        break;
      case "mock":
      default:
        transporter = createMockTransporter();
        break;
    }

    logger.info(`[EMAIL] Initialized with provider: ${transporter.provider}`);
    return transporter;
  } catch (err: any) {
    initError = err.message;
    logger.error(`[EMAIL] Failed to initialize: ${err.message}`);
    return null;
  }
}

// ============================================
// PROVIDER IMPLEMENTATIONS
// ============================================

function createGmailTransporter(): EmailTransporter {
  const user = process.env.COMPANY_EMAIL;
  const pass = process.env.COMPANY_EMAIL_PASSWORD;

  if (!user || !pass) {
    throw new Error(
      "Gmail credentials missing. Set COMPANY_EMAIL and COMPANY_EMAIL_PASSWORD in .env " +
      "or switch to EMAIL_PROVIDER=mock for development."
    );
  }

  const nodemailerTransporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });

  return {
    provider: "gmail",
    async send(payload: EmailPayload): Promise<SendResult> {
      try {
        const result = await nodemailerTransporter.sendMail({
          from: `"Outreach System" <${user}>`,
          to: payload.to,
          subject: payload.subject,
          text: payload.body,
        });
        return { success: true, messageId: result.messageId || "unknown" };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },
  };
}

function createSmtpTransporter(): EmailTransporter {
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    throw new Error(
      "SMTP configuration incomplete. Set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS " +
      "or switch to EMAIL_PROVIDER=mock for development."
    );
  }

  const nodemailerTransporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  return {
    provider: "smtp",
    async send(payload: EmailPayload): Promise<SendResult> {
      try {
        const result = await nodemailerTransporter.sendMail({
          from: `"Outreach System" <${user}>`,
          to: payload.to,
          subject: payload.subject,
          text: payload.body,
        });
        return { success: true, messageId: result.messageId || "unknown" };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },
  };
}

function createSendgridTransporter(): EmailTransporter {
  const apiKey = process.env.SENDGRID_API_KEY;

  if (!apiKey) {
    throw new Error(
      "SendGrid API key missing. Set SENDGRID_API_KEY " +
      "or switch to EMAIL_PROVIDER=mock for development."
    );
  }

  // Note: Real SendGrid implementation would use @sendgrid/mail package
  // This is a placeholder that shows the pattern
  return {
    provider: "sendgrid",
    async send(payload: EmailPayload): Promise<SendResult> {
      logger.info(`[EMAIL-SENDGRID] Would send to: ${payload.to}`);
      // TODO: Implement actual SendGrid API call
      // await sgMail.send({...})
      return {
        success: true,
        messageId: `sendgrid-mock-${Date.now()}`,
      };
    },
  };
}

function createMockTransporter(): EmailTransporter {
  logger.info("[EMAIL] Using MOCK mode - emails will be logged but NOT sent");

  return {
    provider: "mock",
    async send(payload: EmailPayload): Promise<SendResult> {
      logger.info(`[EMAIL-MOCK] To: ${payload.to}`);
      logger.info(`[EMAIL-MOCK] Subject: ${payload.subject}`);
      logger.info(`[EMAIL-MOCK] Body: ${payload.body.substring(0, 100)}...`);
      return {
        success: true,
        messageId: `mock-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      };
    },
  };
}

// ============================================
// PUBLIC API
// ============================================

export async function sendEmail(payload: EmailPayload): Promise<SendResult> {
  const transport = getTransporter();

  if (!transport) {
    const error = initError || "Email transporter not initialized";
    logger.error(`[EMAIL] Cannot send: ${error}`);
    return { success: false, error };
  }

  return transport.send(payload);
}

export function getEmailStatus(): {
  provider: EmailProvider | null;
  initialized: boolean;
  error: string | null;
} {
  const transport = getTransporter();
  return {
    provider: transport?.provider || null,
    initialized: !!transport,
    error: initError,
  };
}