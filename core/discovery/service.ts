import { targetingConfig } from "../../config/targeting.config";
import { validateBusinessWebsiteForLead } from "../lead-validation";

type DiscoverySource =
  | "search_api"
  | "business_directory"
  | "industry_keyword_search";

interface LeadDiscoveryResult {
  url: string;
  source: string;
  industryMatch: boolean;
  countryMatch: boolean;
}

interface LeadDiscoveryOptions {
  country?: string;
  industries?: readonly string[];
  limit?: number;
}

interface LeadSearchQuery {
  query: string;
  country: string;
  industry: string;
  source: DiscoverySource;
}

type IntentScore = {
  score: number;
  geoMatch: boolean;
  industryMatch: boolean;
  intentStrength: number;
};

type DiscoveryCandidateCategory =
  | "business"
  | "blog"
  | "news_site"
  | "directory"
  | "marketplace"
  | "forum"
  | "social_media_page"
  | "personal_site"
  | "portfolio_only_site"
  | "job_board"
  | "review_site"
  | "non_business_page"
  | "random_site";

interface StructuredDiscoveryCandidate {
  url: string;
  source: DiscoverySource;
  query: string;
  country: string;
  industries: readonly string[];
  businessType?: string;
  category: DiscoveryCandidateCategory;
}

const SEARCH_QUERY_PATTERNS = [
  "{industry} companies in {country}",
  "{industry} agencies in {country}",
  "{industry} firms in {country}",
  "{industry} service companies in {country}",
] as const;

const REAL_ESTATE_BUSINESS_TYPE_QUERIES = [
  "real estate brokerages in {country}",
  "property management companies in {country}",
  "commercial real estate companies in {country}",
  "real estate developers in {country}",
  "real estate investment companies in {country}",
  "mortgage brokers in {country}",
  "title companies in {country}",
  "home inspection companies in {country}",
  "real estate photography companies in {country}",
] as const;

const EXCLUDED_DOMAIN_PARTS = [
  "blog",
  "news",
  "forum",
  
  "blogspot",
"wordpress.com",
"medium",
"substack",
  
  "reddit",
  "medium",
  "substack",
  "facebook",
  "linkedin",
  "twitter",
  "youtube",
  "wikipedia",
  "yelp",
  "glassdoor",
  "indeed",
] as const;

const BUSINESS_DOMAIN_SIGNALS = [
  "realty",
  "realestate",
  "homes",
  "properties",
  "property",
  "mortgage",
  "title",
  "commercial",
  "compass",
  "remax",
  "coldwellbanker",
  "century21",
  "kw",
  "sothebysrealty",
  "berkshirehathawayhs",
  "elliman",
  "corcoran",
  "greystar",
  "cbre",
  "jll",
  "drhorton",
  "prologis",
  "firstam",
  "fntic",
  "pillartopost",
] as const;


function seed(query: string): StructuredDiscoveryCandidate {
  return {
    url: `https://placeholder.local/${encodeURIComponent(query)}`,
    source: "search_api",
    query,
    country: "United States",
    industries: ["real estate"],
    category: "business",
  };
}

function excluded(
  url: string,
  source: DiscoverySource,
  query: string,
  category: DiscoveryCandidateCategory,
): StructuredDiscoveryCandidate {
  return {
    url,
    source,
    query,
    country: "United States",
    industries: ["real estate"],
    category,
  };
}



const STRUCTURED_DISCOVERY_CANDIDATES: readonly StructuredDiscoveryCandidate[] = [
  // only safe static exclusions (keeps filtering stable)
];


async function discoverLeads(
  options: LeadDiscoveryOptions = {},
): Promise<LeadDiscoveryResult[]> {
  const country = options.country ?? targetingConfig.defaultCountry;

  const industries =
    options.industries?.length
      ? options.industries
      : targetingConfig.defaultIndustries;

  const searchQueries = buildLeadSearchQueries(country, industries);

  const limit =
    options.limit === undefined ? undefined : Math.max(0, options.limit);

  const discoveredHostnames = new Set<string>();

  // 🟢 STATIC LEADS (now strictly filtered)
  const staticLeads = STRUCTURED_DISCOVERY_CANDIDATES
    .filter(isAllowedBusinessCandidate)
    .filter((candidate) => {
  const score = matchesGeneratedDiscoveryIntent(candidate, searchQueries);
return score.score >= 40;
})
    .map((candidate) => ({
      url: candidate.url,
      source: candidate.source,
      industryMatch: hasIndustryMatch(candidate, industries),
      countryMatch: normalize(candidate.country) === normalize(country),
    }))
    .filter(({ url, industryMatch, countryMatch }) => {
      if (!industryMatch) return false;
      

      const hostname = getHostname(url);
      if (!hostname || discoveredHostnames.has(hostname)) return false;

      discoveredHostnames.add(hostname);
      return true;
    });

  // 🟡 DYNAMIC LEADS
  let dynamicLeads: LeadDiscoveryResult[] = [];

  try {
    dynamicLeads = await fetchSearchResults(searchQueries);
  } catch (err) {
    console.log("[DISCOVERY] Dynamic search failed, using static only");
  }

  const verifiedDynamicLeads = dynamicLeads.filter((lead) => {
  const validation = validateBusinessWebsiteForLead(lead.url);
  if (!validation.valid) return false;

  const hostname = getHostname(lead.url);
  if (!hostname) return false;

  // duplicate protection (good, keep early)
  if (discoveredHostnames.has(hostname)) return false;
  discoveredHostnames.add(hostname);

  // soft domain risk signals (DO NOT hard block)
  const domainRisk =
    (isClearlyNonBusinessDomain(lead.url) ? 1 : 0) +
    (hasExcludedDomainSignal(lead.url) ? 1 : 0);

  (lead as any).domainRisk = domainRisk;

  // country logic (FIXED → soft enforcement)
  const detectedCountry = (lead as any).country as string | undefined;

  const countryMatch = detectedCountry
    ? normalize(detectedCountry) === normalize(country)
    : true; // IMPORTANT FIX: unknown country is allowed

  if (detectedCountry && !countryMatch) return false;

  // ALWAYS return true here (critical fix)
  return true;
});

  // 🟢 PRIORITY MERGE (DYNAMIC FIRST)
  const merged = deduplicate([
    ...verifiedDynamicLeads,
    ...staticLeads,
  ]);

  return typeof limit === "number"
    ? merged.slice(0, limit)
    : merged;
}



function buildLeadSearchQueries(
  country: string = targetingConfig.defaultCountry,
  industries: readonly string[] = targetingConfig.defaultIndustries,
): LeadSearchQuery[] {
  return industries.flatMap((industry) =>
  SEARCH_QUERY_PATTERNS.map((pattern) => ({
    query: pattern
      .replace("{industry}", industry)
      .replace("{country}", country)
      + ` services companies contact`,
    country,
    industry,
    source: "search_api" as const,
  })),
);
}

function business(
  url: string,
  source: DiscoverySource,
  query: string,
  businessType: string,
): StructuredDiscoveryCandidate {
  return {
    url,
    source,
    query,
    country: "United States",
    industries: ["real estate"],
    businessType,
    category: "business",
  };
}



function isAllowedBusinessCandidate(
  candidate: StructuredDiscoveryCandidate,
): boolean {
  // 1. Only process business candidates
 if (candidate.category === "non_business_page") {
  return false;
}

// everything else is allowed into scoring system

  // 2. Reject fake / non-business / junk domains
  if (isClearlyNonBusinessDomain(candidate.url)) {
    return false;
  }

  // 3. Reject known bad signals (blogs, forums, directories, etc.)
  if (hasExcludedDomainSignal(candidate.url)) {
    return false;
  }

 // do NOT hard block weak business signal
const domainBoost = hasBusinessDomainSignal(candidate.url) ? 10 : 0;
  

  // 5. If businessType exists, enforce allowed types
  if (candidate.businessType) {
    const isAllowed = targetingConfig.allowedBusinessTypes.includes(
      candidate.businessType as (typeof targetingConfig.allowedBusinessTypes)[number],
    );

    if (!isAllowed) {
      return false;
    }
  }

  return true;
}

function buildIndustryKeywordQueries(
  country: string,
  industry: string,
): LeadSearchQuery[] {
  if (normalize(industry) !== "real estate") {
    return [];
  }

  return SEARCH_QUERY_PATTERNS.map((pattern) => ({
  query: pattern
    .replace("{industry}", industry)
    .replace("{country}", country)
    + ` companies services contact`,
  country,
  industry,
  source: "industry_keyword_search" as const,
}));
}

function isExcludedCategory(category: DiscoveryCandidateCategory): boolean {
  return (
    category !== "business" &&
    targetingConfig.excludedCategories.some(
      (excludedCategory: string) => excludedCategory === category,
    )
  );
}

function matchesGeneratedDiscoveryIntent(
  candidate: StructuredDiscoveryCandidate,
  searchQueries: readonly LeadSearchQuery[],
): IntentScore {
  if (candidate.url.includes("placeholder.local")) {
    return { score: 0, geoMatch: false, industryMatch: false, intentStrength: 0 };
  }

  if (candidate.category !== "business") {
    return { score: 0, geoMatch: false, industryMatch: false, intentStrength: 0 };
  }

  let bestScore = 0;
  let geoMatch = false;
  let industryMatch = false;
  let intentStrength = 0;

  for (const { country, industry, query } of searchQueries) {
    const q = normalize(query);

    const hasStrongIntent =
      q.includes("companies") ||
      q.includes("firms") ||
      q.includes("agencies") ||
      q.includes("services");

    const geo = normalize(country) === normalize(candidate.country);

    const indMatch = candidate.industries.some(
      (candidateIndustry) =>
        normalize(candidateIndustry) === normalize(industry),
    );

    let score = 0;

    // 🌍 GEO weight (very important)
    if (geo) {
      score += 35;
      geoMatch = true;
    }

    // 🏢 Industry weight
    if (indMatch) {
      score += 35;
      industryMatch = true;
    }

    // 🎯 Intent strength
    if (hasStrongIntent) {
      score += 20;
      intentStrength += 1;
    }

    // 🧠 category safety bonus
    if (candidate.category === "business") {
      score += 10;
    }

    bestScore = Math.max(bestScore, score);
  }

  return {
    score: bestScore,
    geoMatch,
    industryMatch,
    intentStrength,
  };
}


function hasIndustryMatch(
  candidate: StructuredDiscoveryCandidate,
  industries: readonly string[],
): boolean {
  // 🚫 must be business candidate to count as valid match
  if (candidate.category !== "business") {
    return false;
  }

  const candidateIndustries = new Set(candidate.industries.map(normalize));

  return industries.some((industry) =>
    candidateIndustries.has(normalize(industry)),
  );
}

function hasExcludedDomainSignal(url: string): boolean {
  const hostname = getHostname(url);

  if (!hostname) {
    return true;
  }

  return EXCLUDED_DOMAIN_PARTS.some((part) => hostname.includes(part));
}

function hasBusinessDomainSignal(url: string): boolean {
  const hostname = getHostname(url);

  if (!hostname) return false;

  // weak signal = don't hard-block
  return BUSINESS_DOMAIN_SIGNALS.some((signal) =>
    hostname.includes(signal)
  );
}

function isClearlyNonBusinessDomain(url: string): boolean {
  const hostname = getHostname(url);

  if (!hostname) {
    return true;
  }

  const blockedDomains = [
    "dictionary.com",
    "merriam-webster.com",
    "cambridge.org",
    "thefreedictionary.com",
    "yourdictionary.com",
    "collinsdictionary.com",
    "usdictionary.com",
    "property24.com",
    "schemas.live.com",
    "go.microsoft.com",
  ];

  return blockedDomains.some(
    (domain) =>
      hostname === domain || hostname.endsWith(`.${domain}`)
  );
}


function getHostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export { discoverLeads, buildLeadSearchQueries };



type Lead = {
  url: string;
  source: string;
  industryMatch: boolean;
  countryMatch: boolean;
};

async function fetchSearchResults(
  queries: LeadSearchQuery[],
): Promise<Lead[]> {
  console.log(`[DISCOVERY] Real search required for ${queries.length} queries`);
  console.log(`[DISCOVERY] ERROR: Mock search disabled in production mode`);
  return [];
}

function deduplicate(leads: Lead[]): Lead[] {
  const seen = new Set<string>();

  return leads.filter((lead) => {
    try {
      const hostname = new URL(lead.url).hostname;

      if (seen.has(hostname)) return false;

      seen.add(hostname);
      return true;
    } catch {
      return false;
    }
  });
}
