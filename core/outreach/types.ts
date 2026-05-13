export type OutreachStatus = "sent" | "failed" | "queued";
export type OutreachProvider = "gmail" | "smtp" | "sendgrid" | "mock";

export interface OutreachResult {
  email: string;
  status: OutreachStatus;
  timestamp: string;
  provider: string;
  messageId: string | null;
}

export interface OutreachInput {
  message: {
    subject: string;
    body: string;
    tone: "soft" | "neutral" | "urgent";
  };
  contact: {
    email: string | null;
    url: string;
  };
  leadScore: {
    score: number;
    tier: "low" | "medium" | "high";
  };
}

export interface OutreachExecutionOptions {
  mailer?: Mailer;
  provider?: OutreachProvider;
  overrideLowScore?: boolean;
  queueOnly?: boolean;
  preventDuplicates?: boolean;
  rateLimit?: RateLimitOptions;
  logFilePath?: string;
}

export interface BatchOutreachOptions extends OutreachExecutionOptions {
  batchSize?: number;
}

export interface MailerSendInput {
  to: string;
  subject: string;
  body: string;
}

export interface MailerSendResult {
  messageId: string | null;
}

export interface Mailer {
  provider: string;
  send(input: MailerSendInput): Promise<MailerSendResult>;
}

export interface RateLimitOptions {
  maxPerMinute?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
}

export interface OutreachLogEntry {
  url: string;
  email: string;
  timestamp: string;
  status: OutreachStatus;
  score: number;
  provider: string;
  messageId: string | null;
  reason?: string;
}
