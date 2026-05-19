export type LeadQualityStatus = "premium" | "low_priority" | "rejected";

export type LeadQualityResult = {
  quality_score: number;
  status: LeadQualityStatus;
  reasoning: string[];
};

export type LeadQualityInput = {
  websiteUrl: string;
  companyName?: string;
  industry?: string;
  gatePassed: boolean;
  hasVerifiedEmail: boolean;
  contactSourcePages?: readonly string[];
  phone?: string;
};

const SERVICE_PRODUCT_HINTS = [
  "construction",
  "build",
  "contractor",
  "realty",
  "realestate",
  "properties",
  "manufacturing",
  "services",
  "solutions",
  "plumbing",
  "roofing",
  "dental",
  "legal",
  "consulting",
  "software",
  "logistics",
  "industrial",
  "commercial",
  "enterprise",
] as const;

const ENTERPRISE_HINTS = [
  "group",
  "international",
  "global",
  "enterprise",
  "holdings",
  "partners",
  "industries",
  "systems",
  "corp",
  "inc",
  "llc",
] as const;

const TARGET_INDUSTRIES = [
  "construction",
  "manufacturing",
  "real estate",
  "saas",
  "enterprise",
] as const;

function isProfessionalBrandDomain(hostname: string): boolean {
  const clean = hostname.replace(/^www\./i, "");
  const parts = clean.split(".").filter(Boolean);
  if (parts.length < 2) return false;

  const label = parts[0];
  const tld = parts[parts.length - 1];
  if (!["com", "net", "io", "co"].includes(tld)) return false;

  return label.length >= 5 && /^[a-z0-9]+$/i.test(label);
}

export const PREMIUM_SCORE_THRESHOLD = 85;
export const FALLBACK_PROMOTION_THRESHOLD = 60;
export const CYCLE_DISCARD_THRESHOLD = 60;

function resolveQualityStatus(score: number): LeadQualityStatus {
  if (score < CYCLE_DISCARD_THRESHOLD) return "rejected";
  if (score < PREMIUM_SCORE_THRESHOLD) return "low_priority";
  return "premium";
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isBusinessHomepage(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (["", "/", "/home", "/index", "/index.html", "/index.htm"].includes(normalized)) {
    return true;
  }
  return normalized.split("/").filter(Boolean).length <= 1;
}

function pagePathsInclude(
  pages: readonly string[],
  markers: readonly string[],
): boolean {
  const lowerPages = pages.map((page) => page.toLowerCase());
  return lowerPages.some((page) =>
    markers.some((marker) => page.includes(marker)),
  );
}

/**
 * Lead quality score (0–100) applied after validation gate.
 * <60 discarded | 60–84 fallback input only | ≥85 premium send class
 */
export function scoreLeadQuality(input: LeadQualityInput): LeadQualityResult {
  const reasoning: string[] = [];

  if (!input.gatePassed) {
    return {
      quality_score: 0,
      status: "rejected",
      reasoning: ["Failed lead validation gate"],
    };
  }

  let score = 35;
  reasoning.push("Validated real commercial business domain");

  let hostname = "";
  let pathname = "/";
  try {
    const parsed = new URL(input.websiteUrl);
    hostname = parsed.hostname.toLowerCase();
    pathname = parsed.pathname.toLowerCase();
  } catch {
    return {
      quality_score: 0,
      status: "rejected",
      reasoning: ["Invalid website URL"],
    };
  }

  if (isBusinessHomepage(pathname)) {
    score += 15;
    reasoning.push("Clear business homepage (not article or deep content page)");
  }

  const nameLower = (input.companyName ?? "").toLowerCase();
  const hostLower = hostname.toLowerCase();
  if (
    SERVICE_PRODUCT_HINTS.some(
      (hint) => hostLower.includes(hint) || nameLower.includes(hint),
    )
  ) {
    score += 12;
    reasoning.push("Strong service or product offering signals");
  }

  const sourcePages = input.contactSourcePages ?? [];
  if (pagePathsInclude(sourcePages, ["/contact", "/contact-us", "/get-in-touch"])) {
    score += 10;
    reasoning.push("Contact page discovered");
  }
  if (pagePathsInclude(sourcePages, ["/about", "/about-us", "/team"])) {
    score += 8;
    reasoning.push("About or team page discovered");
  }
  if (
    pagePathsInclude(sourcePages, ["/services", "/products", "/solutions"]) ||
    ["/services", "/products", "/solutions", "/commercial", "/industries"].some(
      (marker) => pathname === marker || pathname.startsWith(`${marker}/`),
    )
  ) {
    score += 8;
    reasoning.push("Services or products pathway detected");
  }

  if (input.hasVerifiedEmail) {
    score += 10;
    reasoning.push("Domain-matched business email verified");
  } else if (input.phone?.trim()) {
    score += 6;
    reasoning.push("Business phone available for contact");
  }

  const nameWords = nameLower
    .replace(/https?:\/\//g, "")
    .replace(/www\./g, "")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !word.includes(".com"));
  if (nameWords.length >= 2) {
    score += 5;
    reasoning.push("Recognizable multi-word commercial business name");
  }

  if (
    ENTERPRISE_HINTS.some(
      (hint) => hostLower.includes(hint) || nameLower.includes(hint),
    )
  ) {
    score += 8;
    reasoning.push("Enterprise or mid-to-high level business signals");
  }

  if (isProfessionalBrandDomain(hostname)) {
    score += 12;
    reasoning.push("Established commercial brand domain");
  }

  const industryLower = (input.industry ?? "").toLowerCase();
  if (
    industryLower &&
    TARGET_INDUSTRIES.some((industry) => industryLower.includes(industry))
  ) {
    score += 5;
    reasoning.push("Target premium industry match");
  }

  const quality_score = clampScore(score);
  const status = resolveQualityStatus(quality_score);

  return {
    quality_score,
    status,
    reasoning,
  };
}

export const PREMIUM_BATCH_MIN = 5;
export const PREMIUM_BATCH_MAX = 15;
