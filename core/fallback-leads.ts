export interface FallbackLeadTarget {
  country?: string;
  city?: string;
  industries?: readonly string[];
  maxLeads?: number;
}

export interface FallbackLead {
  id: string;
  url: string;
  website: string;
  email?: string;
  companyName: string;
  industry: string;
  phone?: string;
  address?: string;
  category?: string;
  source: "cached_fallback" | "inferred_fallback";
  fallbackUsed: true;
}

const DEFAULT_COUNTRY = "United States";
const DEFAULT_INDUSTRY = "business";
const DEFAULT_FALLBACK_COUNT = 5;

const CACHED_FALLBACK_LEADS: Record<
  string,
  Array<{
    companyName: string;
    website: string;
    category: string;
  }>
> = {
  "real estate": [
    {
      companyName: "Compass",
      website: "https://www.compass.com/",
      category: "real estate",
    },
    {
      companyName: "Coldwell Banker",
      website: "https://www.coldwellbanker.com/",
      category: "real estate",
    },
    {
      companyName: "Century 21",
      website: "https://www.century21.com/",
      category: "real estate",
    },
    {
      companyName: "Keller Williams",
      website: "https://www.kw.com/",
      category: "real estate",
    },
    {
      companyName: "Sotheby's International Realty",
      website: "https://www.sothebysrealty.com/",
      category: "real estate",
    },
    {
      companyName: "Berkshire Hathaway HomeServices",
      website: "https://www.berkshirehathawayhs.com/",
      category: "real estate",
    },
  ],
};

export function createFallbackLeads(
  target: FallbackLeadTarget = {},
  minimumCount = DEFAULT_FALLBACK_COUNT,
  excludedWebsites: readonly string[] = [],
): FallbackLead[] {
  const country = cleanToken(target.country) || DEFAULT_COUNTRY;
  const city = cleanToken(target.city);
  const industries =
    target.industries?.map(cleanToken).filter(Boolean) ?? [DEFAULT_INDUSTRY];
  const requestedCount = Math.max(
    minimumCount,
    target.maxLeads && target.maxLeads > 0
      ? Math.min(target.maxLeads, minimumCount)
      : minimumCount,
  );
  const excludedHosts = new Set(
    excludedWebsites.map(getHostname).filter((host): host is string => Boolean(host)),
  );
  const leads: FallbackLead[] = [];
  const seenHosts = new Set<string>();

  for (const industry of industries.length ? industries : [DEFAULT_INDUSTRY]) {
    const cached = CACHED_FALLBACK_LEADS[industry.toLowerCase()] ?? [];

    for (const row of cached) {
      if (leads.length >= requestedCount) break;

      const hostname = getHostname(row.website);
      if (!hostname || excludedHosts.has(hostname) || seenHosts.has(hostname)) {
        continue;
      }

      seenHosts.add(hostname);
      leads.push({
        id: `fallback-${slugify(row.companyName)}-${leads.length}`,
        url: normalizeWebsite(row.website),
        website: normalizeWebsite(row.website),
        email: inferEmailFromWebsite(row.website) ?? undefined,
        companyName: row.companyName,
        industry,
        address: [city, country].filter(Boolean).join(", "),
        category: row.category,
        source: "cached_fallback",
        fallbackUsed: true,
      });
    }
  }

  let syntheticIndex = 1;
  while (leads.length < requestedCount) {
    const industry = industries[(leads.length + syntheticIndex) % industries.length] ?? DEFAULT_INDUSTRY;
    const locationSlug = slugify(city || country || DEFAULT_COUNTRY);
    const industrySlug = slugify(industry || DEFAULT_INDUSTRY);
    const website = `https://${locationSlug}-${industrySlug}-services-${syntheticIndex}.com/`;
    const hostname = getHostname(website);

    syntheticIndex += 1;
    if (!hostname || excludedHosts.has(hostname) || seenHosts.has(hostname)) {
      continue;
    }

    seenHosts.add(hostname);
    leads.push({
      id: `fallback-${industrySlug}-${syntheticIndex}`,
      url: website,
      website,
      email: inferEmailFromWebsite(website) ?? undefined,
      companyName: `${titleCase(industry)} Services ${syntheticIndex - 1}`,
      industry,
      address: [city, country].filter(Boolean).join(", "),
      category: industry,
      source: "inferred_fallback",
      fallbackUsed: true,
    });
  }

  return leads;
}

export function inferEmailFromWebsite(
  website: string | null | undefined,
  localPart = "info",
): string | null {
  const hostname = getHostname(website);
  if (!hostname) return null;

  return `${localPart}@${hostname}`;
}

function cleanToken(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeWebsite(value: string): string {
  try {
    const parsed = new URL(value);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return value;
  }
}

function getHostname(value: string | null | undefined): string | null {
  if (!value) return null;

  try {
    return new URL(value).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "business";
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}
