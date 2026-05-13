import {
  CLOSING,
  GREETINGS_BY_TONE,
  OFFER_BY_TONE,
  SUBJECTS_BY_TONE,
} from "./prompt.templates";
import { validateBusinessEmailForWebsite } from "../lead-validation";

type MessageTone = "soft" | "neutral" | "urgent";

interface GeneratedMessage {
  subject: string;
  body: string;
  tone: MessageTone;
  personalizationPoints: string[];
}

interface MessageGenerationInput {
  analysis: {
    url: string;
    performanceScore: number;
    issues: string[];
    businessImpactSummary: string;
  };
  leadScore: {
    score: number;
    tier: "low" | "medium" | "high";
    shouldContact: boolean;
    reasoning: string[];
  };
  contact: {
    email: string | null;
    url: string;
  };
}

interface MessageInsight {
  category: "performance" | "seo" | "ux" | "contact" | "general";
  issue: string;
  observation: string;
  businessMeaning: string;
}

const AGGRESSIVE_LANGUAGE_REPLACEMENTS: ReadonlyArray<
  readonly [RegExp, string]
> = [
  [
    /\byour (?:website|site) is (?:bad|broken)\b/gi,
    "opportunities were identified",
  ],
  [/\b(?:bad|broken) (?:website|site)\b/gi, "website improvement opportunity"],
];

function generateMessage(
  input: MessageGenerationInput,
): GeneratedMessage | null {
  const { analysis, leadScore, contact } = input;

  if (
    leadScore.score < 40 ||
    leadScore.tier === "low" ||
    !leadScore.shouldContact ||
    !contact.email ||
    !validateBusinessEmailForWebsite(contact.email, contact.url || analysis.url).valid
  ) {
    return null;
  }

  const insight = selectPrimaryInsight(analysis.issues);
  if (!insight || !analysis.businessImpactSummary.trim()) {
    return null;
  }

  const tone = selectTone(leadScore.score);
  const websiteUrl = contact.url || analysis.url;
  const subject = selectSubject(tone, insight);
  const personalizationPoints = buildPersonalizationPoints(
    websiteUrl,
    insight,
    analysis.businessImpactSummary,
    leadScore.reasoning,
  );

  const body = sanitizeMessage(
    [
      GREETINGS_BY_TONE[tone],
      "",
      buildObservationParagraph(websiteUrl, insight, tone),
      "",
      buildBusinessImpactParagraph(analysis.businessImpactSummary, insight, tone),
      "",
      OFFER_BY_TONE[tone],
      "",
      CLOSING,
    ].join("\n"),
  );

  return {
    subject: sanitizeMessage(subject),
    body,
    tone,
    personalizationPoints,
  };
}

function selectTone(score: number): MessageTone {
  if (score >= 70) {
    return "urgent";
  }

  if (score >= 40) {
    return "neutral";
  }

  return "soft";
}

function selectPrimaryInsight(issues: readonly string[]): MessageInsight | null {
  const issue = issues.find((candidate) => candidate.trim().length > 0);

  if (!issue) {
    return null;
  }

  const normalizedIssue = issue.toLowerCase();

  if (
    normalizedIssue.includes("performance") ||
    normalizedIssue.includes("slow") ||
    normalizedIssue.includes("large") ||
    normalizedIssue.includes("scripts") ||
    normalizedIssue.includes("stylesheets")
  ) {
    return {
      category: "performance",
      issue,
      observation:
        "I noticed a performance-related optimization area that may affect how quickly visitors can engage with the site.",
      businessMeaning:
        "Performance improvements may increase mobile engagement and reduce lost conversion opportunities.",
    };
  }

  if (
    normalizedIssue.includes("seo") ||
    normalizedIssue.includes("title") ||
    normalizedIssue.includes("meta") ||
    normalizedIssue.includes("canonical") ||
    normalizedIssue.includes("schema") ||
    normalizedIssue.includes("h1") ||
    normalizedIssue.includes("alt text")
  ) {
    return {
      category: "seo",
      issue,
      observation:
        "I noticed an SEO-related optimization area that may influence how clearly search engines understand the site.",
      businessMeaning:
        "Improving this may increase search visibility and help more qualified prospects find the business.",
    };
  }

  if (
    normalizedIssue.includes("cta") ||
    normalizedIssue.includes("call-to-action") ||
    normalizedIssue.includes("headline") ||
    normalizedIssue.includes("responsive") ||
    normalizedIssue.includes("viewport") ||
    normalizedIssue.includes("mobile") ||
    normalizedIssue.includes("contact")
  ) {
    return {
      category: "ux",
      issue,
      observation:
        "I noticed a user-experience opportunity that may affect how easily visitors know what to do next.",
      businessMeaning:
        "Clearer conversion paths may help turn more website visitors into inquiries.",
    };
  }

  return {
    category: "general",
    issue,
    observation:
      "I noticed a website optimization opportunity that may be worth reviewing.",
    businessMeaning:
      "Addressing it may improve visitor trust, engagement, and conversion potential.",
  };
}

function selectSubject(tone: MessageTone, insight: MessageInsight): string {
  if (insight.category === "seo") {
    return tone === "urgent"
      ? "Search visibility opportunity for your website"
      : "Website SEO observation";
  }

  if (insight.category === "ux") {
    return tone === "urgent"
      ? "Potential conversion improvement opportunity for your site"
      : "Website conversion observation";
  }

  return SUBJECTS_BY_TONE[tone][0];
}

function buildObservationParagraph(
  websiteUrl: string,
  insight: MessageInsight,
  tone: MessageTone,
): string {
  const opener =
    tone === "urgent"
      ? "I took a look"
      : "I was reviewing a few website signals";

  return [
    `${opener} at ${websiteUrl} and noticed this specific opportunity:`,
    formatSentence(insight.issue),
    insight.observation,
  ].join(" ");
}

function buildBusinessImpactParagraph(
  businessImpactSummary: string,
  insight: MessageInsight,
  tone: MessageTone,
): string {
  const leadIn =
    tone === "urgent"
      ? "The business impact is worth paying attention to:"
      : "From a business perspective,";

  return `${leadIn} ${businessImpactSummary} ${insight.businessMeaning}`;
}

function buildPersonalizationPoints(
  websiteUrl: string,
  insight: MessageInsight,
  businessImpactSummary: string,
  reasoning: readonly string[],
): string[] {
  return unique(
    [
      `Website reviewed: ${websiteUrl}`,
      `Observed issue: ${insight.issue}`,
      `Business impact: ${businessImpactSummary}`,
      reasoning[0] ? `Lead score reasoning: ${reasoning[0]}` : null,
    ].filter((value): value is string => value !== null),
  ).map(sanitizeMessage);
}

function sanitizeMessage(value: string): string {
  return AGGRESSIVE_LANGUAGE_REPLACEMENTS.reduce(
    (message, [pattern, replacement]) => message.replace(pattern, replacement),
    value,
  ).trim();
}

function formatSentence(value: string): string {
  const trimmed = value.trim();

  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

export { generateMessage };
