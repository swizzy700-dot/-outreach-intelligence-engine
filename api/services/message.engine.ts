export type MessageInput = {
  companyName?: string;
  website?: string;
  industry?: string;
  issue?: string;
  location?: string;

  report?: {
    summary: string;
    weaknesses: string[];
    opportunities: string[];
    outreachAngle: string;
  };
};

export type GeneratedMessage = {
  subject: string;
  body: string;
  tone: "professional" | "neutral" | "advisory";
  reason: string;
  confidence: number;
};

const COMMON_SPLIT_WORDS = [
  "this",
  "old",
  "house",
  "home",
  "health",
  "tech",
  "solutions",
  "digital",
  "media",
  "studio",
  "group",
  "marketing",
  "creative",
  "design",
  "services",
  "agency",
  "consulting",
  "local",
  "roofing",
  "plumbing",
  "cleaning",
  "repair",
  "auto",
  "finance",
  "insurance",
  "real",
  "estate",
  "property",
  "legal",
  "law",
  "restaurant",
  "dental",
  "fitness",
  "wellness",
  "energy",
  "construction",
  "building",
  "systems",
  "support",
  "lab",
  "labs",
  "smart",
  "cloud",
  "performance",
  "insight",
  "reach",
  "logic",
  "works",
  "crew",
  "shop",
];

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function splitConcatenatedWords(value: string): string | null {
  const lower = value.toLowerCase();
  const memo = new Map<number, string | null>();

  function helper(start: number): string | null {
    if (start >= lower.length) return "";
    if (memo.has(start)) return memo.get(start) ?? null;

    let best: string | null = null;

    for (const word of COMMON_SPLIT_WORDS) {
      if (lower.startsWith(word, start)) {
        const remainder = helper(start + word.length);
        if (remainder !== null) {
          const candidate = [word, remainder].filter(Boolean).join(" ");
          if (!best || candidate.length < best.length) {
            best = candidate;
          }
        }
      }
    }

    memo.set(start, best);
    return best;
  }

  return helper(0);
}

function cleanCompanyName(value?: string | null): string {
  if (!value) return "";

  const cleaned = value
    .trim()
    .replace(/https?:\/\//gi, "")
    .replace(/www\./gi, "")
    .replace(/\/.*/g, "")
    .replace(/[-_.]+/g, " ")
    .replace(/\b(?:inc|llc|co|company|corp|ltd|net|org|biz|online|services|solutions|agency|group|studio|labs?)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return titleCase(cleaned);
}

function extractCompanyNameFromWebsite(website?: string): string {
  if (!website) return "there";

  try {
    const parsed = new URL(website);
    const hostname = parsed.hostname.replace(/^www\./i, "");
    const base = hostname.split(".")[0] || hostname;
    const cleaned = cleanCompanyName(base);

    if (cleaned && cleaned.toLowerCase() !== "www") {
      if (/^[a-z]+$/.test(cleaned.replace(/\s+/g, "")) && !cleaned.includes(" ")) {
        const split = splitConcatenatedWords(cleaned.replace(/\s+/g, "").toLowerCase());
        if (split) {
          return titleCase(split);
        }
      }
      return cleaned;
    }
  } catch {
    // Fall through
  }

  return "there";
}

function pickSubject(company: string): string {
  const subjects = [
    `A practical website improvement for ${company}`,
    `Quick website insight for ${company}`,
    `A short audit note for ${company}`,
    `A few ideas to strengthen ${company}'s website`,
    `Small changes that can improve ${company}'s performance`,
  ];

  return subjects[Math.floor(Math.random() * subjects.length)];
}

function normalizeText(value: string): string {
  return value
    .replace(/Outreach opportunity/gi, "opportunity")
    .replace(/Position as/gi, "position")
    .replace(/analysis complete/gi, "analysis")
    .replace(/strengths?\/weaknesses?/gi, "notes")
    .replace(/\[.*?\]/g, "")
    .replace(/[›»]/g, "")
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/www\.[^\s]+/gi, "")
    .replace(/\r\n|\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sentenceCase(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return trimmed[0].toUpperCase() + trimmed.slice(1).replace(/\s+/g, " ");
}

function buildSignature(): string {
  const senderName = process.env.SENDER_NAME || "Jordan Blake";
  const senderRole = process.env.SENDER_ROLE || "Growth Strategy Lead";
  const senderCompany = process.env.SENDER_COMPANY || "ReachLogic";
  const senderEmail = process.env.SENDER_EMAIL || "jordan@reachlogic.com";
  const senderWebsite = process.env.SENDER_WEBSITE || "https://reachlogic.com";

  return [
    "Best regards,",
    senderName,
    senderRole,
    senderCompany,
    senderEmail,
    senderWebsite,
    "",
    "[Logo]",
  ].join("\n");
}

function cleanParagraphText(value: string): string {
  return value
    .replace(/Outreach opportunity/gi, "opportunity")
    .replace(/Position as/gi, "position")
    .replace(/analysis complete/gi, "analysis")
    .replace(/strengths?\/weaknesses?/gi, "notes")
    .replace(/\[.*?\]/g, "")
    .replace(/[›»]/g, "")
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/www\.[^\s]+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateWords(value: string, maxWords: number): string {
  const paragraphs = value
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const truncated: string[] = [];
  let count = 0;

  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (count + words.length <= maxWords) {
      truncated.push(paragraph);
      count += words.length;
      continue;
    }
    const remaining = maxWords - count;
    if (remaining > 0) {
      truncated.push(words.slice(0, remaining).join(" "));
      count += remaining;
    }
    break;
  }

  return truncated.join("\n\n").trim();
}

function buildFindingParagraphs(report?: MessageInput["report"]): string[] {
  if (!report) return [];

  const observations = (report.weaknesses || [])
    .slice(0, 3)
    .map((item) =>
      sentenceCase(
        cleanParagraphText(item)
          .replace(/your website/gi, "the site")
          .replace(/website/gi, "site")
          .replace(/\.+$/, ""),
      ),
    )
    .filter(Boolean);

  const paragraphs: string[] = [];

  if (observations[0]) {
    paragraphs.push(
      `While reviewing the site, I noticed ${observations[0].charAt(0).toLowerCase()}${observations[0].slice(1).replace(/\.$/, "")}.`,
    );
  }
  if (observations[1]) {
    paragraphs.push(
      `I also observed that ${observations[1].charAt(0).toLowerCase()}${observations[1].slice(1).replace(/\.$/, "")}.`,
    );
  }
  if (observations[2]) {
    paragraphs.push(
      `A third area worth attention is ${observations[2].charAt(0).toLowerCase()}${observations[2].slice(1).replace(/\.$/, "")}.`,
    );
  }

  return paragraphs.slice(0, 3);
}

export function generateMessage(input: MessageInput): GeneratedMessage {
  const company = extractCompanyNameFromWebsite(input.website);
  const report = input.report;

  const greeting =
    company === "there" ? "Hi there," : `Hi ${company} team,`;

  const intro = report?.summary
    ? sentenceCase(cleanParagraphText(report.summary))
    : "I spent a few minutes on your public site and noticed a few practical areas where small refinements could strengthen how the business presents online.";

  const findingParagraphs = buildFindingParagraphs(report);

  const impact =
    "These points matter because they can affect page performance, search visibility, and how confidently a visitor decides to reach out — especially when prospects are comparing several providers at once.";

  const auditOffer =
    "If it would be helpful, I can share a full website audit report with prioritized fixes for performance, SEO, trust signals, and conversion clarity.";

  const bodySections = [
    greeting,
    intro,
    ...findingParagraphs,
    impact,
    auditOffer,
    buildSignature(),
  ].filter(Boolean);

  const finalBody = truncateWords(bodySections.join("\n\n"), 240);

  return {
    subject: pickSubject(company === "there" ? "your site" : company),
    body: finalBody,
    tone: report?.outreachAngle?.toLowerCase().includes("seo") ? "advisory" : "professional",
    reason: report
      ? `Generated using report intelligence from the campaign engine`
      : "Generated using fallback messaging",
    confidence: report ? 0.92 : 0.75,
  };
}
