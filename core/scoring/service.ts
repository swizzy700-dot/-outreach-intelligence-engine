import { validateBusinessEmailForWebsite } from "../lead-validation";

type LeadScoreTier = "low" | "medium" | "high";

interface LeadScore {
  url: string;
  score: number;
  tier: LeadScoreTier;
  shouldContact: boolean;
  reasoning: string[];
}

interface LeadScoringInput {
  analysis: {
    url: string;
    performanceScore: number;
    seoScore: number;
    uxScore: number;
    issues: string[];
  };
  contact: {
    hasEmail: boolean;
    email: string | null;
  };
}

const BASE_SCORE = 50;
const MISSING_CTA_PATTERN = /clear call-to-action|missing cta|call-to-action/i;
const UNCLEAR_HOMEPAGE_PATTERN =
  /missing a primary h1|homepage title is missing|too vague|clear headline|homepage clarity/i;
const POOR_MOBILE_PATTERN =
  /mobile viewport|responsive layout|mobile responsiveness|mobile experience/i;

function scoreLead(input: LeadScoringInput): LeadScore {
  const { analysis, contact } = input;

  const emailCheck =
    contact.hasEmail &&
    contact.email &&
    validateBusinessEmailForWebsite(contact.email, analysis.url).valid;

  if (!emailCheck) {
    return {
      url: analysis.url,
      score: 0,
      tier: "low",
      shouldContact: false,
      reasoning: ["No valid business email found"],
    };
  }

  const reasoning: string[] = ["Valid business email confirmed"];

  let score = 50;

  // -----------------------------
  // OPPORTUNITY SIGNALS (CAP 30)
  // -----------------------------
  let opportunityBoost = 0;

  if (analysis.performanceScore < 40) {
    opportunityBoost += 10;
    reasoning.push("low performance = improvement opportunity");
  } else if (analysis.performanceScore < 70) {
    opportunityBoost += 5;
  }

  if (analysis.seoScore < 50) {
    opportunityBoost += 10;
    reasoning.push("weak SEO visibility opportunity");
  } else if (analysis.seoScore < 75) {
    opportunityBoost += 5;
  }

  if (analysis.uxScore < 70 || hasIssueSignal(analysis.issues, POOR_MOBILE_PATTERN)) {
    opportunityBoost += 5;
  }

  score += Math.min(opportunityBoost, 30);

  // -----------------------------
  // ISSUE SIGNALS (CAP 20)
  // -----------------------------
  let issueBoost = 0;

  if (hasIssueSignal(analysis.issues, MISSING_CTA_PATTERN)) issueBoost += 5;
  if (hasIssueSignal(analysis.issues, UNCLEAR_HOMEPAGE_PATTERN)) issueBoost += 5;

  if (analysis.issues.length >= 3) issueBoost += 10;
  else if (analysis.issues.length >= 1) issueBoost += 5;

  score += Math.min(issueBoost, 20);

  const finalScore = clampScore(score);
  const tier = getTier(finalScore);

  return {
    url: analysis.url,
    score: finalScore,
    tier,
    shouldContact: finalScore >= 60,
    reasoning: unique(reasoning),
  };
}

function hasIssueSignal(issues: readonly string[], pattern: RegExp): boolean {
  return issues.some((issue) => pattern.test(issue));
}

function getTier(score: number): LeadScoreTier {
  if (score >= 70) {
    return "high";
  }

  if (score >= 40) {
    return "medium";
  }

  return "low";
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

export { scoreLead };
