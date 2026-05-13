interface WebsiteAnalysis {
  url: string;
  performanceScore: number;
  seoScore: number;
  uxScore: number;
  issues: string[];
  opportunities: string[];
  businessImpactSummary: string;
}

interface WebsiteAnalysisOptions {
  fetcher?: AnalysisFetch;
  timeoutMs?: number;
  pageSpeedApiKey?: string;
  usePageSpeedInsights?: boolean;
}

interface AnalysisFetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

type AnalysisFetch = (
  url: string,
  init?: {
    headers?: Record<string, string>;
    redirect?: "follow";
    signal?: AbortSignal;
  },
) => Promise<AnalysisFetchResponse>;

interface PageSpeedInsightsResult {
  performanceScore?: number;
  seoScore?: number;
}

interface HtmlInspection {
  title: string | null;
  metaDescription: string | null;
  hasViewportMeta: boolean;
  hasCanonical: boolean;
  h1Count: number;
  hasCta: boolean;
  hasContactSignal: boolean;
  hasResponsiveHint: boolean;
  hasSchemaMarkup: boolean;
  imageCount: number;
  imagesWithAltCount: number;
  scriptCount: number;
  stylesheetCount: number;
  htmlByteSize: number;
  hasEmail: boolean;
}

const DEFAULT_TIMEOUT_MS = 6_000;
const MAX_HTML_BYTES = 1_000_000;

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const TITLE_PATTERN = /<title\b[^>]*>([\s\S]*?)<\/title>/i;
const META_DESCRIPTION_PATTERN =
  /<meta\b(?=[^>]*\bname\s*=\s*["']description["'])(?=[^>]*\bcontent\s*=\s*["']([^"']+)["'])[^>]*>/i;
const VIEWPORT_PATTERN = /<meta\b(?=[^>]*\bname\s*=\s*["']viewport["'])[^>]*>/i;
const CANONICAL_PATTERN = /<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>/i;
const H1_PATTERN = /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi;
const IMAGE_PATTERN = /<img\b[^>]*>/gi;
const IMAGE_WITH_ALT_PATTERN = /<img\b(?=[^>]*\balt\s*=\s*["'][^"']+["'])[^>]*>/gi;
const SCRIPT_PATTERN = /<script\b[^>]*\bsrc\s*=/gi;
const STYLESHEET_PATTERN = /<link\b(?=[^>]*\brel\s*=\s*["']stylesheet["'])[^>]*>/gi;
const CTA_PATTERN =
  /\b(contact us|get started|schedule|book|request|call now|free consultation|learn more|view listings|sell your home|buy a home)\b/i;
const CONTACT_SIGNAL_PATTERN =
  /\b(contact|mailto:|tel:|phone|email|office|location|address)\b/i;
const RESPONSIVE_CSS_PATTERN =
  /(@media\s*\(|min-width|max-width|srcset=|sizes=|loading=["']lazy["'])/i;
const SCHEMA_PATTERN =
  /application\/ld\+json|schema\.org\/(?:LocalBusiness|RealEstateAgent|Organization|ProfessionalService)/i;

async function analyzeWebsite(
  url: string,
  options: WebsiteAnalysisOptions = {},
): Promise<WebsiteAnalysis> {
  const normalizedUrl = normalizeWebsiteUrl(url);

  if (!normalizedUrl) {
    return buildUnavailableAnalysis(url, "Website URL is invalid.");
  }

  const fetcher = options.fetcher ?? getDefaultFetch();
  if (!fetcher) {
    return buildUnavailableAnalysis(
      normalizedUrl,
      "Website analysis requires a fetch implementation.",
    );
  }

  const homepage = await fetchHomepage(
    normalizedUrl,
    fetcher,
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  if (!homepage) {
    return buildUnavailableAnalysis(
      normalizedUrl,
      "Homepage could not be loaded for analysis.",
    );
  }

  const inspection = inspectHtml(homepage.html);
  const pageSpeedInsights = await getPageSpeedInsights(
    normalizedUrl,
    fetcher,
    options,
  );

  const scoring = scoreWebsite(
    normalizedUrl,
    inspection,
    homepage.status,
    pageSpeedInsights,
  );

  return {
    url: normalizedUrl,
    performanceScore: scoring.performanceScore,
    seoScore: scoring.seoScore,
    uxScore: scoring.uxScore,
    issues: scoring.issues,
    opportunities: scoring.opportunities,
    businessImpactSummary: buildBusinessImpactSummary(
      scoring.issues,
      scoring.opportunities,
    ),
  };
}

async function fetchHomepage(
  url: string,
  fetcher: AnalysisFetch,
  timeoutMs: number,
): Promise<{ html: string; status: number } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetcher(url, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "solo-outreach-website-analysis/1.0",
      },
      redirect: "follow",
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const html = await response.text();

    return {
      html: html.slice(0, MAX_HTML_BYTES),
      status: response.status,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function inspectHtml(html: string): HtmlInspection {
  const title = extractFirstMatch(html, TITLE_PATTERN);
  const metaDescription = extractFirstMatch(html, META_DESCRIPTION_PATTERN);
  const imageCount = countMatches(html, IMAGE_PATTERN);

  return {
    title: title ? stripHtml(title).trim() : null,
    metaDescription: metaDescription ? stripHtml(metaDescription).trim() : null,
    hasViewportMeta: VIEWPORT_PATTERN.test(html),
    hasCanonical: CANONICAL_PATTERN.test(html),
    h1Count: countMatches(html, H1_PATTERN),
    hasCta: CTA_PATTERN.test(stripHtml(html)),
    hasContactSignal: CONTACT_SIGNAL_PATTERN.test(html),
    hasResponsiveHint: RESPONSIVE_CSS_PATTERN.test(html),
    hasSchemaMarkup: SCHEMA_PATTERN.test(html),
    imageCount,
    imagesWithAltCount: countMatches(html, IMAGE_WITH_ALT_PATTERN),
    scriptCount: countMatches(html, SCRIPT_PATTERN),
    stylesheetCount: countMatches(html, STYLESHEET_PATTERN),
    htmlByteSize: new TextEncoder().encode(html).length,
    hasEmail: hasPattern(html, EMAIL_PATTERN),
  };
}

function scoreWebsite(
  url: string,
  inspection: HtmlInspection,
  status: number,
  pageSpeedInsights: PageSpeedInsightsResult | null,
): {
  performanceScore: number;
  seoScore: number;
  uxScore: number;
  issues: string[];
  opportunities: string[];
} {
  const issues: string[] = [];
  const opportunities: string[] = [];
  let performanceScore = 100;
  let seoScore = 100;
  let uxScore = 100;

  if (!url.startsWith("https://")) {
    seoScore -= 10;
    uxScore -= 10;
    issues.push("Website does not use HTTPS.");
    opportunities.push("Use HTTPS to increase trust and reduce visitor drop-off.");
  }

  if (status >= 400) {
    performanceScore -= 30;
    uxScore -= 25;
    issues.push("Homepage returned an error status.");
    opportunities.push("Fix homepage availability so prospects can reach the business reliably.");
  }

  if (inspection.htmlByteSize > 750_000) {
    performanceScore -= 20;
    issues.push("Homepage HTML is unusually large.");
    opportunities.push("Reduce page weight to limit potential loss of mobile customers.");
  } else if (inspection.htmlByteSize > 350_000) {
    performanceScore -= 10;
    issues.push("Homepage HTML is heavier than ideal.");
    opportunities.push("Streamline the homepage to improve perceived speed for mobile visitors.");
  }

  if (inspection.scriptCount > 18) {
    performanceScore -= 15;
    issues.push("Homepage loads a high number of scripts.");
    opportunities.push("Reduce script overhead to improve load speed and visitor retention.");
  } else if (inspection.scriptCount > 10) {
    performanceScore -= 8;
    issues.push("Homepage script count may slow loading.");
    opportunities.push("Audit third-party scripts to protect mobile conversion rates.");
  }

  if (inspection.stylesheetCount > 8) {
    performanceScore -= 8;
    issues.push("Homepage loads many stylesheets.");
    opportunities.push("Consolidate styling assets to reduce render delays.");
  }

  if (inspection.imageCount > 0) {
    const missingAltCount = inspection.imageCount - inspection.imagesWithAltCount;

    if (missingAltCount > 0) {
      seoScore -= Math.min(12, missingAltCount * 2);
      uxScore -= Math.min(8, missingAltCount);
      issues.push("Some images are missing descriptive alt text.");
      opportunities.push("Add descriptive image text to improve accessibility and search relevance.");
    }
  }

  if (!inspection.title || inspection.title.length < 10) {
    seoScore -= 18;
    issues.push("Homepage title is missing or too vague.");
    opportunities.push("Write a clear title so the business is easier to find in search results.");
  }

  if (!inspection.metaDescription || inspection.metaDescription.length < 50) {
    seoScore -= 18;
    issues.push("Meta description is missing or too short.");
    opportunities.push("Add a stronger search snippet to improve click-through from local searches.");
  }

  if (!inspection.hasCanonical) {
    seoScore -= 6;
    issues.push("Canonical tag is missing.");
    opportunities.push("Add canonical metadata to reduce duplicate-page confusion for search engines.");
  }

  if (!inspection.hasSchemaMarkup) {
    seoScore -= 10;
    issues.push("Structured business schema is missing.");
    opportunities.push("Add business schema to help search engines understand services and locations.");
  }

  if (inspection.h1Count === 0) {
    seoScore -= 12;
    uxScore -= 8;
    issues.push("Homepage is missing a primary H1 heading.");
    opportunities.push("Add a clear headline so visitors quickly understand the offer.");
  } else if (inspection.h1Count > 1) {
    seoScore -= 6;
    issues.push("Homepage has multiple H1 headings.");
    opportunities.push("Clarify page hierarchy to improve search and scanning quality.");
  }

  if (!inspection.hasViewportMeta) {
    performanceScore -= 10;
    uxScore -= 20;
    issues.push("Mobile viewport metadata is missing.");
    opportunities.push("Improve mobile responsiveness to reduce lost mobile inquiries.");
  }

  if (!inspection.hasResponsiveHint) {
    uxScore -= 10;
    issues.push("Responsive layout hints were not detected.");
    opportunities.push("Strengthen mobile layout behavior for visitors browsing on phones.");
  }

  if (!inspection.hasCta) {
    uxScore -= 18;
    issues.push("Clear call-to-action language was not detected.");
    opportunities.push("Add prominent CTAs to increase lead conversion potential.");
  }

  if (!inspection.hasContactSignal && !inspection.hasEmail) {
    uxScore -= 15;
    issues.push("Contact information is not visible on the homepage.");
    opportunities.push("Make phone, email, or contact options easier to find to capture ready buyers and sellers.");
  }

  if (pageSpeedInsights?.performanceScore !== undefined) {
    performanceScore = weightedAverage(
      performanceScore,
      pageSpeedInsights.performanceScore,
      0.65,
    );
  }

  if (pageSpeedInsights?.seoScore !== undefined) {
    seoScore = weightedAverage(seoScore, pageSpeedInsights.seoScore, 0.65);
  }

  return {
    performanceScore: clampScore(performanceScore),
    seoScore: clampScore(seoScore),
    uxScore: clampScore(uxScore),
    issues: unique(issues),
    opportunities: unique(opportunities),
  };
}

async function getPageSpeedInsights(
  url: string,
  fetcher: AnalysisFetch,
  options: WebsiteAnalysisOptions,
): Promise<PageSpeedInsightsResult | null> {
  if (!options.usePageSpeedInsights || !options.pageSpeedApiKey) {
    return null;
  }

  const apiUrl = new URL(
    "https://www.googleapis.com/pagespeedonline/v5/runPagespeed",
  );
  apiUrl.searchParams.set("url", url);
  apiUrl.searchParams.set("strategy", "mobile");
  apiUrl.searchParams.append("category", "performance");
  apiUrl.searchParams.append("category", "seo");
  apiUrl.searchParams.set("key", options.pageSpeedApiKey);

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  try {
    const response = await fetcher(apiUrl.toString(), {
      headers: { accept: "application/json" },
      redirect: "follow",
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const rawPayload = await response.text();
    const payload = JSON.parse(rawPayload) as {
      lighthouseResult?: {
        categories?: {
          performance?: { score?: number };
          seo?: { score?: number };
        };
      };
    };

    return {
      performanceScore: toScore(
        payload.lighthouseResult?.categories?.performance?.score,
      ),
      seoScore: toScore(payload.lighthouseResult?.categories?.seo?.score),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function buildBusinessImpactSummary(
  issues: readonly string[],
  opportunities: readonly string[],
): string {
  if (issues.length === 0) {
    return "The website presents a clear baseline for outreach, with no major homepage issues detected that would obviously limit business performance or customer conversion.";
  }

  const primaryOpportunities = opportunities.slice(0, 3).join(" ");

  return `Website issues may reduce search visibility, mobile engagement, and customer conversion. ${primaryOpportunities}`;
}

function buildUnavailableAnalysis(url: string, issue: string): WebsiteAnalysis {
  return {
    url,
    performanceScore: 0,
    seoScore: 0,
    uxScore: 0,
    issues: [issue],
    opportunities: [
      "Resolve access or URL issues before using this lead for personalized outreach.",
    ],
    businessImpactSummary:
      "The website could not be analyzed reliably, so it cannot yet support accurate personalization or confident business recommendations.",
  };
}

function normalizeWebsiteUrl(url: string): string | null {
  try {
    const candidate = new URL(url);

    if (!["http:", "https:"].includes(candidate.protocol)) {
      return null;
    }

    candidate.hash = "";
    return candidate.toString();
  } catch {
    return null;
  }
}

function extractFirstMatch(html: string, pattern: RegExp): string | null {
  const match = html.match(pattern);

  return match?.[1] ?? null;
}

function countMatches(html: string, pattern: RegExp): number {
  pattern.lastIndex = 0;
  const matches = html.match(pattern);
  pattern.lastIndex = 0;

  return matches?.length ?? 0;
}

function hasPattern(value: string, pattern: RegExp): boolean {
  pattern.lastIndex = 0;
  const hasMatch = pattern.test(value);
  pattern.lastIndex = 0;

  return hasMatch;
}

function stripHtml(value: string): string {
  return decodeHtmlText(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ");
}

function decodeHtmlText(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function toScore(value: number | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  return clampScore(value * 100);
}

function weightedAverage(
  ruleScore: number,
  apiScore: number,
  apiWeight: number,
): number {
  return ruleScore * (1 - apiWeight) + apiScore * apiWeight;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function getDefaultFetch(): AnalysisFetch | null {
  if (!globalThis.fetch) {
    return null;
  }

  return globalThis.fetch as AnalysisFetch;
}

export { analyzeWebsite };
