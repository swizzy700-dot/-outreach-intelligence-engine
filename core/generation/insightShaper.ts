export interface InsightInput {
  url: string;
  performanceScore: number;
  seoScore: number;
  uxScore: number;
  issues: string[];
  opportunities: string[];
  businessImpactSummary: string;
}

export interface InsightOutput {
  subject: string;
  intro: string;
  body: string;
  cta: string;
}

export function shapeInsight(data: InsightInput): InsightOutput {
  const businessName = extractDomainName(data.url);

  return {
    subject: generateSubject(businessName),
    intro: generateIntro(businessName),
    body: generateBody(data),
    cta: generateCTA(),
  };
}

/* ---------------- CORE WRITING LAYER ---------------- */

function generateSubject(name: string): string {
  return `Quick observation about ${name}`;
}

function generateIntro(name: string): string {
  return `Hi there,\n\nI was reviewing ${name} and noticed a few areas that could be improved for better online visibility and customer engagement.`;
}

function generateBody(data: InsightInput): string {
  const topIssues = data.issues.slice(0, 3).join(". ");

  const topOpportunities = data.opportunities.slice(0, 2).join(". ");

  return `
🔎 Key Observation:
${data.businessImpactSummary}

📉 What stood out:
${topIssues || "No major issues detected."}

📈 Opportunity areas:
${topOpportunities || "Website is performing fairly well overall."}

This is usually where small improvements can make a noticeable difference in inquiries and conversions.
  `.trim();
}

function generateCTA(): string {
  return `
If you'd like, I can share a quick breakdown of the main fixes that could improve visibility and performance.

No pressure at all — just thought it might be useful.

Best regards,
`.trim();
}

/* ---------------- HELPERS ---------------- */

function extractDomainName(url: string): string {
  try {
    const clean = new URL(url).hostname.replace("www.", "");
    return clean;
  } catch {
    return "your website";
  }
}