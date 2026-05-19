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
  const topIssues = data.issues.slice(0, 2);
  const topOpportunities = data.opportunities.slice(0, 2);

  return `
I had a look through your website and noticed a few small things that could be affecting how visitors experience it.

For example:
${topIssues.length ? topIssues.map(i => `- ${i}`).join("\n") : "- Nothing major stood out technically."}

There are also a couple of simple opportunities that could help improve visibility and engagement:
${topOpportunities.length ? topOpportunities.map(o => `- ${o}`).join("\n") : "- Overall things look fairly stable."}

Usually, small adjustments in these areas can make a noticeable difference in enquiries and conversions without any major rebuild.
  `.trim();
}

function generateCTA(): string {
  return `
If it helps, I can quickly point out the 2–3 changes that would likely give you the biggest improvement.

No pressure at all — just sharing in case it's useful.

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