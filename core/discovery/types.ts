export type DiscoverySource =
  | "search_api"
  | "business_directory"
  | "industry_keyword_search";

export interface LeadDiscoveryResult {
  url: string;
  source: string;
  industryMatch: boolean;
  countryMatch: boolean;
}

export interface LeadDiscoveryOptions {
  country?: string;
  industries?: readonly string[];
  limit?: number;
}

export interface LeadSearchQuery {
  query: string;
  country: string;
  industry: string;
  source: DiscoverySource;
}

export type DiscoveryCandidateCategory =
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

export interface StructuredDiscoveryCandidate {
  url: string;
  source: DiscoverySource;
  query: string;
  country: string;
  industries: readonly string[];
  businessType?: string;
  category: DiscoveryCandidateCategory;
}
