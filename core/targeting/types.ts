export type BusinessType =
  | "real_estate_agency"
  | "real_estate_brokerage"
  | "property_management_company"
  | "commercial_real_estate_company"
  | "real_estate_developer"
  | "real_estate_investment_company"
  | "mortgage_broker"
  | "title_company"
  | "home_inspection_company"
  | "real_estate_photography_company";

export type ExcludedCategory =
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

export interface TargetingCriteria {
  allowedBusinessTypes: readonly BusinessType[];
  excludedCategories: readonly ExcludedCategory[];
  targetCountry?: string;
  targetIndustries?: readonly string[];
}

export interface TargetingResult {
  url: string;
  isTargeted: boolean;
  businessType?: BusinessType;
  category?: ExcludedCategory | "business";
  confidence: number; // 0-1
  reason: string;
}

export interface TargetingInput {
  url: string;
  detectedBusinessType?: string;
  detectedCategory?: string;
  pageContent?: string;
  country?: string;
  industry?: string;
}
