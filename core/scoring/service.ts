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

  if (
    !contact.hasEmail ||
    !contact.email ||
    !validateBusinessEmailForWebsite(contact.email, analysis.url).valid
  ) {
    return {
      url: analysis.url,
      score: 0,
      tier: "low",
      shouldContact: false,
      reasoning: ["lead rejected because no valid business email is available"],
    };
  }

  const reasoning: string[] = [
    "valid business email allows outreach consideration",
  ];
  let score = BASE_SCORE;

  if (analysis.performanceScore < 40) {
    score += 20;
    reasoning.push("low performance creates a high conversion opportunity");
  } else if (analysis.performanceScore < 70) {
    score += 10;
    reasoning.push("moderate performance gaps create optimization opportunity");
  } else {
    reasoning.push(
      "performance appears already optimized, so no performance uplift was added",
    );
  }

  if (analysis.seoScore < 50) {
    score += 15;
    reasoning.push("poor SEO creates search visibility opportunity");
  } else if (analysis.seoScore < 75) {
    score += 5;
    reasoning.push("moderate SEO gaps create incremental visibility opportunity");
  } else {
    reasoning.push("SEO appears strong enough that no SEO uplift was added");
  }

  if (hasIssueSignal(analysis.issues, MISSING_CTA_PATTERN)) {
    score += 10;
    reasoning.push("missing CTA reduces engagement efficiency");
  }

  if (hasIssueSignal(analysis.issues, UNCLEAR_HOMEPAGE_PATTERN)) {
    score += 10;
    reasoning.push("unclear homepage messaging reduces visitor understanding");
  }

  if (
    analysis.uxScore < 70 ||
    hasIssueSignal(analysis.issues, POOR_MOBILE_PATTERN)
  ) {
    score += 10;
    reasoning.push("poor mobile or UX signals can reduce lead conversion");
  }

  if (analysis.issues.length >= 3) {
    score += 10;
    reasoning.push(
      "three or more detected issues indicate a strong improvement opportunity",
    );
  } else if (analysis.issues.length >= 1) {
    score += 5;
    reasoning.push(
      "one or two detected issues indicate a focused improvement opportunity",
    );
  } else {
    reasoning.push(
      "no issue-count uplift was added because no issues were detected",
    );
  }

  const finalScore = clampScore(score);
  const tier = getTier(finalScore);

  return {
    url: analysis.url,
    score: finalScore,
    tier,
    shouldContact: tier !== "low",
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
