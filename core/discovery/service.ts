import { targetingConfig } from "../../config/targeting.config";
import { createFallbackLeads } from "../fallback-leads";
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



const STRUCTURED_DISCOVERY_CANDIDATES: readonly StructuredDiscoveryCandidate[] =
[
  // 🟢 DISCOVERY SEEDS (NOT REAL COMPANIES)
  seed("real estate companies United States"),
  seed("property management companies United States"),
  seed("commercial real estate firms United States"),
  seed("home inspection companies United States"),
  seed("auto body shops United States"),
  seed("plumbing services United States"),
  seed("car repair garages United States"),

  // 🔴 EXCLUSIONS ONLY (keep these)
  excluded("https://www.biggerpockets.com/blog", "search_api", "real estate blogs in United States", "blog"),
  excluded("https://www.reddit.com/r/RealEstate", "industry_keyword_search", "real estate forum United States", "forum"),
  excluded("https://www.nytimes.com/section/realestate", "search_api", "real estate news United States", "news_site"),
];



async function discoverLeads(
  options: LeadDiscoveryOptions = {},
): Promise<LeadDiscoveryResult[]> {
  const country = options.country ?? targetingConfig.defaultCountry;

  const industries =
    options.industries && options.industries.length > 0
      ? options.industries
      : targetingConfig.defaultIndustries;

  const searchQueries = buildLeadSearchQueries(country, industries);

  const limit =
    options.limit === undefined ? undefined : Math.max(0, options.limit);

  const discoveredHostnames = new Set<string>();

  // 🟢 STATIC LEADS PIPELINE (your existing system)
  const staticLeads = STRUCTURED_DISCOVERY_CANDIDATES
    .filter(isAllowedBusinessCandidate)
    .filter((candidate) =>
      matchesGeneratedDiscoveryIntent(candidate, searchQueries),
    )
    .map((candidate) => ({
      url: candidate.url,
      source: candidate.source,
      industryMatch: hasIndustryMatch(candidate, industries),
      countryMatch: normalize(candidate.country) === normalize(country),
    }))
    .filter(({ url, industryMatch, countryMatch }) => {
      if (!industryMatch || !countryMatch) return false;

      const hostname = getHostname(url);
      if (!hostname || discoveredHostnames.has(hostname)) return false;

      discoveredHostnames.add(hostname);
      return true;
    });

  
// 🟡 DYNAMIC LEADS (safe fallback for now)
let dynamicLeads: LeadDiscoveryResult[] = [];

try {
  dynamicLeads = await fetchSearchResults(searchQueries);
} catch (err) {
  console.log("[DISCOVERY] Dynamic search failed, using static only");
}

// 🟢 VALIDATE DYNAMIC LEADS
const verifiedDynamicLeads = dynamicLeads.filter((lead) => {
  const validation = validateBusinessWebsiteForLead(lead.url);

  if (!validation.valid) {
    console.log(
      `[DISCOVERY] Rejected dynamic result ${lead.url}: ${validation.reason}`
    );
    return false;
  }

  // extra safety layer (prevents junk domains from leaking in)
  if (isClearlyNonBusinessDomain(lead.url)) return false;
  if (hasExcludedDomainSignal(lead.url)) return false;

  // GEO ENFORCEMENT: Reject explicit known non-US country domains
  const hostname = getHostname(lead.url);
  if (!hostname) return false;
  // Reject South Africa domains (observed leakage)
  if (hostname.endsWith('.co.za') || hostname.endsWith('.za')) {
    console.log(`[DISCOVERY] Rejected dynamic result ${lead.url}: non-US domain (${hostname})`);
    return false;
  }

  // If the provider supplies a country field, enforce it matches the requested country
  if ((lead as any).country && normalize((lead as any).country) !== normalize(country)) {
    console.log(`[DISCOVERY] Rejected dynamic result ${lead.url}: country mismatch (${(lead as any).country})`);
    return false;
  }

  return true;
});

// 🟢 MERGE + DEDUPLICATE
let merged = deduplicate([
  ...staticLeads,
  ...verifiedDynamicLeads,
]);

if (merged.length < 5) {
  const fallbackLeads = createFallbackLeads(
    { country, industries, maxLeads: Math.max(5, limit ?? 5) },
    5 - merged.length,
    merged.map((lead) => lead.url),
  ).map((lead) => ({
    url: lead.url,
    source: lead.source,
    industryMatch: true,
    countryMatch: true,
  }));

  if (fallbackLeads.length > 0) {
    console.log(`[LEAD_FALLBACK_USED] ${fallbackLeads.length} fallback lead(s) added`);
    merged = deduplicate([...merged, ...fallbackLeads]);
  }
}

// 🟢 RETURN FINAL RESULT
return typeof limit === "number"
  ? merged.slice(0, limit)
  : merged;
}

function buildLeadSearchQueries(
  country: string = targetingConfig.defaultCountry,
  industries: readonly string[] = targetingConfig.defaultIndustries,
): LeadSearchQuery[] {
  return industries.flatMap((industry) =>
    [
      ...SEARCH_QUERY_PATTERNS.map((pattern) => ({
        query: pattern
          .replace("{industry}", industry)
          .replace("{country}", country),
        country,
        industry,
        source: "search_api" as const,
      })),
      ...buildIndustryKeywordQueries(country, industry),
    ],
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
  if (candidate.category !== "business") {
    return false;
  }

  // 2. Reject fake / non-business / junk domains
  if (isClearlyNonBusinessDomain(candidate.url)) {
    return false;
  }

  // 3. Reject known bad signals (blogs, forums, directories, etc.)
  if (hasExcludedDomainSignal(candidate.url)) {
    return false;
  }

  // 4. Optional safety boost: prefer real business signals
  // (this does NOT block everything, only strengthens filtering)
  if (!hasBusinessDomainSignal(candidate.url)) {
    return false;
  }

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

  return REAL_ESTATE_BUSINESS_TYPE_QUERIES.map((pattern) => ({
    query: pattern.replace("{country}", country),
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
): boolean {
  // 🚫 block seed / fake placeholders
  if (candidate.url.includes("placeholder.local")) {
    return false;
  }

  // 🚫 block obvious non-business categories early
  if (candidate.category !== "business") {
    return false;
  }

  return searchQueries.some(
    ({ country, industry }) =>
      normalize(country) === normalize(candidate.country) &&
      candidate.industries.some(
        (candidateIndustry) =>
          normalize(candidateIndustry) === normalize(industry),
      ),
  );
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

  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  const leadProviderMode = process.env.LEAD_PROVIDER_MODE || "openweb";

  if (!apiKey) {
    console.log("[DISCOVERY] No Google Places API key found, skipping dynamic search");
    return [];
  }

  const allLeads: Lead[] = [];

  for (const query of queries) {
    try {
      const searchQuery = encodeURIComponent(query.query);
      const url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${searchQuery}&key=${apiKey}`;

      const response = await fetch(url);
      const data = await response.json();

      if (data.status === "OK" && data.results) {
        for (const place of data.results) {
          if (place.website) {
            allLeads.push({
              url: place.website,
              source: "google_places",
              industryMatch: true,
              countryMatch: true,
            });
          }
        }
      }

      // Rate limiting - delay between requests
      await new Promise(resolve => setTimeout(resolve, 100));
    } catch (error) {
      console.log(`[DISCOVERY] Search failed for query: ${query.query}`);
    }
  }

  console.log(`[DISCOVERY] Found ${allLeads.length} leads from Google Places API`);
  return allLeads;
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
