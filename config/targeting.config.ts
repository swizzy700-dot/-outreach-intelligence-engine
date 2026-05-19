type AllowedBusinessType =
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

type ExcludedTargetCategory =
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

interface TargetingConfig {
  defaultCountry: "United States";
  defaultIndustries: readonly ["real estate"];
  allowedBusinessTypes: readonly AllowedBusinessType[];
  excludedCategories: readonly ExcludedTargetCategory[];
  /** Countries explicitly disabled for discovery (empty = all countries allowed). */
  disabledCountries: readonly string[];
}

const targetingConfig = {
  defaultCountry: "United States",
  defaultIndustries: ["real estate"],
  disabledCountries: [] as const,
  allowedBusinessTypes: [
    "real_estate_agency",
    "real_estate_brokerage",
    "property_management_company",
    "commercial_real_estate_company",
    "real_estate_developer",
    "real_estate_investment_company",
    "mortgage_broker",
    "title_company",
    "home_inspection_company",
    "real_estate_photography_company",
  ],
  excludedCategories: [
    "blog",
    "news_site",
    "directory",
    "marketplace",
    "forum",
    "social_media_page",
    "personal_site",
    "portfolio_only_site",
    "job_board",
    "review_site",
    "non_business_page",
    "random_site",
  ],
} as const satisfies TargetingConfig;

export { targetingConfig };
