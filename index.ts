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
import { generateMessage } from "./core/generation";
import { createMockMailer, executeOutreach } from "./core/outreach";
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
    const usedQueries = new Set<string>();
const queries = generateQueries(config, usedQueries);


    console.log("\n🔎 Generated Queries:\n");
    queries.forEach((q: string, i: number) => {
      console.log(`${i + 1}. ${q}`);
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

    console.log("[START] Campaign started");
    console.log(`[DISCOVERY] Found ${leads.length} leads`);

    // ===============================
    // ⚙️ TEST FETCH (if used)
    // ===============================
    const testFetch = createTestFetch();

    // ===============================
    // 🔁 PIPELINE LOOP
    // ===============================
    for (const lead of leads) {
      console.log("");
      console.log(`[LEAD] ${lead.url}`);

      try {
        const contact = await discoverContact(lead.url, {
          ...(TEST_MODE ? { fetcher: testFetch } : {}),
        });

        if (!contact.isValidLead || !contact.email) {
          console.log(
            `[SKIP] Contact validation failed: ${contact.rejectionReason ?? "No valid business email found"}`,
          );
          await delayBetweenLeads();
          continue;
        }

        console.log(`[CONTACT] Email found: ${contact.email}`);

        const analysis = await analyzeWebsite(contact.url, {
          ...(TEST_MODE ? { fetcher: testFetch } : {}),
        });

        console.log(`[ANALYSIS] Performance: ${analysis.performanceScore}`);
        console.log(`[ANALYSIS] SEO: ${analysis.seoScore}`);
        console.log(`[ANALYSIS] UX: ${analysis.uxScore}`);

        const leadScore = scoreLead({
          analysis,
          contact,
        });

        console.log(`[SCORING] Score: ${leadScore.score} (${leadScore.tier})`);

        if (!leadScore.shouldContact) {
          console.log("[SKIP] Low score");
          await delayBetweenLeads();
          continue;
        }

        const message = generateMessage({
          analysis,
          leadScore,
          contact: {
            email: contact.email,
            url: contact.url,
          },
        });

        if (!message) {
          console.log("[SKIP] Message generation returned no email");
          await delayBetweenLeads();
          continue;
        }

        console.log("[GENERATION] Email created");

        if (TEST_MODE) {
          printMessagePreview(message.subject, message.body);
        }

        const outreachResult = await executeOutreach(
          {
            message,
            contact: {
              email: contact.email,
              url: contact.url,
            },
            leadScore,
          },
          {
            provider: (process.env.EMAIL_PROVIDER as "gmail" | "smtp" | "sendgrid" | undefined) || "gmail",
            preventDuplicates: false,
            rateLimit: {
              maxPerMinute: 5,
            },
          },
        );

        const outreachLabel = TEST_MODE ? "Simulated" : "Sent";
        console.log(
          `[OUTREACH] ${outreachLabel}: ${outreachResult.status} (${outreachResult.provider})`,
        );

        await delayBetweenLeads();
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "unknown error";
        console.log(`[ERROR] Lead failed: ${message}`);
        await delayBetweenLeads();
      }
    }

    console.log("");
    console.log("[DONE] Campaign finished");
  } catch (error: any) {
    console.error("🔥 CAMPAIGN FAILED:", error.message);
    process.exit(1);
  }
}

// ===============================
// EXISTING HELPERS (UNCHANGED)
// ===============================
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
  console.log("[PREVIEW] Subject:");
  console.log(`  ${subject}`);
  console.log("[PREVIEW] Body:");
  body
    .split("\n")
    .slice(0, 12)
    .forEach((line: string) => console.log(`  ${line}`));
}

async function delayBetweenLeads(): Promise<void> {
  const delayMs = randomInt(MIN_LEAD_DELAY_MS, MAX_LEAD_DELAY_MS);

  console.log(`[WAIT] Waiting ${delayMs}ms before next lead`);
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
  void runCampaign().catch((error) => {
    const message = error instanceof Error ? error.message : "unknown error";
    console.log(`[ERROR] Campaign failed: ${message}`);
  });
} else {
  console.log('[BOOT] AUTO_START disabled - engine remains IDLE');
}
