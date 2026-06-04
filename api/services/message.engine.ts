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
    `A quick note about ${company}'s website`,
    `I reviewed your website — here's what I found`,
    `Something I noticed on ${company}'s site`,
    `A few things worth knowing about ${company}'s website`,
    `Thought you'd want to see this about your site`,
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
  const senderName = process.env.SENDER_NAME || "Mainline Randy";
  const senderRole = process.env.SENDER_ROLE || "Digital Growth Consultant";
  const senderCompany = process.env.SENDER_COMPANY || "MAINLINERANDYPTYLTD";
  const senderEmail = process.env.SENDER_EMAIL || "mainlinerandyptyltd@gmail.com";
  const senderWebsite =
    process.env.SENDER_WEBSITE || "https://mainlinemlr.com";

  return [
    "Best regards,",
    senderName,
    senderRole,
    senderCompany,
    senderEmail,
    senderWebsite,
    "",
    "MAINLINE",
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

  const weaknesses = report.weaknesses || [];
  if (weaknesses.length === 0) return [];

  const humanSentences: Record<string, string> = {
    "slow or inefficient page load performance": "Your site is taking longer to load than most visitors are willing to wait, and that is costing you potential customers before they even see what you offer.",
    "weak seo optimization (missing metadata or structure)": "There are some gaps in how your site communicates with search engines, which means people looking for exactly what you do may not be finding you.",
    "accessibility issues affecting usability": "Parts of your site are harder to navigate for some visitors, which can quietly reduce the number of people who actually engage with your business.",
    "outdated or poor technical best practices": "A few technical areas on the site are running on older standards, the kind of thing that does not break anything immediately but gradually affects trust and performance.",
    "large network payloads detected": "Your site is loading more data than it needs to, which slows the experience down especially for visitors on mobile or slower connections.",
    "render blocking resources": "Some files are getting in the way of how quickly your pages become usable, visitors see a delay before anything responds.",
    "unused javascript": "There is code running in the background that is not doing anything useful, quietly adding load time to every visit.",
    "low contrast text": "Some of your text is difficult to read depending on the device or lighting, small thing, but it affects how professional the site feels at first glance.",
  };

  const paragraphs: string[] = [];

  for (let i = 0; i < Math.min(3, weaknesses.length); i++) {
    const raw = weaknesses[i].toLowerCase().trim();
    const match = Object.keys(humanSentences).find((key) =>
      raw.includes(key)
    );
    const sentence = match
      ? humanSentences[match]
      : `I also noticed ${weaknesses[i].charAt(0).toLowerCase() + weaknesses[i].slice(1).replace(/\.$/, "")}.`;
    paragraphs.push(sentence);
  }

  return paragraphs;
}



export function generateMessage(input: MessageInput): GeneratedMessage {
  const company = extractCompanyNameFromWebsite(input.website);
  const report = input.report;

  
const greeting =
  company === "there"
    ? "Hi,"
    : `Hi ${company},`;

const warmIntro = "I hope you're doing well.";

const intro = input.website
  ? `I recently reviewed your website (${input.website}) and ran a quick Lighthouse performance analysis.`
  : "I recently reviewed your website and ran a quick Lighthouse performance analysis.";


  
  const findingParagraphs = buildFindingParagraphs(report);

const scoresBlock = report?.summary
  ? (() => {
      const perfMatch = report.summary.match(/Performance:\s*(\d+)/);
      const seoMatch = report.summary.match(/SEO:\s*(\d+)/);
      const accMatch = report.summary.match(/Accessibility:\s*(\d+)/);
      const bpMatch = report.summary.match(/Best Practices:\s*(\d+)/);
      const perf = perfMatch?.[1] ?? "N/A";
      const seo = seoMatch?.[1] ?? "N/A";
      const acc = accMatch?.[1] ?? "N/A";
      const bp = bpMatch?.[1] ?? "N/A";
      return `Here is what the analysis returned:\n\n- Performance: ${perf}/100\n- SEO: ${seo}/100\n- Accessibility: ${acc}/100\n- Best Practices: ${bp}/100`;
    })()
  : "";



const weaknessCount = report?.weaknesses?.length ?? 0;

 const impact =
  weaknessCount > 0
    ? `These things directly affect whether visitors stay or leave within seconds.`
    : `Even small improvements in speed and structure can make a real difference in how visitors experience your site.`;

const auditOffer = `If you are interested, I can put together a professional proposal with exactly what needs fixing and how.\n\nLet me know.`;

   
   const bodySections = [
  greeting,
  warmIntro,
  intro,
  scoresBlock,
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
