export const MAX_DOMAINS_PER_SERP_CLUSTER = 6;
export const MAX_DOMAINS_PER_ROOT_PARENT = 8;
export const MAX_IDENTICAL_QUERY_SHAPES = 2;
export const STALL_OVERLAP_STREAK_THRESHOLD = 5;
export const MIN_QUERY_STRATEGIES_FOR_VALID_CYCLE = 2;
export const MIN_INDUSTRIES_WHEN_CROSS_TRIGGERED = 2;

export type DiversityIngestMeta = {
  hostname: string;
  rootDomain: string;
  industry: string;
  serpCluster: string;
  strategy: string;
};

export type CycleDiversityReport = {
  valid: boolean;
  reasons: string[];
  domainCount: number;
  strategyCount: number;
  industryCount: number;
};

export function getQueryStructureFingerprint(query: string): string {
  const normalized = query.toLowerCase().trim();
  const tokens: string[] = [];

  if (/\bofficial\b/.test(normalized)) tokens.push("official");
  if (/\bcontact\b/.test(normalized)) tokens.push("contact");
  if (/\bservices?\b/.test(normalized)) tokens.push("services");
  if (/\bcompany\b/.test(normalized)) tokens.push("company");
  if (/\bcommercial\b/.test(normalized)) tokens.push("commercial");
  if (/\blocal\b/.test(normalized)) tokens.push("local");
  if (/\b(best|top)\b/.test(normalized)) tokens.push("ranked");
  if (/\b(contractor|firm|provider|broker|group)\b/.test(normalized)) {
    tokens.push("entity");
  }
  if (/\b(region|country|national)\b/.test(normalized)) tokens.push("broad-geo");
  if (/\b(city|metro|area)\b/.test(normalized) || /,\s/.test(normalized)) {
    tokens.push("narrow-geo");
  }

  return tokens.sort().join("+") || "generic";
}

export function buildSerpClusterKey(strategy: string, query: string): string {
  return `${strategy}::${getQueryStructureFingerprint(query)}`;
}

export class CycleDiversityTracker {
  private readonly serpClusterCounts = new Map<string, number>();
  private readonly rootDomainCounts = new Map<string, number>();
  private readonly queryShapeCounts = new Map<string, number>();
  private readonly strategiesUsed = new Set<string>();
  private readonly industriesSeen = new Set<string>();
  private readonly hostnames = new Set<string>();

  crossIndustryTriggered = false;
  stallRecoveryActive = false;

  private overlapStreak = 0;
  private lastExpansionHosts = new Set<string>();

  shouldSkipQuery(query: string): boolean {
    const shape = getQueryStructureFingerprint(query);
    return (this.queryShapeCounts.get(shape) ?? 0) >= MAX_IDENTICAL_QUERY_SHAPES;
  }

  recordQueryAttempt(query: string): void {
    const shape = getQueryStructureFingerprint(query);
    this.queryShapeCounts.set(shape, (this.queryShapeCounts.get(shape) ?? 0) + 1);
  }

  canAcceptDomain(meta: DiversityIngestMeta): boolean {
    const totalDomains = this.hostnames.size;
    const clusterCount = this.serpClusterCounts.get(meta.serpCluster) ?? 0;
    const parentCount = this.rootDomainCounts.get(meta.rootDomain) ?? 0;
    const hungryMode = totalDomains < 5;

    if (clusterCount >= MAX_DOMAINS_PER_SERP_CLUSTER && !hungryMode) {
      return false;
    }
    if (parentCount >= MAX_DOMAINS_PER_ROOT_PARENT && !hungryMode) {
      return false;
    }

    return true;
  }

  acceptDomain(meta: DiversityIngestMeta): void {
    this.serpClusterCounts.set(
      meta.serpCluster,
      (this.serpClusterCounts.get(meta.serpCluster) ?? 0) + 1,
    );
    this.rootDomainCounts.set(
      meta.rootDomain,
      (this.rootDomainCounts.get(meta.rootDomain) ?? 0) + 1,
    );
    this.strategiesUsed.add(meta.strategy);
    this.industriesSeen.add(meta.industry);
    this.hostnames.add(meta.hostname);
  }

  recordExpansionOverlap(newHostnames: readonly string[]): number {
    if (newHostnames.length === 0) {
      this.overlapStreak += 1;
      this.lastExpansionHosts = new Set();
      return this.overlapStreak;
    }

    const overlap = newHostnames.filter((host) => this.lastExpansionHosts.has(host)).length;
    const overlapRatio = overlap / newHostnames.length;

    if (overlapRatio >= 0.5 || overlap === newHostnames.length) {
      this.overlapStreak += 1;
    } else {
      this.overlapStreak = 0;
    }

    this.lastExpansionHosts = new Set(newHostnames);
    return this.overlapStreak;
  }

  triggerStallRecovery(): void {
    this.stallRecoveryActive = true;
    this.crossIndustryTriggered = true;
    this.overlapStreak = 0;
    this.lastExpansionHosts.clear();
    this.queryShapeCounts.clear();
    console.log(
      "[DIVERSITY LOCK] Stall detected — forcing cross-industry shift, query reset, broadened geography",
    );
  }

  markCrossIndustryPass(): void {
    this.crossIndustryTriggered = true;
  }

  recordStrategy(strategy: string): void {
    this.strategiesUsed.add(strategy);
  }

  validate(minDomains: number, configuredIndustries: readonly string[]): CycleDiversityReport {
    const reasons: string[] = [];
    const domainCount = this.hostnames.size;
    const strategyCount = this.strategiesUsed.size;
    const industryCount = this.industriesSeen.size;

    if (domainCount < minDomains) {
      reasons.push(`yield:${domainCount}<${minDomains}`);
    }

    const maxCluster = Math.max(0, ...this.serpClusterCounts.values());
    if (maxCluster > MAX_DOMAINS_PER_SERP_CLUSTER) {
      reasons.push("serp_cluster_concentration");
    }

    const maxParent = Math.max(0, ...this.rootDomainCounts.values());
    if (maxParent > MAX_DOMAINS_PER_ROOT_PARENT) {
      reasons.push("parent_domain_overuse");
    }

    if (domainCount >= minDomains) {
      const dominantParent = maxParent / domainCount;
      if (dominantParent > 0.5 && maxParent >= 3) {
        reasons.push("heavy_domain_duplication");
      }
    }

    if (domainCount >= minDomains && strategyCount < MIN_QUERY_STRATEGIES_FOR_VALID_CYCLE) {
      reasons.push("insufficient_query_strategy_diversity");
    }

    if (
      this.crossIndustryTriggered &&
      configuredIndustries.length >= MIN_INDUSTRIES_WHEN_CROSS_TRIGGERED &&
      industryCount < MIN_INDUSTRIES_WHEN_CROSS_TRIGGERED
    ) {
      reasons.push("insufficient_industry_diversity");
    }

    // Allow a smaller pool to pass when real candidate yield is limited
    // and no major clustering or parent-domain overuse is detected.
    if (domainCount >= 5 && domainCount < minDomains) {
      const hasMajorConcentration = reasons.some((reason) =>
        reason.startsWith("serp_cluster_concentration") ||
        reason.startsWith("parent_domain_overuse") ||
        reason.startsWith("heavy_domain_duplication"),
      );
      if (!hasMajorConcentration) {
        return {
          valid: true,
          reasons: [...reasons, "yield_relaxed"],
          domainCount,
          strategyCount,
          industryCount,
        };
      }
    }

    return {
      valid: reasons.length === 0,
      reasons,
      domainCount,
      strategyCount,
      industryCount,
    };
  }
}

export function getRootDomainFromHostname(hostname: string): string {
  const parts = hostname.toLowerCase().split(".").filter(Boolean);
  if (parts.length < 2) return hostname.toLowerCase();
  return parts.slice(-2).join(".");
}
