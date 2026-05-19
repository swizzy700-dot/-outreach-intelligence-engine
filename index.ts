// ===============================
// ENVIRONMENT CONFIGURATION
// ===============================
import "dotenv/config";

// ===============================
// ENGINE LAYER (NEW)
// ===============================
import { config } from "./engine/config";
import { validateConfig } from "./engine/validator";
import { logStartup } from "./engine/logger";
import { generateQueries } from "./engine/queryGenerator";

// ===============================
// EXISTING MODULES
// ===============================
import { analyzeWebsite } from "./core/analysis";
import { discoverContact } from "./core/contact";
import { discoverLeads } from "./core/discovery";
import { inferEmailFromWebsite } from "./core/fallback-leads";
import { generateMessage } from "./core/generation";
import { executeOutreach } from "./core/outreach";
import { scoreLead } from "./core/scoring";

// ===============================
// CONFIG REPLACEMENTS
// ===============================
const TEST_MODE = config.testMode;
const MAX_LEADS_TO_PROCESS = config.maxLeads;
const MIN_LEAD_DELAY_MS = 200;
const MAX_LEAD_DELAY_MS = 500;

// ===============================
// TYPES (UNCHANGED)
// ===============================
interface FetchResponse {
  ok: boolean;
  status: number;
  headers?: {
    get(name: string): string | null;
  };
  text(): Promise<string>;
}

type PipelineFetch = (
  url: string,
  init?: {
    headers?: Record<string, string>;
    redirect?: "follow";
    signal?: AbortSignal;
  },
) => Promise<FetchResponse>;

type ContactDiscoveryResult = Awaited<ReturnType<typeof discoverContact>>;

async function runCampaign(): Promise<void> {
  try {
    // ===============================
    // 🛡 VALIDATE CONFIG
    // ===============================
    validateConfig(config);

    // ===============================
    // 📢 STARTUP LOGGER
    // ===============================
    logStartup(config);

    // ===============================
    // 🔎 QUERY GENERATION
    // ===============================
    const queries = generateQueries(config);

    console.log(`[QUEUE_CONTINUE] generated_queries=${queries.length}`);
    queries.forEach((q: string, i: number) => {
      console.log(`[QUEUE_CONTINUE] query_${i + 1}=${q}`);
    });

    // ===============================
    // 🌐 LEAD DISCOVERY INPUT (CLI OVERRIDE SUPPORT)
    // ===============================
    const inputUrls = process.argv
      .slice(2)
      .filter((value: string) => value.trim());

    let leads;

    if (inputUrls.length > 0) {
      leads = inputUrls
        .slice(0, MAX_LEADS_TO_PROCESS)
        .map((url: string) => ({
          url,
          source: "cli_input",
          industryMatch: true,
          countryMatch: true,
        }));
    } else {
      leads = await discoverLeads({
        country: config.country,
        industries: config.industries,
        limit: config.maxLeads ?? MAX_LEADS_TO_PROCESS,
      });
    }

    console.log("[QUEUE_CONTINUE] campaign_started");
    console.log(`[QUEUE_CONTINUE] discovery_count=${leads.length}`);

    // ===============================
    // ⚙️ TEST FETCH (if used)
    // ===============================
    const testFetch = createTestFetch();

    // ===============================
    // 🔁 PIPELINE LOOP
    // ===============================
    for (const lead of leads) {
      console.log(`[LEAD_FOUND] ${lead.url}`);

      try {
        let contact: ContactDiscoveryResult;

        try {
          contact = await discoverContact(lead.url, {
            ...(TEST_MODE ? { fetcher: testFetch } : {}),
          });
        } catch (error) {
          const reason = error instanceof Error ? error.message : "contact fetch failed";
          contact = buildFallbackContact(lead.url, reason);
        }

        if (!contact.email) {
          contact = {
            ...contact,
            email: inferEmailFromWebsite(contact.url) ?? `info@${getHostname(contact.url).replace(/^www\./, "")}`,
            hasEmail: true,
            isValidLead: true,
          };
          console.log(`[LEAD_FALLBACK_USED] ${contact.url}`);
        }

        const contactEmail =
          contact.email ?? `info@${getHostname(contact.url).replace(/^www\./, "")}`;

        console.log(`[QUEUE_CONTINUE] contact_email=${contactEmail}`);

        const analysis = await analyzeWebsite(contact.url, {
          ...(TEST_MODE ? { fetcher: testFetch } : {}),
        });

        console.log(`[QUEUE_CONTINUE] analysis_ready=${contact.url}`);

        const leadScore = forceContactableLeadScore(scoreLead({
          analysis,
          contact,
        }));

        console.log(`[QUEUE_CONTINUE] score=${leadScore.score}`);

        const message = generateMessage({
          analysis,
          leadScore,
          contact: {
            email: contactEmail,
            url: contact.url,
          },
        });

        const finalMessage =
          message ??
          buildFallbackMessage(contact.url, contactEmail, leadScore.tier);

        console.log(`[EMAIL_CREATED] ${contactEmail}`);

        console.log(`[EMAIL_DISPATCH_ATTEMPT] ${contactEmail}`);
        const outreachResult = await executeOutreach(
          {
            message: finalMessage,
            contact: {
              email: contactEmail,
              url: contact.url,
            },
            leadScore,
          },
          {
            provider: (process.env.EMAIL_PROVIDER as "gmail" | "smtp" | "sendgrid" | undefined) || "gmail",
            overrideLowScore: true,
            preventDuplicates: false,
            rateLimit: {
              maxPerMinute: 5,
            },
          },
        );

        console.log(`[QUEUE_CONTINUE] outreach_status=${outreachResult.status}`);
        console.log(
          outreachResult.status === "sent"
            ? `[EMAIL_SENT_SUCCESS] ${contactEmail}`
            : `[EMAIL_SENT_FAILURE] ${contactEmail}`,
        );
        console.log("[QUEUE_CONTINUE]");

        await delayBetweenLeads();
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "unknown error";
        console.log(`[EMAIL_SENT_FAILURE] ${lead.url} reason=${message}`);
        console.log("[QUEUE_CONTINUE]");
        await delayBetweenLeads();
      }
    }

    console.log("[QUEUE_CONTINUE] batch_finished");
  } catch (error: any) {
    console.error(`[EMAIL_SENT_FAILURE] campaign reason=${error.message}`);
    process.exit(1);
  }
}

async function runContinuousCampaign(): Promise<void> {
  const CYCLE_DELAY_MS = 60000; // 1 minute between batches

  console.log("[QUEUE_CONTINUE] continuous_pipeline_started");
  console.log(`[QUEUE_CONTINUE] cycle_delay_ms=${CYCLE_DELAY_MS}`);

  while (true) {
    try {
      console.log("[QUEUE_CONTINUE] cycle_started");

      await runCampaign();

      console.log(`[QUEUE_CONTINUE] cycle_wait_ms=${CYCLE_DELAY_MS}`);
      await sleep(CYCLE_DELAY_MS);
    } catch (error: any) {
      console.error(`[EMAIL_SENT_FAILURE] cycle reason=${error.message}`);
      console.log(`[QUEUE_CONTINUE] cycle_retry_ms=${CYCLE_DELAY_MS}`);
      await sleep(CYCLE_DELAY_MS);
    }
  }
}

// ===============================
// EXISTING HELPERS (UNCHANGED)
// ===============================
function buildFallbackContact(
  url: string,
  rejectionReason: string,
): ContactDiscoveryResult {
  const normalizedUrl = normalizeWebsiteInput(url);
  const email = inferEmailFromWebsite(normalizedUrl);

  return {
    url: normalizedUrl,
    hasEmail: Boolean(email),
    email,
    contactPageFound: false,
    emailSource: "unknown",
    isValidLead: true,
    rejectionReason,
  };
}

function forceContactableLeadScore(
  leadScore: ReturnType<typeof scoreLead>,
): ReturnType<typeof scoreLead> {
  if (leadScore.shouldContact) {
    return leadScore;
  }

  return {
    ...leadScore,
    score: Math.max(leadScore.score, 45),
    tier: "medium",
    shouldContact: true,
    reasoning: [
      ...leadScore.reasoning,
      "minimum lead threshold override forced pipeline continuation",
    ],
  };
}

function buildFallbackMessage(
  url: string,
  email: string,
  tier: "low" | "medium" | "high",
): NonNullable<ReturnType<typeof generateMessage>> {
  const company = getHostname(url).replace(/^www\./, "") || "there";

  return {
    subject: `Quick idea for ${company}`,
    body: [
      `Hi ${company} team,`,
      "",
      "I reviewed your public site and noticed a few practical areas where small improvements could make the experience clearer for visitors.",
      "",
      "If useful, I can send over a short audit with the highest-impact fixes for performance, SEO, and conversion clarity.",
      "",
      `Reply here if ${email} is the right place to send it.`,
    ].join("\n"),
    tone: tier === "high" ? "urgent" : "neutral",
    personalizationPoints: [
      "Fallback message generated to keep outreach stage moving",
    ],
  };
}

function normalizeWebsiteInput(value: string): string {
  try {
    return new URL(value).toString();
  } catch {
    return `https://${value.replace(/^\/+/, "")}`;
  }
}

function createTestFetch(): PipelineFetch {
  return async (url: string): Promise<FetchResponse> => {
    const html = buildTestHomepageHtml(url);

    return {
      ok: true,
      status: 200,
      headers: {
        get(name: string): string | null {
          return name.toLowerCase() === "content-type"
            ? "text/html"
            : null;
        },
      },
      async text(): Promise<string> {
        return html;
      },
    };
  };
}

function buildTestHomepageHtml(url: string): string {
  const hostname = getHostname(url);
  const email = `info@${hostname.replace(/^www\./, "")}`;
  const scripts = Array.from(
    { length: 12 },
    (_, index) => `<script src="/asset-${index}.js"></script>`,
  ).join("\n");

  return `
    <!doctype html>
    <html>
      <head>
        <title>${hostname} Real Estate Services</title>
        ${scripts}
      </head>
      <body>
        <img src="/team.jpg">
        <p>Residential and commercial real estate services.</p>
        <footer>
          <a href="mailto:${email}">${email}</a>
          <a href="/contact">Contact</a>
        </footer>
      </body>
    </html>
  `;
}

function printMessagePreview(subject: string, body: string): void {
  console.log(`[EMAIL_CREATED] preview_subject=${subject.length} preview_body=${body.length}`);
}

async function delayBetweenLeads(): Promise<void> {
  const delayMs = randomInt(MIN_LEAD_DELAY_MS, MAX_LEAD_DELAY_MS);

  console.log(`[QUEUE_CONTINUE] wait_ms=${delayMs}`);
  await sleep(delayMs);
}

function randomInt(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

if (process.env.AUTO_START === 'true') {
  void runContinuousCampaign().catch((error) => {
    const message = error instanceof Error ? error.message : "unknown error";
    console.log(`[EMAIL_SENT_FAILURE] continuous_campaign reason=${message}`);
  });
} else {
  console.log('[QUEUE_CONTINUE] auto_start_disabled');
}
