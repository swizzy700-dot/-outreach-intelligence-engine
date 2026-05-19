import {
  hasSuccessfulOutreachLog,
  logOutreachActivity,
} from "./logger";
import { createMailer } from "./mailer";
import {
  createOutreachRateLimiter,
  OutreachRateLimiter,
} from "./rateLimiter";
import { validateBusinessEmailForWebsite } from "../lead-validation";
import { shapeInsight } from "../generation/insightShaper";

type OutreachStatus = "sent" | "failed" | "queued";
type OutreachProvider = "gmail" | "smtp" | "sendgrid" | "mock";

interface OutreachResult {
  email: string;
  status: OutreachStatus;
  timestamp: string;
  provider: string;
  messageId: string | null;
}

interface OutreachInput {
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

interface OutreachExecutionOptions {
  mailer?: Mailer;
  provider?: OutreachProvider;
  overrideLowScore?: boolean;
  queueOnly?: boolean;
  preventDuplicates?: boolean;
  rateLimit?: RateLimitOptions;
  logFilePath?: string;
}

interface BatchOutreachOptions extends OutreachExecutionOptions {
  batchSize?: number;
}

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

interface RateLimitOptions {
  maxPerMinute?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
}

const MINIMUM_CONTACT_SCORE = 40;

async function executeOutreach(
  input: OutreachInput,
  options: OutreachExecutionOptions = {},
): Promise<OutreachResult> {
  const mailer = options.mailer ?? createMailer(options.provider ?? "gmail");
  const timestamp = new Date().toISOString();
  const email = input.contact.email ?? "";
  const url = input.contact.url;
  const logFilePath = options.logFilePath;

  if (!isValidEmailForWebsite(email, url)) {
    return finalizeOutreachResult(
      {
        email,
        status: "failed",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "invalid email",
      logFilePath,
    );
  }

  if (!options.overrideLowScore && input.leadScore.score < MINIMUM_CONTACT_SCORE) {
    return finalizeOutreachResult(
      {
        email,
        status: "failed",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "lead score below contact threshold",
      logFilePath,
    );
  }

  if (
    options.preventDuplicates !== false &&
    (await hasSuccessfulOutreachLog(email, url, logFilePath))
  ) {
    return finalizeOutreachResult(
      {
        email,
        status: "queued",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "duplicate send prevented",
      logFilePath,
    );
  }

  if (options.queueOnly) {
    return finalizeOutreachResult(
      {
        email,
        status: "queued",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "queued without sending",
      logFilePath,
    );
  }

  const rateLimiter = createOutreachRateLimiter(options.rateLimit);

  return sendWithControls(input, mailer, rateLimiter, logFilePath);
}

async function executeOutreachBatch(
  inputs: readonly OutreachInput[],
  options: BatchOutreachOptions = {},
): Promise<OutreachResult[]> {
  const mailer = options.mailer ?? createMailer(options.provider ?? "gmail");
  const rateLimiter = createOutreachRateLimiter(options.rateLimit);
  const batchSize = Math.max(1, options.batchSize ?? inputs.length);
  const results: OutreachResult[] = [];
  const seenBatchKeys = new Set<string>();

  for (let startIndex = 0; startIndex < inputs.length; startIndex += batchSize) {
    const batch = inputs.slice(startIndex, startIndex + batchSize);

    for (const input of batch) {
      const email = input.contact.email ?? "";
      const batchKey = `${input.contact.url.trim().toLowerCase()}:${email
        .trim()
        .toLowerCase()}`;

      if (seenBatchKeys.has(batchKey)) {
        results.push(
          await finalizeOutreachResult(
            {
              email,
              status: "queued",
              timestamp: new Date().toISOString(),
              provider: mailer.provider,
              messageId: null,
            },
            input,
            mailer,
            "duplicate send prevented within batch",
            options.logFilePath,
          ),
        );
        continue;
      }

      seenBatchKeys.add(batchKey);
      results.push(
        await executeOutreachWithSharedControls(
          input,
          options,
          mailer,
          rateLimiter,
        ),
      );
    }
  }

  return results;
}

async function executeOutreachWithSharedControls(
  input: OutreachInput,
  options: BatchOutreachOptions,
  mailer: Mailer,
  rateLimiter: InstanceType<typeof OutreachRateLimiter>,
): Promise<OutreachResult> {
  const timestamp = new Date().toISOString();
  const email = input.contact.email ?? "";

  if (!isValidEmailForWebsite(email, input.contact.url)) {
    return finalizeOutreachResult(
      {
        email,
        status: "failed",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "invalid email",
      options.logFilePath,
    );
  }

  if (!options.overrideLowScore && input.leadScore.score < MINIMUM_CONTACT_SCORE) {
    return finalizeOutreachResult(
      {
        email,
        status: "failed",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "lead score below contact threshold",
      options.logFilePath,
    );
  }

  if (
    options.preventDuplicates !== false &&
    (await hasSuccessfulOutreachLog(email, input.contact.url, options.logFilePath))
  ) {
    return finalizeOutreachResult(
      {
        email,
        status: "queued",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "duplicate send prevented",
      options.logFilePath,
    );
  }

  if (options.queueOnly) {
    return finalizeOutreachResult(
      {
        email,
        status: "queued",
        timestamp,
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      "queued without sending",
      options.logFilePath,
    );
  }

  return sendWithControls(input, mailer, rateLimiter, options.logFilePath);
}

async function sendWithControls(
  input: OutreachInput,
  mailer: Mailer,
  rateLimiter: { waitForTurn(): Promise<void> },
  logFilePath: string | undefined,
): Promise<OutreachResult> {
  const email = input.contact.email ?? "";

  try {
    // STEP 1: Wait for rate limiter
    await rateLimiter.waitForTurn();

    // STEP 2: Generate polished outreach content
    const insight = shapeInsight({
  url: input.contact.url,
  performanceScore: input.leadScore.score,
  seoScore: input.leadScore.score,
  uxScore: input.leadScore.score,
  issues: [
    "Website structure and messaging clarity",
    "SEO visibility opportunities",
    "Conversion optimisation potential",
  ],
  opportunities: [
    "Improve search visibility",
    "Increase conversion rate",
  ],
  businessImpactSummary:
    "This is a light, friendly observation aimed at helping improve online presence rather than a technical audit.",
});

    // STEP 3: Build final email body
    const refinedBody = [
      insight.intro,
      "",
      insight.body,
      "",
      insight.cta,
    ].join("\n");

    // STEP 4: Send email
    const sendResult = await mailer.send({
      to: email,
      subject: insight.subject || input.message.subject,
      body: refinedBody,
    });

    // STEP 5: Return success result
    return finalizeOutreachResult(
      {
        email,
        status: "sent",
        timestamp: new Date().toISOString(),
        provider: mailer.provider,
        messageId: sendResult.messageId,
      },
      input,
      mailer,
      undefined,
      logFilePath,
    );
  } catch (error) {
    // STEP 6: Return failure result
    return finalizeOutreachResult(
      {
        email,
        status: "failed",
        timestamp: new Date().toISOString(),
        provider: mailer.provider,
        messageId: null,
      },
      input,
      mailer,
      error instanceof Error ? error.message : "unknown send failure",
      logFilePath,
    );
  }
}

async function finalizeOutreachResult(
  result: OutreachResult,
  input: OutreachInput,
  mailer: Mailer,
  reason: string | undefined,
  logFilePath: string | undefined,
): Promise<OutreachResult> {
  await logOutreachActivity(
    {
      url: input.contact.url,
      email: result.email,
      timestamp: result.timestamp,
      status: result.status,
      score: input.leadScore.score,
      provider: mailer.provider,
      messageId: result.messageId,
      ...(reason ? { reason } : {}),
    },
    logFilePath,
  );

  return result;
}

function isValidEmailForWebsite(email: string, websiteUrl: string): boolean {
  return validateBusinessEmailForWebsite(email, websiteUrl).valid;
}

export { executeOutreach, executeOutreachBatch };
