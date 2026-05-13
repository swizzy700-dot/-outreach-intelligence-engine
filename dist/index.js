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
import { executeOutreach } from "./core/outreach";
import { scoreLead } from "./core/scoring";
// ===============================
// CONFIG REPLACEMENTS
// ===============================
const TEST_MODE = config.testMode;
const MAX_LEADS_TO_PROCESS = config.maxLeads;
const MIN_LEAD_DELAY_MS = 200;
const MAX_LEAD_DELAY_MS = 500;
async function runCampaign() {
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
        console.log("\n🔎 Generated Queries:\n");
        queries.forEach((q, i) => {
            console.log(`${i + 1}. ${q}`);
        });
        // ===============================
        // 🌐 LEAD DISCOVERY INPUT (CLI OVERRIDE SUPPORT)
        // ===============================
        const inputUrls = process.argv
            .slice(2)
            .filter((value) => value.trim());
        let leads;
        if (inputUrls.length > 0) {
            leads = inputUrls
                .slice(0, MAX_LEADS_TO_PROCESS)
                .map((url) => ({
                url,
                source: "cli_input",
                industryMatch: true,
                countryMatch: true,
            }));
        }
        else {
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
                    console.log(`[SKIP] Contact validation failed: ${contact.rejectionReason ?? "No valid business email found"}`);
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
                const outreachResult = await executeOutreach({
                    message,
                    contact: {
                        email: contact.email,
                        url: contact.url,
                    },
                    leadScore,
                }, {
                    provider: process.env.EMAIL_PROVIDER || "gmail",
                    preventDuplicates: false,
                    rateLimit: {
                        maxPerMinute: 5,
                    },
                });
                const outreachLabel = TEST_MODE ? "Simulated" : "Sent";
                console.log(`[OUTREACH] ${outreachLabel}: ${outreachResult.status} (${outreachResult.provider})`);
                await delayBetweenLeads();
            }
            catch (error) {
                const message = error instanceof Error ? error.message : "unknown error";
                console.log(`[ERROR] Lead failed: ${message}`);
                await delayBetweenLeads();
            }
        }
        console.log("");
        console.log("[DONE] Campaign finished");
    }
    catch (error) {
        console.error("🔥 CAMPAIGN FAILED:", error.message);
        process.exit(1);
    }
}
// ===============================
// EXISTING HELPERS (UNCHANGED)
// ===============================
function createTestFetch() {
    return async (url) => {
        const html = buildTestHomepageHtml(url);
        return {
            ok: true,
            status: 200,
            headers: {
                get(name) {
                    return name.toLowerCase() === "content-type"
                        ? "text/html"
                        : null;
                },
            },
            async text() {
                return html;
            },
        };
    };
}
function buildTestHomepageHtml(url) {
    const hostname = getHostname(url);
    const email = `info@${hostname.replace(/^www\./, "")}`;
    const scripts = Array.from({ length: 12 }, (_, index) => `<script src="/asset-${index}.js"></script>`).join("\n");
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
function printMessagePreview(subject, body) {
    console.log("[PREVIEW] Subject:");
    console.log(`  ${subject}`);
    console.log("[PREVIEW] Body:");
    body
        .split("\n")
        .slice(0, 12)
        .forEach((line) => console.log(`  ${line}`));
}
async function delayBetweenLeads() {
    const delayMs = randomInt(MIN_LEAD_DELAY_MS, MAX_LEAD_DELAY_MS);
    console.log(`[WAIT] Waiting ${delayMs}ms before next lead`);
    await sleep(delayMs);
}
function randomInt(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function getHostname(url) {
    try {
        return new URL(url).hostname.toLowerCase();
    }
    catch {
        return "";
    }
}
void runCampaign().catch((error) => {
    const message = error instanceof Error ? error.message : "unknown error";
    console.log(`[ERROR] Campaign failed: ${message}`);
});
