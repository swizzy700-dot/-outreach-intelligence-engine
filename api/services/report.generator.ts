export type WebsiteReportInput = {
  url: string;
  performance: number;
  seo: number;
  accessibility: number;
  bestPractices: number;
  issues: string[];
};

export type WebsiteInsightReport = {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  opportunities: string[];
  outreachAngle: string;
};

export function generateReport(input: WebsiteReportInput): WebsiteInsightReport {
  const { url, performance, seo, accessibility, bestPractices, issues } = input;

  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const opportunities: string[] = [];

  // ----------------------------
  // 🧠 SCORE INTERPRETATION
  // ----------------------------

  if (performance >= 80) strengths.push("Strong website performance");
  else weaknesses.push("Slow or inefficient page load performance");

  if (seo >= 80) strengths.push("Well-optimized SEO structure");
  else weaknesses.push("Weak SEO optimization (missing metadata or structure)");

  if (accessibility >= 80) strengths.push("Good accessibility standards");
  else weaknesses.push("Accessibility issues affecting usability");

  if (bestPractices >= 80) strengths.push("Good development best practices");
  else weaknesses.push("Outdated or poor technical best practices");

  // ----------------------------
  // 🧠 ISSUE MAPPING
  // ----------------------------

  if (issues.length > 0) {
    weaknesses.push(...issues);
  }

  // ----------------------------
  // 🧠 OPPORTUNITY ENGINE
  // ----------------------------

  if (performance < 70) {
    opportunities.push("Improve page speed to increase conversions");
  }

  if (seo < 70) {
    opportunities.push("SEO optimization could improve search visibility");
  }

  if (issues.some(i => i.toLowerCase().includes("meta"))) {
    opportunities.push("Fix missing meta tags to improve Google ranking");
  }

  // ----------------------------
  // 🧠 OUTREACH ANGLE (VERY IMPORTANT)
  // ----------------------------

  let outreachAngle = "";

  if (performance < 60) {
    outreachAngle =
      "Position as performance optimization expert (slow website problem)";
  } else if (seo < 60) {
    outreachAngle =
      "Position as SEO growth partner (visibility improvement opportunity)";
  } else {
    outreachAngle =
      "Position as general optimization audit partner";
  }

  // ----------------------------
  // 🧠 FINAL SUMMARY
  // ----------------------------

 // ----------------------------
// 🧠 FINAL SUMMARY
// ----------------------------

const summary = `
WEBSITE REVIEW SUMMARY

${url}

--------------------------------
SCORES
--------------------------------
Performance: ${performance}/100
SEO: ${seo}/100
Accessibility: ${accessibility}/100
Best Practices: ${bestPractices}/100

--------------------------------
KEY INSIGHTS
--------------------------------
${weaknesses.length ? "Weaknesses:\n- " + weaknesses.join("\n- ") : "Weaknesses: None identified"}

${strengths.length ? "\nStrengths:\n- " + strengths.join("\n- ") : ""}

${opportunities.length ? "\nOpportunities:\n- " + opportunities.join("\n- ") : ""}

--------------------------------
RECOMMENDATION
--------------------------------
${outreachAngle}

--------------------------------
SUMMARY
--------------------------------
${weaknesses.length > 0 || strengths.length > 0
  ? "Several improvement opportunities were identified alongside existing strengths."
  : "The website shows a balanced performance profile with no major issues identified."}

This report highlights key opportunities to improve performance, SEO visibility, accessibility, and overall user experience.
`.trim();

  return {
    summary,
    strengths,
    weaknesses,
    opportunities,
    outreachAngle,
  };
}