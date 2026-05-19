// REAL LEAD DISCOVERY SERVICE - CLEAN VERSION
// ============================================

import {
  extractEmailCandidates,
  selectBusinessEmailForWebsite,
  validateBusinessWebsiteForLead,
  validateBusinessWebsiteForDiscovery,
  validateLeadValidationGate,
} from "./lead-validation";
import { addLog } from "../api/services/campaign.service";
import {
  buildSerpClusterKey,
  type CycleDiversityReport,
  CycleDiversityTracker,
  getQueryStructureFingerprint,
  getRootDomainFromHostname,
  STALL_OVERLAP_STREAK_THRESHOLD,
} from "./discovery-diversity";
import { createFallbackLeads } from "./fallback-leads";

// ============================================
// LEAD PROVIDER INTERFACE
// ============================================

export interface LeadProvider {
  search(query: string, location?: string, abortSignal?: AbortSignal): Promise<BusinessListing[]>;
  name: string;
  requiresApiKey: boolean;
}

export interface BusinessListing {
  name: string;
  website: string;
  address: string;
  category: string;
  phone?: string;
  source: string;
  score?: number;
}

export interface DiscoveredLead {
  id: string;
  url: string;
  website: string;
  email?: string;
  companyName?: string;
  industry?: string;
  phone?: string;
  address?: string;
  category?: string;
  source?: string;
  fallbackUsed?: boolean;
}

export interface LeadTarget {
  country: string;
  city?: string;
  industries: string[];
  keywords?: string[];
  maxLeads?: number;
}

type SerpResult = {
  name: string;
  url: string;
  website: string;
  address: string;
  category: string;
  phone: string;
  sourceQuery?: string;
  sourceStrategy?: string;
};

type AnchorCandidate = {
  href: string;
  text: string;
  className: string;
  rel: string;
  ariaLabel: string;
};

export const MIN_CYCLE_DOMAINS = 5;
export const TARGET_CYCLE_DOMAINS = 20;
const MAX_DISCOVERY_EXPANSION_ROUNDS = 1;

type ExpansionStrategy =
  | "query_mutation"
  | "geography_shift"
  | "intent_shift"
  | "industry_synonym"
  | "cross_industry";

const EXPANSION_STRATEGY_ORDER: readonly ExpansionStrategy[] = [
  "query_mutation",
  "geography_shift",
  "intent_shift",
  "industry_synonym",
  "cross_industry",
];

type LeadSearchContext = {
  city?: string;
  country?: string;
  industries?: string[];
  diversity?: CycleDiversityTracker;
  broadenGeography?: boolean;
};

const INDUSTRY_SYNONYMS: Record<string, readonly string[]> = {
  construction: [
    "building contractor",
    "general contractor",
    "construction company",
    "commercial builder",
  ],
  "real estate": [
    "property management company",
    "real estate brokerage",
    "realty firm",
    "commercial real estate",
  ],
  manufacturing: [
    "industrial manufacturer",
    "production company",
    "factory company",
  ],
  saas: ["software company", "b2b saas", "cloud software company"],
  plumbing: ["plumbing contractor", "plumbing services company"],
  restaurant: ["restaurant group", "dining company official website"],
  dentist: ["dental clinic", "dental practice company"],
};

const CROSS_INDUSTRY_RELATED: Record<string, readonly string[]> = {
  construction: ["roofing contractor", "HVAC company", "electrical contractor"],
  "real estate": ["property management", "home inspection company", "mortgage broker"],
  manufacturing: ["logistics company", "industrial supply company"],
  saas: ["technology consulting company", "IT services company"],
  plumbing: ["home services company", "contractor company"],
};

const SERP_NOISE_HOST_SUFFIXES = [
  "bing.com",
  "google.com",
  "duckduckgo.com",
  "brave.com",
  "yahoo.com",
  "yelp.com",
  "tripadvisor.com",
  "yellowpages.com",
  "angi.com",
  "houzz.com",
  "facebook.com",
  "linkedin.com",
  "instagram.com",
  "wikipedia.org",
  "reddit.com",
  "microsoft.com",
  "schemas.live.com",
  "live.com",
];

const SERP_NOISE_PATH_MARKERS = [
  "/ck/a",
  "/search",
  "/images/search",
  "/videos/search",
  "/maps",
  "/shop/",
  "/news/search",
];

const SERP_ASSET_EXTENSIONS = [
  ".css",
  ".js",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".woff",
  ".woff2",
];

// ============================================
// OPEN WEB LEAD PROVIDER - CLEAN VERSION
// ============================================

class OpenWebLeadProvider implements LeadProvider {
  name = "Open Web";
  requiresApiKey = false;
  
  private seenDomains = new Set<string>();

  async search(
    query: string,
    location?: string,
    abortSignal?: AbortSignal,
    context: LeadSearchContext = {},
  ): Promise<BusinessListing[]> {
    console.log(`[SEARCH] Starting search: "${query}" in "${location || "anywhere"}"`);

    if (abortSignal?.aborted) {
      console.log(`[SEARCH] Aborted before search`);
      return [];
    }

    const diversity = context.diversity ?? new CycleDiversityTracker();
    const searchContext: LeadSearchContext = {
      city: context.city,
      country: context.country ?? location,
      industries: context.industries,
      diversity,
    };

    const usedQueries = new Set<string>();
    const rawResults: SerpResult[] = [];

    const runQueryBatch = async (queries: readonly string[], reason: string) => {
      for (const searchQuery of queries) {
        if (abortSignal?.aborted) return;
        if (rawResults.length >= 150) return;

        const normalizedQuery = searchQuery.trim().toLowerCase();
        if (!normalizedQuery || usedQueries.has(normalizedQuery)) continue;

        if (diversity.shouldSkipQuery(searchQuery)) {
          console.log(
            `[DIVERSITY] Skipping repeated query shape — escalating (${getQueryStructureFingerprint(searchQuery)})`,
          );
          continue;
        }

        usedQueries.add(normalizedQuery);
        diversity.recordQueryAttempt(searchQuery);

        try {
          const parsed = await this.searchWeb(searchQuery, abortSignal);
          const filtered = this.filterAndDeduplicateSerpResults(parsed).map((row) => ({
            ...row,
            sourceQuery: searchQuery,
            sourceStrategy: reason,
          }));
          if (filtered.length === 0 && parsed.length > 0) {
            console.log(`[SERP FILTER] Rejection signal → new query (${reason})`);
          }
          rawResults.push(...filtered);
          if (filtered.length > 0) {
            console.log(`[SEARCH] [${reason}] "${searchQuery}" → +${filtered.length} domain(s)`);
          }
          await new Promise((resolve) => setTimeout(resolve, 700));
        } catch (error: any) {
          console.log(`[SEARCH] Search failed for "${searchQuery}": ${error.message}`);
        }
      }
    };

    await runQueryBatch(this.buildSearchQueries(query, location), "initial");
    diversity.recordStrategy("initial");

    let finalLeads = this.processRawResults(rawResults, query, location, diversity);
    let strategyIndex = 0;

    while (
      finalLeads.length < MIN_CYCLE_DOMAINS &&
      strategyIndex < MAX_DISCOVERY_EXPANSION_ROUNDS &&
      !abortSignal?.aborted
    ) {
      if (diversity.stallRecoveryActive) {
        strategyIndex = EXPANSION_STRATEGY_ORDER.indexOf("cross_industry");
        if (strategyIndex < 0) strategyIndex = EXPANSION_STRATEGY_ORDER.length - 1;
        diversity.markCrossIndustryPass();
        searchContext.broadenGeography = true;
      }

      const strategy = EXPANSION_STRATEGY_ORDER[strategyIndex];
      strategyIndex += 1;

      console.log(
        `[YIELD LOCK] ${finalLeads.length}/${MIN_CYCLE_DOMAINS} domains — strategy ${strategyIndex}/${MAX_DISCOVERY_EXPANSION_ROUNDS}: ${strategy}`,
      );

      if (strategy === "cross_industry") {
        diversity.markCrossIndustryPass();
      }

      const hostsBefore = new Set(
        finalLeads.map((lead) => {
          try {
            return new URL(lead.website).hostname;
          } catch {
            return "";
          }
        }).filter(Boolean),
      );

      const expansionQueries = this.getQueriesForStrategy(
        strategy,
        query,
        location,
        searchContext,
        strategyIndex,
      );

      await runQueryBatch(expansionQueries, strategy);
      finalLeads = this.processRawResults(rawResults, query, location, diversity);

      const newHosts = finalLeads
        .map((lead) => {
          try {
            return new URL(lead.website).hostname;
          } catch {
            return "";
          }
        })
        .filter((host): host is string => Boolean(host) && !hostsBefore.has(host));

      const overlapStreak = diversity.recordExpansionOverlap(newHosts);
      if (overlapStreak >= STALL_OVERLAP_STREAK_THRESHOLD) {
        diversity.triggerStallRecovery();
      }
    }

    if (finalLeads.length >= MIN_CYCLE_DOMAINS) {
      console.log(
        `[YIELD LOCK] SATISFIED — ${finalLeads.length} valid domain(s) (target ${MIN_CYCLE_DOMAINS}–${TARGET_CYCLE_DOMAINS})`,
      );
    } else {
      console.log(
        `[YIELD LOCK] INVALID CYCLE — ${finalLeads.length}/${MIN_CYCLE_DOMAINS} domains after all expansion strategies exhausted`,
      );
    }

    // STAGE B: Strict validation (send mode) after enrichment
    const stageBResults = finalLeads.map((lead) => {
      const gate = validateLeadValidationGate({
        websiteUrl: lead.website,
        name: lead.name,
        industry: query,
        gateMode: "send",
        requireContact: false,
      });
      return { lead, valid: gate.valid, reason: gate.reason };
    });

    const validated = stageBResults.filter((r) => r.valid).map((r) => r.lead);
    const rejectedReasons: Record<string, number> = {};
    stageBResults.forEach((r) => {
      if (!r.valid) rejectedReasons[r.reason] = (rejectedReasons[r.reason] ?? 0) + 1;
    });

    console.log(
      `[STAGE B] Stage A candidates: ${finalLeads.length}, Stage B validated: ${validated.length}`,
    );
    if (Object.keys(rejectedReasons).length > 0) {
      const breakdown = Object.entries(rejectedReasons)
        .map(([k, v]) => `${k}(${v})`)
        .join(", ");
      console.log(`[STAGE B] Rejection breakdown: ${breakdown}`);
    }

    // If Stage B yield is below threshold, attempt immediate query-mutation recovery
    if (validated.length < 5) {
      console.log(
        `[RECOVERY] Stage B yield ${validated.length} < 5 — triggering immediate query mutation and broader search`,
      );

      // Iterate expansion strategies to broaden results in-place
      for (const strategy of EXPANSION_STRATEGY_ORDER.slice(0, MAX_DISCOVERY_EXPANSION_ROUNDS)) {
        if (abortSignal?.aborted) break;
        console.log(`[RECOVERY] Applying strategy: ${strategy}`);
        const expansionQueries = this.getQueriesForStrategy(
          strategy,
          query,
          location,
          { city: searchContext.city, country: searchContext.country, industries: searchContext.industries, diversity: searchContext.diversity },
          1,
        );

        await runQueryBatch(expansionQueries, `recovery_${strategy}`);
        finalLeads = this.processRawResults(rawResults, query, location, diversity);

        const postStageB = finalLeads.map((lead) => {
          const gate = validateLeadValidationGate({
            websiteUrl: lead.website,
            name: lead.name,
            industry: query,
            gateMode: "send",
            requireContact: false,
          });
          return { lead, valid: gate.valid, reason: gate.reason };
        });

        const postValidated = postStageB.filter((r) => r.valid).map((r) => r.lead);
        console.log(`[RECOVERY] After ${strategy}: Stage B validated ${postValidated.length}`);

        if (postValidated.length >= 5) {
          console.log(`[RECOVERY] Recovery success — validated ${postValidated.length} leads`);
          return postValidated.slice(0, TARGET_CYCLE_DOMAINS);
        }
      }

      // If recovery still insufficient, return best validated leads available (may be 0)
      if (validated.length > 0) {
        console.log(`[RECOVERY] Recovery exhausted — returning best ${validated.length} validated leads`);
        return validated.slice(0, TARGET_CYCLE_DOMAINS);
      }

      console.log(`[RECOVERY] No validated leads after recovery — returning Stage A candidates`);
      return finalLeads.slice(0, TARGET_CYCLE_DOMAINS);
    }

    // Normal case: enough validated leads
    return validated.slice(0, TARGET_CYCLE_DOMAINS);
  }

  /** Run additional SERP queries only (used by global yield lock pass). */
  async searchWithQueriesOnly(
    query: string,
    location: string | undefined,
    queries: readonly string[],
    abortSignal?: AbortSignal,
    diversity?: CycleDiversityTracker,
    strategy = "global_pass",
  ): Promise<BusinessListing[]> {
    if (abortSignal?.aborted) return [];

    const usedQueries = new Set<string>();
    const rawResults: SerpResult[] = [];

    for (const searchQuery of queries) {
      if (abortSignal?.aborted) break;
      const normalizedQuery = searchQuery.trim().toLowerCase();
      if (!normalizedQuery || usedQueries.has(normalizedQuery)) continue;

      if (diversity?.shouldSkipQuery(searchQuery)) continue;

      usedQueries.add(normalizedQuery);
      diversity?.recordQueryAttempt(searchQuery);

      try {
        const parsed = await this.searchWeb(searchQuery, abortSignal);
        rawResults.push(
          ...this.filterAndDeduplicateSerpResults(parsed).map((row) => ({
            ...row,
            sourceQuery: searchQuery,
            sourceStrategy: strategy,
          })),
        );
        await new Promise((resolve) => setTimeout(resolve, 700));
      } catch {
        // rejection signal — continue with next query
      }
    }

    diversity?.recordStrategy(strategy);
    return this.processRawResults(rawResults, query, location, diversity);
  }

  getQueriesForStrategy(
    strategy: ExpansionStrategy,
    query: string,
    location: string | undefined,
    context: LeadSearchContext,
    round: number,
  ): string[] {
    const base = query.trim();
    const geo = location && location !== "global" ? location.trim() : "";
    const city = context.city?.trim() ?? "";
    const country = context.country?.trim() ?? geo;
    const industryKey = base.toLowerCase();

    switch (strategy) {
      case "query_mutation":
        return this.evolveSearchQueries(query, location, round);

      case "geography_shift": {
        if (context.broadenGeography) {
          return [
            `${base} ${country} official website company`.trim(),
            `${base} ${country} national commercial services`.trim(),
            `${base} ${country} regional business contact`.trim(),
            `${base} ${geo} wide area company site`.trim(),
          ].filter(Boolean);
        }
        return [
          city ? `${base} ${city} official website company`.trim() : "",
          city ? `${base} ${city} services contact`.trim() : "",
          `${base} ${country} company official site`.trim(),
          `${base} ${country} commercial business`.trim(),
          `${base} ${geo} regional company services`.trim(),
        ].filter(Boolean);
      }

      case "intent_shift":
        return [
          `${base} services ${geo} official website`.trim(),
          `${base} contact ${geo} company`.trim(),
          `${base} official site ${geo}`.trim(),
          `${base} ${geo} company homepage contact`.trim(),
        ].filter(Boolean);

      case "industry_synonym": {
        const synonyms = INDUSTRY_SYNONYMS[industryKey] ?? [
          `${base} services company`,
          `${base} commercial firm`,
        ];
        return synonyms.map((syn) => `${syn} ${geo} official website`.trim());
      }

      case "cross_industry": {
        const related =
          CROSS_INDUSTRY_RELATED[industryKey] ??
          (context.industries ?? [])
            .filter((ind) => ind.toLowerCase() !== industryKey)
            .slice(0, 3);
        return related.map((term) => `${term} ${geo} company official website`.trim());
      }

      default:
        return [];
    }
  }

  private processRawResults(
    rawResults: SerpResult[],
    query: string,
    location?: string,
    diversity?: CycleDiversityTracker,
  ): BusinessListing[] {
    const extractedLeads = this.extractEntities(rawResults, query, location, diversity);
    const scoredLeads = this.scoreLeads(extractedLeads);
    return this.pickFinalLeads(scoredLeads);
  }

  private pickFinalLeads(scoredLeads: BusinessListing[]): BusinessListing[] {
    if (scoredLeads.length === 0) {
      console.log(`[FILTER] No leads to pick - returning empty set`);
      return [];
    }

    // DISCOVERY MODE: Lower thresholds to ensure sufficient yield
    // Sort by score descending
    const sorted = [...scoredLeads].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    // Try score > 30 first (best quality)
    let finalLeads = sorted.filter((lead) => (lead.score ?? 0) > 30);
    if (finalLeads.length >= 3) {
      console.log(`[FILTER] Selected ${finalLeads.length} leads (score > 30)`);
      return finalLeads;
    }

    // Fallback: score > 15 (broader net)
    finalLeads = sorted.filter((lead) => (lead.score ?? 0) > 15);
    if (finalLeads.length >= 3) {
      console.log(`[FILTER] Relaxed to ${finalLeads.length} leads (score > 15)`);
      return finalLeads;
    }

    // Last resort: accept all candidates that passed Stage A validation
    // This ensures we never return 0-4 leads if SERP returned usable signals
    if (sorted.length > 0) {
      console.log(
        `[FILTER] Accepting all ${sorted.length} Stage A validated lead(s) (yield lock active)`,
      );
      return sorted;
    }

    console.log(`[FILTER] Final leads: 0 (no candidates passed any threshold)`);
    return [];
  }

  private extractEntities(
    rawResults: SerpResult[],
    query: string,
    location?: string,
    diversity?: CycleDiversityTracker,
  ): BusinessListing[] {
    const extracted: BusinessListing[] = [];
    const seenDomains = new Set<string>();
    const rejectionReasons: Record<string, number> = {};

    for (const item of rawResults) {
      try {
        const rawWebsite = item.website || item.url;
        const rawName = item.name || this.hostnameLabel(rawWebsite);
        const rootWebsite = this.normalizeToBusinessRoot(rawWebsite);

        if (!rootWebsite) {
          rejectionReasons["invalid_url"] = (rejectionReasons["invalid_url"] ?? 0) + 1;
          continue;
        }

        const websiteValidation = validateBusinessWebsiteForLead(rootWebsite, {
          name: rawName,
          industry: query,
        });

        if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
          rejectionReasons[websiteValidation.reason] = (rejectionReasons[websiteValidation.reason] ?? 0) + 1;
          continue;
        }

        const domain = websiteValidation.hostname;
        if (!domain || seenDomains.has(domain)) {
          rejectionReasons["duplicate_domain"] = (rejectionReasons["duplicate_domain"] ?? 0) + 1;
          continue;
        }

        const rootDomain = getRootDomainFromHostname(domain);
        const strategy = item.sourceStrategy ?? "unknown";
        const serpCluster = buildSerpClusterKey(
          strategy,
          item.sourceQuery ?? query,
        );

        if (
          diversity &&
          !diversity.canAcceptDomain({
            hostname: domain,
            rootDomain,
            industry: query,
            serpCluster,
            strategy,
          })
        ) {
          rejectionReasons["diversity_filter"] = (rejectionReasons["diversity_filter"] ?? 0) + 1;
          continue;
        }

        seenDomains.add(domain);
        diversity?.acceptDomain({
          hostname: domain,
          rootDomain,
          industry: query,
          serpCluster,
          strategy,
        });

        const lead: BusinessListing = {
          name: this.cleanBusinessName(rawName, domain),
          website: websiteValidation.normalizedUrl,
          address: item.address || location || "Unknown",
          category: this.categorizeBusiness(query, item.name || ""),
          phone: item.phone || undefined,
          source: this.name,
        };

        extracted.push(lead);
      } catch (error: any) {
        rejectionReasons["extraction_error"] = (rejectionReasons["extraction_error"] ?? 0) + 1;
      }
    }

    // Log detailed rejection breakdown
    const totalRejected = Object.values(rejectionReasons).reduce((a, b) => a + b, 0);
    if (totalRejected > 0) {
      const rejectionBreakdown = Object.entries(rejectionReasons)
        .map(([reason, count]) => `${reason}(${count})`)
        .join(", ");
      console.log(
        `[EXTRACTION] ${extracted.length} accepted, ${totalRejected} rejected [${rejectionBreakdown}]`,
      );
    } else if (extracted.length > 0) {
      console.log(`[EXTRACTION] ${extracted.length} accepted, 0 rejected`);
    }

    return extracted;
  }

  private cleanBusinessName(name: string, hostname: string): string {
    const trimmed = name.trim();
    if (!trimmed || trimmed.includes("http") || trimmed.includes("›")) {
      return hostname.replace(/^www\./, "").split(".")[0] || "Business";
    }
    return trimmed;
  }

  private normalizeToBusinessRoot(value: string | null | undefined): string | null {
    if (!value) return null;

    const normalized = this.normalizeSerpUrl(value);
    if (!normalized || this.isSerpNoiseUrl(normalized)) return null;

    try {
      const parsed = new URL(normalized);
      return `${parsed.protocol}//${parsed.hostname}/`;
    } catch {
      return null;
    }
  }

  private isSerpNoiseUrl(value: string): boolean {
    try {
      const parsed = new URL(value);
      const hostname = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();
      const fullPath = `${hostname}${pathname}`;

      if (this.isSearchInfrastructureHost(hostname)) return true;

      if (SERP_NOISE_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))) {
        return true;
      }

      if (SERP_NOISE_PATH_MARKERS.some((marker) => fullPath.includes(marker))) {
        return true;
      }

      if (SERP_ASSET_EXTENSIONS.some((ext) => pathname.endsWith(ext))) {
        return true;
      }

      const segments = pathname.split("/").filter(Boolean);
      if (segments.length > 2) {
        return true;
      }

      return false;
    } catch {
      return true;
    }
  }
  
  private scoreLeads(leads: BusinessListing[]): BusinessListing[] {
    const scored = leads.map(lead => {
      let score = 50; // Base score for passing Stage A validation
      
      // Quality boosters
      if (lead.website && lead.website.length > 0) {
        score += 15; // Not double-counting since we already validated URL
      }
      
      if (lead.name && lead.name.length > 2) {
        score += 15; // Named entity is better than hostname only
      }
      
      // Category signals
      if (lead.category && lead.category !== 'business' && lead.category.length > 0) {
        score += 10; // Specific category better than generic
      }
      
      // Business signal detection
      if (this.hasBusinessSignals(lead.name, lead.category)) {
        score += 15;
      }

      // Contact availability (when known)
      if (lead.phone && lead.phone.length > 0) {
        score += 10;
      }

      // Quality penalties (strict for directories only)
      if (this.isStrictDirectorySource(lead.website)) {
        score -= 40; // Allow through but deprioritize
      }

      // Cap score at 100
      score = Math.min(100, Math.max(0, score));
      
      return { ...lead, score };
    });
    
    // Log scoring breakdown
    const tiers = {
      excellent: scored.filter(l => l.score > 70).length,
      good: scored.filter(l => l.score > 50 && l.score <= 70).length,
      fair: scored.filter(l => l.score > 30 && l.score <= 50).length,
      low: scored.filter(l => l.score <= 30).length,
    };
    
    console.log(
      `[SCORING] Excellent (>70): ${tiers.excellent}, Good (50-70): ${tiers.good}, Fair (30-50): ${tiers.fair}, Low (≤30): ${tiers.low}`,
    );
    
    return scored;
  }

  private isStrictDirectorySource(url: string): boolean {
    try {
      const domain = new URL(url).hostname.toLowerCase();
      // Only penalize strict directories, not broad aggregators
      const strictDirectories = [
        'yellowpages.com',
        'yelp.com',
        'angi.com',
        'angieslist.com',
        'homeadvisor.com',
        'realtor.com',
        'zillow.com',
      ];
      return strictDirectories.some(d => domain.includes(d));
    } catch {
      return false;
    }
  }
  
  private extractNameFromSnippet(snippet: string): string {
    if (!snippet) return 'Unknown Business';
    const words = snippet.split(' ').slice(0, 3);
    return words.join(' ') || 'Unknown Business';
  }
  
  private extractPhoneFromSnippet(snippet: string): string | undefined {
    if (!snippet) return undefined;
    const phoneMatch = snippet.match(/(\+?1?[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})/);
    return phoneMatch ? phoneMatch[1] : undefined;
  }
  
  private isDirectorySource(url: string): boolean {
    const domain = new URL(url).hostname.toLowerCase();
    const directoryDomains = ['yelp.com', 'yellowpages.com', 'angieslist.com', 'houzz.com'];
    return directoryDomains.some(d => domain.includes(d));
  }
  
  private hasBusinessSignals(name: string, category: string): boolean {
    const businessKeywords = ['inc', 'llc', 'company', 'services', 'business', 'corp', 'group', 'ltd', 'enterprise'];
    const nameLower = name.toLowerCase();
    const categoryLower = category.toLowerCase();
    return businessKeywords.some(kw => nameLower.includes(kw) || categoryLower.includes(kw));
  }

  
  private buildSearchQueries(query: string, location?: string): string[] {
    const base = query.trim();
    const geo = location && location !== "global" ? location.trim() : "";

    const queries = [
      `${base} ${geo} official website`.trim(),
      `${base} ${geo} company services contact`.trim(),
      `${base} company ${geo} official site`.trim(),
      `${base} ${geo} business services`.trim(),
      `${base} ${geo} commercial company contact`.trim(),
    ];

    return [...new Set(queries.filter(Boolean))];
  }

  private evolveSearchQueries(
    query: string,
    location: string | undefined,
    round: number,
  ): string[] {
    const base = query.trim();
    const geo = location && location !== "global" ? location.trim() : "";

    const mutationSets: string[][] = [
      [
        `${base} ${geo} official website contact`.trim(),
        `top ${base} companies ${geo} site`.trim(),
        `${base} provider ${geo} services`.trim(),
      ],
      [
        `local ${base} ${geo} company website`.trim(),
        `${base} contractor ${geo} official`.trim(),
        `${base} firm ${geo} contact page`.trim(),
      ],
      [
        `${base} ${geo} enterprise services`.trim(),
        `best ${base} business ${geo} official`.trim(),
        `${base} ${geo} commercial contact`.trim(),
      ],
      [
        `${base} specialists ${geo} company`.trim(),
        `${base} ${geo} professional services website`.trim(),
        `hire ${base} ${geo} company official site`.trim(),
      ],
      [
        `${base} ${geo} inc company website`.trim(),
        `${base} solutions ${geo} contact`.trim(),
        `${base} group ${geo} official website services`.trim(),
      ],
    ];

    const index = (round - 1) % mutationSets.length;
    return [...new Set(mutationSets[index].filter(Boolean))];
  }

  private async searchWeb(query: string, abortSignal?: AbortSignal): Promise<any[]> {
    console.log(`[OPEN WEB] Performing real web search for: "${query}"`);

    const primaryProvider = 'duckduckgo';

    try {
      const primaryResults = await this.searchWithProvider(primaryProvider, query, abortSignal);
      if (primaryResults.length > 0) {
        console.log(`[OPEN WEB] ✅ PRIMARY_SUCCESS: ${primaryProvider} found ${primaryResults.length} results`);
        return primaryResults;
      }

      console.log(`[OPEN WEB] ⚠️ PRIMARY_FAILED: ${primaryProvider} returned ${primaryResults.length} results, using retry strategy`);
      const retryResults = await this.searchWithRetry(primaryProvider, query, 3, abortSignal);

      if (retryResults.length > 0) {
        console.log(`[OPEN WEB] ✅ RETRY_SUCCESS: Found ${retryResults.length} results after retry`);
        return retryResults;
      }

      console.log(`[OPEN WEB] ❌ ALL_RETRIES_EXHAUSTED: No results from any provider`);
      return [];

    } catch (error: any) {
      console.log(`[OPEN WEB] ❌ SEARCH_ERROR: ${error.message}`);
      return [];
    }
  }

  private async searchWithRetry(provider: string, query: string, maxRetries: number = 2, abortSignal?: AbortSignal): Promise<any[]> {
    const providers = ['duckduckgo', 'bing'];
    let lastError: any = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      if (abortSignal?.aborted) {
        console.log(`[ANTI-BLOCKING] Aborted during retry`);
        break;
      }

      const currentProvider = providers[(providers.indexOf(provider) + attempt) % providers.length];

      try {
        console.log(`[ANTI-BLOCKING] Attempt ${attempt + 1}/${maxRetries} with ${currentProvider}`);

        const jitter = Math.random() * 2000;
        await new Promise(resolve => setTimeout(resolve, jitter));

        const results = await this.searchWithProvider(currentProvider, query, abortSignal);

        if (results.length > 0) {
          console.log(`[ANTI-BLOCKING] ✅ SUCCESS: ${currentProvider} returned ${results.length} results`);
          return results;
        }

        lastError = `No results from ${currentProvider}`;
        console.log(`[ANTI-BLOCKING] ⚠️ NO_RESULTS: ${currentProvider}, trying next provider`);

      } catch (error: any) {
        lastError = error;
        console.log(`[ANTI-BLOCKING] ❌ ERROR: ${currentProvider} - ${error.message}`);

        const backoff = Math.min(10000, Math.pow(2, attempt) * 1000);
        console.log(`[ANTI-BLOCKING] Waiting ${backoff}ms before retry...`);
        await new Promise(resolve => setTimeout(resolve, backoff));
      }
    }

    console.log(`[ANTI-BLOCKING] ❌ ALL_RETRIES_EXHAUSTED: ${lastError}`);
    return [];
  }

  public async searchWithProvider(provider: string, query: string, abortSignal?: AbortSignal): Promise<any[]> {
    const serpResult = await this.fetchAndAnalyzeSERP(provider, query, abortSignal);

    if (serpResult.pageType === 'BLOCK_PAGE' || serpResult.pageType === 'JS_SHELL') {
      console.log(`[SERP] ${provider} blocked or requires JS, trying alternative`);
      return [];
    }

    if (serpResult.pageType === 'EMPTY') {
      console.log(`[SERP] ${provider} returned empty results`);
      return [];
    }

    const results = await this.parseWithMultiStrategy(serpResult.html, provider, query);
    console.log(`[SERP] ${provider} parsed ${results.length} results using multi-strategy`);

    return results;
  }

  private async fetchAndAnalyzeSERP(provider: string, query: string, abortSignal?: AbortSignal): Promise<{html: string, pageType: string}> {
    const headers = this.getRotatedHeaders();

    try {
      let searchUrl: string;

      const qParam = query.replace(/\bnear me\b/gi, '').trim();
      switch (provider) {
        case 'duckduckgo':
          // Force US locale for DuckDuckGo (kl=us-en)
          searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(qParam)}&kl=us-en`;
          break;
        case 'bing':
          // Force US market and country for Bing
          searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(qParam)}&form=QBLH&cc=US&setmkt=en-US`;
          break;
        case 'brave':
          // Force US region for Brave search
          searchUrl = `https://search.brave.com/search?q=${encodeURIComponent(qParam)}&source=web&gl=US`;
          break;
        default:
          searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(qParam)}&kl=us-en`;
          break;
      }

      // Create abort controller with 15-second timeout if not provided
      let signal = abortSignal;
      let timeoutHandle: NodeJS.Timeout | undefined;
      
      if (!abortSignal) {
        const controller = new AbortController();
        signal = controller.signal;
        timeoutHandle = setTimeout(() => controller.abort(), 15000);
      }

      const response = await fetch(searchUrl, {
        headers,
        signal
      });

      // Clear timeout if it was created
      if (timeoutHandle) clearTimeout(timeoutHandle);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const html = await response.text();
      const pageType = this.analyzeSERPPage(html);

      return { html, pageType };

    } catch (error: any) {
      console.log(`[SERP] ${provider} fetch error: ${error.message}`);
      return { html: '', pageType: 'ERROR' };
    }
  }

  private getRotatedHeaders(): Record<string, string> {
    const userAgents = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ];
    
    const selectedAgent = userAgents[Math.floor(Math.random() * userAgents.length)];
    
    return {
      'User-Agent': selectedAgent,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
      'Accept-Encoding': 'gzip, deflate, br',
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
      'DNT': '1',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1'
    };
  }

  private analyzeSERPPage(html: string): string {
    if (html.includes('captcha') || html.includes('robot') || html.includes('blocked')) {
      return 'BLOCK_PAGE';
    }
    
    if (html.length < 500 || (html.includes('<script') && !html.includes('<title'))) {
      return 'JS_SHELL';
    }
    
    if (html.includes('<a href') || html.includes('<h2>') || html.includes('<title>')) {
      return 'VALID_SERP';
    }
    
    return 'EMPTY';
  }

  private async parseWithMultiStrategy(html: string, provider: string, query: string): Promise<SerpResult[]> {
    const results: SerpResult[] = [];
    
    const jsonLdResults = this.extractJSONLD(html);
    if (jsonLdResults.length > 0) {
      console.log(`[SERP] JSON-LD strategy found ${jsonLdResults.length} results`);
      results.push(...jsonLdResults);
    }
    
    const serpResults = this.extractSERPSpecific(html, provider);
    if (serpResults.length > 0) {
      console.log(`[SERP] ${provider}-specific strategy found ${serpResults.length} results`);
      results.push(...serpResults);
    }
    
    const genericResults = this.extractGenericLinks(html);
    if (genericResults.length > 0) {
      console.log(`[SERP] Generic link strategy found ${genericResults.length} results`);
      results.push(...genericResults);
    }
    
    const regexResults = this.extractWithRegex(html);
    if (regexResults.length > 0) {
      console.log(`[SERP] Regex fallback found ${regexResults.length} results`);
      results.push(...regexResults);
    }
    
    const filteredResults = this.filterAndDeduplicateSerpResults(results);
    console.log(
      `[SERP] Candidate filtering kept ${filteredResults.length}/${results.length} external business URLs`,
    );

    return filteredResults;
  }

  private extractJSONLD(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const jsonLdMatches = html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>(.*?)<\/script>/gis,
    );
    
    for (const jsonLdMatch of jsonLdMatches) {
      try {
        const jsonLd = JSON.parse(jsonLdMatch[1]);
        const entities = Array.isArray(jsonLd)
          ? jsonLd
          : Array.isArray(jsonLd.mainEntityOfPage)
            ? jsonLd.mainEntityOfPage
            : Array.isArray(jsonLd.itemListElement)
              ? jsonLd.itemListElement
              : [];

        if (entities.length > 0) {
          for (const rawEntity of entities) {
            const entity = rawEntity.item || rawEntity;
            if (entity.name && entity.url) {
              results.push({
                name: entity.name,
                url: entity.url,
                website: entity.url,
                address: '',
                category: '',
                phone: ''
              });
            }
          }
        }
      } catch (error: any) {
        console.log(`[SERP] JSON-LD parse error: ${error.message}`);
      }
    }
    
    return results;
  }

  private extractSERPSpecific(html: string, provider: string): SerpResult[] {
    const results: SerpResult[] = [];
    
    if (provider === 'duckduckgo') {
      const duckResults = this.extractDuckDuckGoResults(html);
      if (duckResults.length > 0) {
        console.log(`[SERP] DuckDuckGo-specific parsing found ${duckResults.length} results`);
        results.push(...duckResults);
      }
    } else if (provider === 'bing') {
      const bingResults = this.extractBingResults(html);
      if (bingResults.length > 0) {
        console.log(`[SERP] Bing-specific parsing found ${bingResults.length} results`);
        results.push(...bingResults);
      }
    } else if (provider === 'brave') {
      const braveResults = this.extractBraveResults(html);
      if (braveResults.length > 0) {
        console.log(`[SERP] Brave-specific parsing found ${braveResults.length} results`);
        results.push(...braveResults);
      }
    }
    
    return results;
  }

  private extractDuckDuckGoResults(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const anchors = this.extractAnchors(html);
    
    for (const anchor of anchors) {
      const isResultAnchor =
        /\bresult__a\b|\bresult-link\b|\bresult__title\b/i.test(anchor.className) ||
        /\buddg=/.test(anchor.href);

      if (!isResultAnchor) {
        continue;
      }

      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractBingResults(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const resultBlocks = html.matchAll(
      /<li\b[^>]*class=["'][^"']*\bb_algo\b[^"']*["'][^>]*>[\s\S]*?<\/li>/gi,
    );

    for (const blockMatch of resultBlocks) {
      const anchor = this.extractAnchors(blockMatch[0])[0];
      if (!anchor) {
        continue;
      }

      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractBraveResults(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const anchors = this.extractAnchors(html);
    
    for (const anchor of anchors) {
      const isResultAnchor =
        /\bresult\b|\bsnippet-title\b|\bweb-result\b/i.test(anchor.className) ||
        anchor.href.includes("/a/redirect?");

      if (!isResultAnchor) {
        continue;
      }

      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractGenericLinks(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const anchors = this.extractAnchors(html);
    
    for (const anchor of anchors) {
      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractWithRegex(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const decodedHtml = this.decodeHtml(html);
    const urlRegex = /https?:\/\/[^\s"')<>]+/g;
    const matches = decodedHtml.matchAll(urlRegex);
    
    if (matches) {
      for (const match of matches) {
        const url = this.normalizeSerpUrl(match[0]);
        if (!url) {
          continue;
        }

        results.push({
          name: this.hostnameLabel(url),
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private filterAndDeduplicateSerpResults(results: SerpResult[]): SerpResult[] {
    const filtered: SerpResult[] = [];
    const seenDomains = new Set<string>();
    let rejected = 0;
    let stageACount = 0;
    let stageBRejected = 0;

    for (const result of results) {
      const rootWebsite = this.normalizeToBusinessRoot(result.website || result.url);
      if (!rootWebsite) {
        rejected += 1;
        continue;
      }

      // STAGE A: Ultra-permissive validation (high recall)
      const stageAValidation = validateBusinessWebsiteForDiscovery(rootWebsite, {
        name: result.name,
      });

      if (!stageAValidation.valid || !stageAValidation.normalizedUrl) {
        rejected += 1;
        continue;
      }

      stageACount += 1;
      const domainKey = stageAValidation.rootDomain || stageAValidation.hostname;
      if (!domainKey || seenDomains.has(domainKey)) {
        continue;
      }

      seenDomains.add(domainKey);
      
      // Apply Stage B validation for deeper filtering (but allow through for now with flag)
      const stageBValidation = validateBusinessWebsiteForLead(rootWebsite, {
        name: result.name,
      });

      const passedStageB = stageBValidation.valid;
      
      filtered.push({
        ...result,
        name: result.name || this.hostnameLabel(stageAValidation.normalizedUrl),
        url: stageAValidation.normalizedUrl,
        website: stageAValidation.normalizedUrl,
        // Store validation details for later processing
        sourceQuery: result.sourceQuery,
        sourceStrategy: result.sourceStrategy,
      });

      if (!passedStageB) {
        stageBRejected += 1;
      }
    }

    console.log(
      `[SERP FILTER] Parsed ${results.length} → Stage A ${stageACount} → Final ${filtered.length} (Stage B rejected: ${stageBRejected})`,
    );

    return filtered;
  }


  private extractAnchors(html: string): AnchorCandidate[] {
    const anchors: AnchorCandidate[] = [];
    const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

    for (const match of html.matchAll(anchorRegex)) {
      const attributes = match[1] ?? "";
      const href = this.getHtmlAttribute(attributes, "href");
      if (!href) {
        continue;
      }

      anchors.push({
        href,
        text: this.stripHtml(match[2] ?? ""),
        className: this.getHtmlAttribute(attributes, "class"),
        rel: this.getHtmlAttribute(attributes, "rel"),
        ariaLabel: this.getHtmlAttribute(attributes, "aria-label"),
      });
    }

    return anchors;
  }

  private getHtmlAttribute(attributes: string, name: string): string {
    const pattern = new RegExp(
      `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      "i",
    );
    const match = attributes.match(pattern);

    return this.decodeHtml(match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
  }

  private normalizeSerpUrl(value: string): string | null {
    const decodedValue = this.safeDecodeURIComponent(this.decodeHtml(value))
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!decodedValue || decodedValue.startsWith("#") || decodedValue.startsWith("mailto:")) {
      return null;
    }

    try {
      const parsed = new URL(decodedValue, "https://search.local");
      const redirectTarget = this.extractRedirectTarget(parsed);
      let candidate = redirectTarget
        ? this.safeDecodeURIComponent(redirectTarget)
        : decodedValue;

      if (candidate.startsWith("//")) {
        candidate = `https:${candidate}`;
      }

      if (!/^https?:\/\//i.test(candidate)) {
        return null;
      }

      const url = new URL(candidate);
      const nestedRedirectTarget = this.extractRedirectTarget(url);
      if (this.isSearchInfrastructureHost(url.hostname) && nestedRedirectTarget) {
        return this.normalizeSerpUrl(nestedRedirectTarget);
      }

      if (this.isSerpNoiseUrl(url.toString())) {
        return null;
      }

      url.hash = "";
      return url.toString();
    } catch {
      return null;
    }
  }

  private extractRedirectTarget(url: URL): string | null {
    const directParams = ["uddg", "url", "q", "r", "target", "to"];

    for (const param of directParams) {
      const value = url.searchParams.get(param);
      if (value && /^https?:\/\//i.test(this.safeDecodeURIComponent(value))) {
        return value;
      }
    }

    const bingEncodedUrl = url.searchParams.get("u");
    if (bingEncodedUrl) {
      const decoded = this.decodeBingUrlParam(bingEncodedUrl);
      if (decoded) {
        return decoded;
      }

      if (/^https?:\/\//i.test(this.safeDecodeURIComponent(bingEncodedUrl))) {
        return bingEncodedUrl;
      }
    }

    return null;
  }

  private decodeBingUrlParam(value: string): string | null {
    const decodedValue = this.safeDecodeURIComponent(value);
    const base64UrlValue = decodedValue.startsWith("a1")
      ? decodedValue.slice(2)
      : decodedValue;

    try {
      const decoded = Buffer.from(base64UrlValue, "base64url").toString("utf8");
      return /^https?:\/\//i.test(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  private isSearchInfrastructureHost(hostname: string): boolean {
    const normalizedHostname = hostname.replace(/^www\./, "").toLowerCase();
    const blockedHosts = [
      "duckduckgo.com",
      "bing.com",
      "google.com",
      "brave.com",
      "search.brave.com",
      "yahoo.com",
    ];

    return blockedHosts.some(
      (host) => normalizedHostname === host || normalizedHostname.endsWith(`.${host}`),
    );
  }

  private hostnameLabel(url: string | null): string {
    if (!url) {
      return "Unknown Business";
    }

    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "Unknown Business";
    }
  }

  private stripHtml(value: string): string {
    return this.decodeHtml(value)
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private decodeHtml(value: string): string {
    return value
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, "\"")
      .replace(/&#39;/g, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&nbsp;/gi, " ");
  }

  private safeDecodeURIComponent(value: string): string {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  public extractDomain(url: string): string | null {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  public isBusinessWebsite(url: string, name: string): boolean {
    const validation = validateBusinessWebsiteForLead(url, { name });

    if (!validation.valid) {
      console.log(
        `[BUSINESS FILTER] ❌ REJECTED: ${url} - ${validation.reason}`,
      );
      return false;
    }

    console.log(
      `[BUSINESS FILTER] ✅ ACCEPTED: ${validation.hostname} - ${validation.reason}`,
    );
    return true;
  }

  public categorizeBusiness(query: string, businessName: string): string {
    const queryLower = query.toLowerCase();
    const nameLower = businessName.toLowerCase();
    
    if (queryLower.includes('plumbing') || nameLower.includes('plumbing')) return 'plumbing';
    if (queryLower.includes('dentist') || nameLower.includes('dental')) return 'dentist';
    if (queryLower.includes('restaurant') || nameLower.includes('restaurant') || nameLower.includes('food')) return 'restaurant';
    if (queryLower.includes('electrician') || nameLower.includes('electrical')) return 'electrician';
    if (queryLower.includes('landscaping') || nameLower.includes('landscape')) return 'landscaping';
    if (queryLower.includes('cleaning') || nameLower.includes('clean')) return 'cleaning';
    if (queryLower.includes('hvac') || nameLower.includes('heating')) return 'hvac';
    if (queryLower.includes('roofing') || nameLower.includes('roof')) return 'roofing';
    if (queryLower.includes('painting') || nameLower.includes('paint')) return 'painting';
    if (queryLower.includes('carpentry') || nameLower.includes('carpenter')) return 'carpentry';
    if (queryLower.includes('flooring') || nameLower.includes('floor')) return 'flooring';
    
    return 'business';
  }

  public async extractContactEmailEnhanced(website: string): Promise<string | null> {
    console.log(`[EMAIL SCAN] Starting enhanced email extraction for ${website}`);

    const websiteValidation = validateBusinessWebsiteForLead(website);
    if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
      console.log(`[EMAIL SCAN] ❌ Invalid website: ${websiteValidation.reason}`);
      return null;
    }

    const homepageEmails = await this.extractContactEmails(websiteValidation.normalizedUrl);
    const homepageSelection = selectBusinessEmailForWebsite(
      homepageEmails,
      websiteValidation.normalizedUrl,
    );

    if (homepageSelection.email) {
      console.log(
        `[EMAIL VALIDATED] ✅ ACCEPTED: ${homepageSelection.email} - Domain-matched business email`,
      );
      return homepageSelection.email;
    }

    homepageSelection.rejected.forEach((rejection) => {
      console.log(`[EMAIL FILTER] ❌ REJECTED: ${rejection.email} - ${rejection.reason}`);
    });
    
    const contactPages = [
      '/contact',
      '/contact-us',
      '/about',
      '/about-us',
      '/team',
      '/staff',
      '/services',
      '/reach-us',
      '/get-in-touch'
    ];
    
    const baseUrl = new URL(websiteValidation.normalizedUrl).origin;
    
    for (const page of contactPages) {
      try {
        const contactUrl = baseUrl + page;
        console.log(`[EMAIL SCAN] Checking ${contactUrl}`);
        
        const contactEmails = await this.extractContactEmails(contactUrl);
        const contactSelection = selectBusinessEmailForWebsite(
          contactEmails,
          websiteValidation.normalizedUrl,
        );

        if (contactSelection.email) {
          console.log(`[EMAIL FOUND] ${contactSelection.email} on ${page}`);
          return contactSelection.email;
        }

        contactSelection.rejected.forEach((rejection) => {
          console.log(`[EMAIL FILTER] ❌ REJECTED: ${rejection.email} - ${rejection.reason}`);
        });
        
        await new Promise(resolve => setTimeout(resolve, 500));
        
      } catch (error: any) {
        console.log(`[EMAIL SCAN] Failed to check ${page}: ${error.message}`);
      }
    }
    
    console.log(`[EMAIL SCAN] No email found after scanning ${contactPages.length + 1} pages`);
    return null;
  }

  private async extractContactEmails(url: string): Promise<string[]> {
    try {
      const response = await fetch(url, {
        headers: this.getRotatedHeaders(),
        signal: AbortSignal.timeout(10000)
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const html = await response.text();
      return extractEmailCandidates(html);
    } catch (error: any) {
      console.log(`[EMAIL EXTRACTION] Error: ${error.message}`);
      return [];
    }
  }
}

// ============================================
// LOCATION VALIDATION HELPERS
// ============================================

const COUNTRY_TLD_MAP: Record<string, string[]> = {
  "United States": ["com", "net", "org", "gov", "edu", "us"],
  "United Kingdom": ["co.uk", "org.uk", "gov.uk", "ac.uk", "uk"],
  "Canada": ["ca", "com.ca"],
  "Australia": ["com.au", "org.au", "net.au", "gov.au", "au"],
  "Germany": ["de", "com.de"],
  "France": ["fr", "com.fr"],
  "Japan": ["jp", "co.jp"],
  "China": ["cn", "com.cn", "zh"],
  "South Africa": ["co.za", "org.za", "gov.za", "za"],
  "India": ["in", "co.in", "com.in"],
  "Mexico": ["mx", "com.mx"],
  "Brazil": ["br", "com.br"],
  "Singapore": ["sg", "com.sg"],
  "Hong Kong": ["hk", "com.hk"],
  "New Zealand": ["nz", "co.nz"],
};

function getCountryFromDomain(hostname: string): string | null {
  const parts = hostname.toLowerCase().split(".");
  if (parts.length < 2) return null;

  const potentialTLD = parts.slice(-2).join(".");
  const tld = parts[parts.length - 1];

  for (const [country, tlds] of Object.entries(COUNTRY_TLD_MAP)) {
    if (tlds.includes(potentialTLD) || tlds.includes(tld)) {
      return country;
    }
  }

  return null;
}

const COUNTRY_NAME_ALIASES: Record<string, readonly string[]> = {
  "united states": ["united states", "us", "usa", "united states of america"],
  canada: ["canada", "ca"],
  "united kingdom": ["united kingdom", "uk", "great britain", "britain", "england"],
  australia: ["australia", "au"],
  germany: ["germany", "de"],
  france: ["france", "fr"],
  india: ["india", "in"],
  mexico: ["mexico", "mx"],
  brazil: ["brazil", "br"],
  "south africa": ["south africa", "za"],
  "new zealand": ["new zealand", "nz"],
  singapore: ["singapore", "sg"],
  "hong kong": ["hong kong", "hk"],
  japan: ["japan", "jp"],
  china: ["china", "cn"],
};

function normalizeCountryToken(value: string): string {
  return value.trim().toLowerCase();
}

function countriesMatch(targetCountry: string, detectedCountry: string): boolean {
  const target = normalizeCountryToken(targetCountry);
  const detected = normalizeCountryToken(detectedCountry);
  if (target === detected || target.includes(detected) || detected.includes(target)) {
    return true;
  }

  for (const aliases of Object.values(COUNTRY_NAME_ALIASES)) {
    const targetInGroup = aliases.some((alias) => target.includes(alias) || alias.includes(target));
    const detectedInGroup = aliases.some(
      (alias) => detected.includes(alias) || alias.includes(detected),
    );
    if (targetInGroup && detectedInGroup) {
      return true;
    }
  }

  return false;
}

function validateLocationMatch(hostname: string, targetCountry: string): boolean {
  const detectedCountry = getCountryFromDomain(hostname);
  if (!detectedCountry) {
    return true;
  }

  if (countriesMatch(targetCountry, detectedCountry)) {
    return true;
  }

  console.log(
    `[DISCOVERY] Location mismatch: ${hostname} (${detectedCountry}) vs target (${targetCountry})`,
  );
  return false;
}

// ============================================

export async function discoverRealLeads(target: LeadTarget, abortSignal?: AbortSignal): Promise<DiscoveredLead[]> {
  const country = typeof target.country === "string" ? target.country.trim() : "";
  const city = typeof target.city === "string" ? target.city.trim() : undefined;
  const industries = Array.isArray(target.industries)
    ? target.industries.map((industry) => industry.trim()).filter(Boolean)
    : [];

  console.log(`[DISCOVERY] ===== LEAD DISCOVERY STARTED =====`);
  console.log(`[TARGET] country=${country || "not selected"}`);
  if (city) {
    console.log(`[TARGET] city=${city}`);
  }
  console.log(`[TARGET] industries=${industries.join(', ') || "not selected"}`);

  if (abortSignal?.aborted) {
    console.log(`[DISCOVERY] Aborted before start`);
    return [];
  }

  if (!country || industries.length === 0) {
    console.log(`[DISCOVERY] Missing country or industries; using fallback leads`);
    return withFallbackLeads(target, [], MIN_CYCLE_DOMAINS);
  }

  const { targetingConfig } = await import("../config/targeting.config.js");
  const disabledCountries = targetingConfig.disabledCountries ?? [];
  const isDisabledCountry = disabledCountries.some(
    (disabled) => normalizeCountryToken(disabled) === normalizeCountryToken(country),
  );

  if (isDisabledCountry) {
    console.log(`[DISCOVERY] Country '${country}' is disabled in configuration; using fallback leads`);
    return withFallbackLeads(target, [], MIN_CYCLE_DOMAINS);
  }

  console.log(`[DISCOVERY] Active target country: ${country}`);
  
  const provider = new OpenWebLeadProvider();
  console.log(`[DISCOVERY] Using provider: ${provider.name}`);

  const diversity = new CycleDiversityTracker();
  const leads: DiscoveredLead[] = [];
  const seenDomains = new Set<string>();

  const ingestListings = (
    industry: string,
    listings: BusinessListing[],
    strategy: string,
    sourceQuery?: string,
  ) => {
    for (const listing of listings) {
      const validation = validateBusinessWebsiteForLead(listing.website, {
        name: listing.name,
        industry,
      });

      if (!validation.valid || !validation.normalizedUrl || !validation.hostname) {
        continue;
      }

      if (!validateLocationMatch(validation.hostname, country)) {
        continue;
      }

      const domain = validation.hostname;
      if (seenDomains.has(domain)) continue;

      const rootDomain = getRootDomainFromHostname(domain);
      const serpCluster = buildSerpClusterKey(strategy, sourceQuery ?? industry);

      if (
        !diversity.canAcceptDomain({
          hostname: domain,
          rootDomain,
          industry,
          serpCluster,
          strategy,
        })
      ) {
        continue;
      }

      if (!provider.isBusinessWebsite(validation.normalizedUrl, listing.name)) {
        continue;
      }

      seenDomains.add(domain);
      diversity.acceptDomain({
        hostname: domain,
        rootDomain,
        industry,
        serpCluster,
        strategy,
      });
      diversity.recordStrategy(strategy);

      leads.push({
        id: `${listing.name}-${Date.now()}`,
        url: validation.normalizedUrl,
        website: validation.normalizedUrl,
        companyName: listing.name,
        industry,
        address: listing.address || `${city || "Unknown"}, ${country}`,
        category: listing.category,
        phone: listing.phone,
      });
      console.log(`[DISCOVERY] ✓ ${listing.name} - ${validation.normalizedUrl}`);
    }
  };

  const searchContext: LeadSearchContext = {
    city,
    country,
    industries,
    diversity,
  };
  const locationLabel = city ? `${city} ${country}` : country;

  for (const industry of industries) {
    if (abortSignal?.aborted) {
      console.log(`[DISCOVERY] Aborted during industry processing`);
      break;
    }
    if (leads.length >= TARGET_CYCLE_DOMAINS) break;

    console.log(`[DISCOVERY] Searching for industry: ${industry}`);

    try {
      const industryListings = await provider.search(
        industry,
        locationLabel,
        abortSignal,
        searchContext,
      );
      ingestListings(industry, industryListings, "initial", industry);
      await new Promise((resolve) => setTimeout(resolve, 400));
    } catch (error: any) {
      console.log(`[DISCOVERY] ERROR searching for ${industry}: ${error.message}`);
    }
  }

  let globalStrategyPass = 0;
  while (
    leads.length < MIN_CYCLE_DOMAINS &&
    globalStrategyPass < MAX_DISCOVERY_EXPANSION_ROUNDS &&
    !abortSignal?.aborted
  ) {
    globalStrategyPass += 1;
    const strategy = EXPANSION_STRATEGY_ORDER[globalStrategyPass - 1];
    console.log(
      `[YIELD LOCK] Global pass ${globalStrategyPass}/${MAX_DISCOVERY_EXPANSION_ROUNDS} (${strategy}): ${leads.length}/${MIN_CYCLE_DOMAINS} domains`,
    );

    for (const industry of industries) {
      if (leads.length >= MIN_CYCLE_DOMAINS) break;
      if (abortSignal?.aborted) break;

      const extraQueries = provider.getQueriesForStrategy(
        strategy,
        industry,
        locationLabel,
        searchContext,
        globalStrategyPass,
      );

      const extraListings = await provider.searchWithQueriesOnly(
        industry,
        locationLabel,
        extraQueries,
        abortSignal,
        diversity,
        strategy,
      );
      ingestListings(industry, extraListings, strategy, extraQueries[0]);
    }
  }

  let diversityReport = diversity.validate(MIN_CYCLE_DOMAINS, industries);
  let diversityRecovery = 0;

  while (
    !diversityReport.valid &&
    diversityRecovery < MAX_DISCOVERY_EXPANSION_ROUNDS &&
    !abortSignal?.aborted
  ) {
    diversityRecovery += 1;
    console.log(
      `[DIVERSITY LOCK] INVALID — ${diversityReport.reasons.join(", ")} — recovery ${diversityRecovery}/${MAX_DISCOVERY_EXPANSION_ROUNDS}`,
    );
    diversity.triggerStallRecovery();

    const recoveryContext: LeadSearchContext = {
      country,
      industries,
      diversity,
      broadenGeography: true,
    };

    for (const industry of industries) {
      if (leads.length >= TARGET_CYCLE_DOMAINS) break;
      const recoveryQueries = provider.getQueriesForStrategy(
        "cross_industry",
        industry,
        country,
        recoveryContext,
        diversityRecovery + 10,
      );
      const recovered = await provider.searchWithQueriesOnly(
        industry,
        country,
        recoveryQueries,
        abortSignal,
        diversity,
        "cross_industry_recovery",
      );
      ingestListings(industry, recovered, "cross_industry_recovery", recoveryQueries[0]);
    }

    diversityReport = diversity.validate(MIN_CYCLE_DOMAINS, industries);
  }

  const limit =
    target.maxLeads !== undefined
      ? Math.max(MIN_CYCLE_DOMAINS, target.maxLeads)
      : TARGET_CYCLE_DOMAINS;
  const capped = withFallbackLeads(target, leads, MIN_CYCLE_DOMAINS).slice(0, limit);

  if (capped.length < MIN_CYCLE_DOMAINS || !diversityReport.valid) {
    console.log(
      `[DIVERSITY LOCK] DISCOVERY CYCLE INVALID — domains=${capped.length}/${MIN_CYCLE_DOMAINS}, diversity=${diversityReport.valid ? "ok" : diversityReport.reasons.join(",")}`,
    );
  } else {
    console.log(
      `[DIVERSITY LOCK] CYCLE VALID — ${capped.length} domains, ${diversityReport.strategyCount} strategies, ${diversityReport.industryCount} industries`,
    );
  }

  return capped;
}

export function isDiscoveryCycleValid(
  leadCount: number,
  report: CycleDiversityReport,
): boolean {
  return leadCount >= MIN_CYCLE_DOMAINS && report.valid;
}

function withFallbackLeads(
  target: LeadTarget,
  leads: DiscoveredLead[],
  minimumCount: number,
): DiscoveredLead[] {
  if (leads.length >= minimumCount) {
    return leads;
  }

  const fallback = createFallbackLeads(
    target,
    minimumCount - leads.length,
    leads.map((lead) => lead.website || lead.url),
  );

  console.log(
    `[LEAD_FALLBACK_USED] ${fallback.length} fallback lead(s) added after search/fetch instability`,
  );

  return [
    ...leads,
    ...fallback.map((lead) => ({
      id: lead.id,
      url: lead.url,
      website: lead.website,
      email: lead.email,
      companyName: lead.companyName,
      industry: lead.industry,
      phone: lead.phone,
      address: lead.address,
      category: lead.category,
      source: lead.source,
      fallbackUsed: true,
    })),
  ];
}

// ============================================
// GOOGLE LEAD PROVIDER
// ============================================

class GoogleLeadProvider implements LeadProvider {
  name = "Google";
  requiresApiKey = true;

  async search(query: string, location?: string, abortSignal?: AbortSignal): Promise<BusinessListing[]> {
    console.log(`[GOOGLE] Searching: "${query}" in "${location || 'anywhere'}"`);

    // Google Places API implementation would go here
    return [];
  }
}

// ============================================
// PROVIDER SELECTION
// ============================================

function getLeadProvider(): LeadProvider {
  const providerMode = process.env.LEAD_PROVIDER_MODE || 'openweb';
  
  switch (providerMode.toLowerCase()) {
    case 'google':
    case 'google-places':
      return new GoogleLeadProvider();
    case 'openweb':
    case 'open-web':
    default:
      return new OpenWebLeadProvider();
  }
}
