import { runLighthouseAudit } from "./lighthouse.service";
export async function analyzeWebsite(website) {
    const audit = await runLighthouseAudit(website);
    return {
        performance: audit.performance,
        seo: audit.seo,
        accessibility: audit.accessibility,
        bestPractices: audit.bestPractices,
        issues: audit.issues,
        raw: audit.raw,
    };
}
