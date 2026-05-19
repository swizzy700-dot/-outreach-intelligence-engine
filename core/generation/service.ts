export type MessageTone = "soft" | "neutral" | "urgent";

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

function pickSubject(company: string): string {
  const subjects = [
    `Quick idea for ${company}`,
    `A simple improvement for ${company}`,
    `A short note about your website`,
    `A practical website observation`,
  ];
  return subjects[Math.floor(Math.random() * subjects.length)];
}

function normalizeText(value: string): string {
  return value
    .replace(/Outreach opportunity/gi, "opportunity")
    .replace(/Position as/gi, "position")
    .replace(/analysis complete/gi, "analysis")
    .replace(/strengths?\/weaknesses?/gi, "notes")
    .replace(/[›»]/g, "")
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/www\.[^\s]+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sentenceCase(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return trimmed[0].toUpperCase() + trimmed.slice(1).replace(/\s+/g, " ");
}

function buildSignature(): string {
  const name = process.env.SENDER_NAME || process.env.COMPANY_NAME || "Randy Morgan";
  const role = process.env.SENDER_ROLE || "Outreach Consultant";
  const website = process.env.SENDER_WEBSITE || "https://example.com";
  const contact = process.env.SENDER_EMAIL || "hello@example.com";

  return [
    "Best regards,",
    name,
    role,
    website,
    contact,
    "[Logo]",
  ].join("\n");
}

function truncateWords(value: string, maxWords: number): string {
  const words = value.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return value.trim();
  return words.slice(0, maxWords).join(" ").trim();
}

export function generateMessage(
  input: MessageGenerationInput,
): GeneratedMessage | null {
  const { analysis, leadScore, contact } = input;
  if (!leadScore.shouldContact || !contact.email) return null;

  const companyName = contact.url ? new URL(contact.url).hostname.replace(/^www\./, "") : "this website";
  const issueText = analysis.issues[0] || analysis.businessImpactSummary || "a useful website improvement";
  const normalizedIssue = sentenceCase(
    normalizeText(issueText)
      .replace(/your website/gi, "the site")
      .replace(/website|site/gi, "site")
      .replace(/\.+$/, ""),
  );

  const bodyParts = [
    `Hi ${companyName},`,
    "",
    `I reviewed your site and noticed a clear opportunity to make the page feel more polished.`,
    "",
    normalizedIssue ? `In particular, ${normalizedIssue.toLowerCase()}.` : "",
    "",
    `A small, practical update here should make the site feel more confident for visitors without requiring a big overhaul.`,
    "",
    `If you want, I can send a short list of the most useful changes I found.`,
    "",
    buildSignature(),
  ];

  const rawBody = bodyParts.join("\n");
  const body = truncateWords(normalizeText(rawBody), 150);
  const tone: MessageTone = leadScore.score >= 70 ? "urgent" : leadScore.score >= 40 ? "neutral" : "soft";

  return {
    subject: pickSubject(companyName),
    body,
    tone,
    personalizationPoints: [
      `Focus area: ${normalizedIssue}`,
      `Why it matters: ${analysis.businessImpactSummary}`,
    ].filter(Boolean),
  };
}
