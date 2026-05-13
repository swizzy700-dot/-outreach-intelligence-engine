import { targetingConfig } from "../../config/targeting.config";
import { validateBusinessWebsiteForLead } from "../lead-validation";
const SEARCH_QUERY_PATTERNS = [
    "{industry} companies in {country}",
    "{industry} agencies in {country}",
    "{industry} firms in {country}",
    "{industry} service companies in {country}",
];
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
];
const EXCLUDED_DOMAIN_PARTS = [
    "blog",
    "news",
    "forum",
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
];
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
];
const STRUCTURED_DISCOVERY_CANDIDATES = [
    business("https://www.compass.com", "search_api", "real estate companies in United States", "real_estate_brokerage"),
    business("https://www.remax.com", "search_api", "real estate agencies in United States", "real_estate_agency"),
    business("https://www.coldwellbanker.com", "search_api", "real estate firms in United States", "real_estate_brokerage"),
    business("https://www.century21.com", "search_api", "real estate agencies in United States", "real_estate_agency"),
    business("https://www.kw.com", "business_directory", "real estate brokerage directory United States", "real_estate_brokerage"),
    business("https://www.sothebysrealty.com", "business_directory", "luxury real estate firms in United States", "real_estate_brokerage"),
    business("https://www.berkshirehathawayhs.com", "industry_keyword_search", "residential real estate companies in United States", "real_estate_brokerage"),
    business("https://www.elliman.com", "industry_keyword_search", "real estate firms in United States", "real_estate_brokerage"),
    business("https://www.corcoran.com", "industry_keyword_search", "real estate agencies in United States", "real_estate_agency"),
    business("https://www.greystar.com", "search_api", "property management companies in United States", "property_management_company"),
    business("https://www.cbre.com", "search_api", "commercial real estate companies in United States", "commercial_real_estate_company"),
    business("https://www.us.jll.com", "search_api", "commercial real estate firms in United States", "commercial_real_estate_company"),
    business("https://www.drhorton.com", "industry_keyword_search", "real estate developers in United States", "real_estate_developer"),
    business("https://www.prologis.com", "industry_keyword_search", "real estate investment companies in United States", "real_estate_investment_company"),
    business("https://www.firstam.com", "business_directory", "title companies in United States", "title_company"),
    business("https://www.fntic.com", "business_directory", "title companies in United States", "title_company"),
    business("https://pillartopost.com", "industry_keyword_search", "home inspection companies in United States", "home_inspection_company"),
    excluded("https://www.biggerpockets.com/blog", "search_api", "real estate blogs in United States", "blog"),
    excluded("https://www.reddit.com/r/RealEstate", "industry_keyword_search", "real estate forum United States", "forum"),
    excluded("https://www.nytimes.com/section/realestate", "search_api", "real estate news United States", "news_site"),
];
async function discoverLeads(options = {}) {
    const country = options.country ?? targetingConfig.defaultCountry;
    const industries = options.industries && options.industries.length > 0
        ? options.industries
        : targetingConfig.defaultIndustries;
    const searchQueries = buildLeadSearchQueries(country, industries);
    const limit = options.limit === undefined ? undefined : Math.max(0, options.limit);
    const discoveredHostnames = new Set();
    // 🟢 STATIC LEADS PIPELINE (your existing system)
    const staticLeads = STRUCTURED_DISCOVERY_CANDIDATES
        .filter(isAllowedBusinessCandidate)
        .filter((candidate) => matchesGeneratedDiscoveryIntent(candidate, searchQueries))
        .map((candidate) => ({
        url: candidate.url,
        source: candidate.source,
        industryMatch: hasIndustryMatch(candidate, industries),
        countryMatch: normalize(candidate.country) === normalize(country),
    }))
        .filter(({ url, industryMatch, countryMatch }) => {
        if (!industryMatch || !countryMatch)
            return false;
        const hostname = getHostname(url);
        if (!hostname || discoveredHostnames.has(hostname))
            return false;
        discoveredHostnames.add(hostname);
        return true;
    });
    // 🟡 DYNAMIC LEADS (safe fallback for now)
    let dynamicLeads = [];
    try {
        dynamicLeads = await fetchSearchResults(searchQueries);
    }
    catch (err) {
        console.log("[DISCOVERY] Dynamic search failed, using static only");
    }
    // 🟢 MERGE + DEDUPLICATE
    const verifiedDynamicLeads = dynamicLeads.filter((lead) => {
        const validation = validateBusinessWebsiteForLead(lead.url);
        if (!validation.valid) {
            console.log(`[DISCOVERY] Rejected dynamic result ${lead.url}: ${validation.reason}`);
            return false;
        }
        return true;
    });
    const merged = deduplicate([...staticLeads, ...verifiedDynamicLeads]);
    return typeof limit === "number" ? merged.slice(0, limit) : merged;
}
function buildLeadSearchQueries(country = targetingConfig.defaultCountry, industries = targetingConfig.defaultIndustries) {
    return industries.flatMap((industry) => [
        ...SEARCH_QUERY_PATTERNS.map((pattern) => ({
            query: pattern
                .replace("{industry}", industry)
                .replace("{country}", country),
            country,
            industry,
            source: "search_api",
        })),
        ...buildIndustryKeywordQueries(country, industry),
    ]);
}
function business(url, source, query, businessType) {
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
function excluded(url, source, query, category) {
    return {
        url,
        source,
        query,
        country: "United States",
        industries: ["real estate"],
        category,
    };
}
function isAllowedBusinessCandidate(candidate) {
    if (isExcludedCategory(candidate.category) ||
        candidate.category !== "business") {
        return false;
    }
    // Type guard: ensure businessType is defined and matches allowed types
    if (!candidate.businessType) {
        return false;
    }
    // Type-safe check: cast through unknown to validate against allowedBusinessTypes
    const isAllowed = targetingConfig.allowedBusinessTypes.includes(candidate.businessType);
    if (!isAllowed) {
        return false;
    }
    if (hasExcludedDomainSignal(candidate.url)) {
        return false;
    }
    return hasBusinessDomainSignal(candidate.url);
}
function buildIndustryKeywordQueries(country, industry) {
    if (normalize(industry) !== "real estate") {
        return [];
    }
    return REAL_ESTATE_BUSINESS_TYPE_QUERIES.map((pattern) => ({
        query: pattern.replace("{country}", country),
        country,
        industry,
        source: "industry_keyword_search",
    }));
}
function isExcludedCategory(category) {
    return (category !== "business" &&
        targetingConfig.excludedCategories.some((excludedCategory) => excludedCategory === category));
}
function matchesGeneratedDiscoveryIntent(candidate, searchQueries) {
    return searchQueries.some(({ country, industry }) => normalize(country) === normalize(candidate.country) &&
        candidate.industries.some((candidateIndustry) => normalize(candidateIndustry) === normalize(industry)));
}
function hasIndustryMatch(candidate, industries) {
    const candidateIndustries = new Set(candidate.industries.map(normalize));
    return industries.some((industry) => candidateIndustries.has(normalize(industry)));
}
function hasExcludedDomainSignal(url) {
    const hostname = getHostname(url);
    if (!hostname) {
        return true;
    }
    return EXCLUDED_DOMAIN_PARTS.some((part) => hostname.includes(part));
}
function hasBusinessDomainSignal(url) {
    const hostname = getHostname(url);
    if (!hostname) {
        return false;
    }
    return BUSINESS_DOMAIN_SIGNALS.some((signal) => hostname.includes(signal));
}
function getHostname(url) {
    try {
        return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    }
    catch {
        return null;
    }
}
function normalize(value) {
    return value.trim().toLowerCase();
}
export { discoverLeads, buildLeadSearchQueries };
async function fetchSearchResults(queries) {
    console.log(`[DISCOVERY] Real search required for ${queries.length} queries`);
    console.log(`[DISCOVERY] ERROR: Mock search disabled in production mode`);
    return [];
}
function deduplicate(leads) {
    const seen = new Set();
    return leads.filter((lead) => {
        try {
            const hostname = new URL(lead.url).hostname;
            if (seen.has(hostname))
                return false;
            seen.add(hostname);
            return true;
        }
        catch {
            return false;
        }
    });
}
