import { targetingConfig } from "../../config/targeting.config";
import type {
  BusinessType,
  ExcludedCategory,
  TargetingCriteria,
  TargetingInput,
  TargetingResult,
} from "./types";

// ============================================
// TARGETING SERVICE
// ============================================
// Validates if a lead matches targeting criteria

const EXCLUDED_PATTERNS: Record<ExcludedCategory, RegExp[]> = {
  blog: [/\/(blog|articles|posts)/i, /blog\./i, /wordpress\.com$/i],
  news_site: [/news\./i, /cnn\./i, /bbc\./i, /foxnews\./i, /reuters\./i],
  directory: [/directory\./i, /list\./i, /find\./i, /yelp\./i, /bbb\./i],
  marketplace: [/amazon\./i, /ebay\./i, /etsy\./i, /marketplace\./i, /shop\./i],
  forum: [/forum\./i, /community\./i, /discuss\./i, /reddit\./i],
  social_media_page: [/facebook\./i, /instagram\./i, /twitter\./i, /linkedin\./i, /tiktok\./i],
  personal_site: [/portfolio\./i, /about\./i, /personal\./i, /me\./i, /name\./i],
  portfolio_only_site: [/portfolio\./i, /gallery\./i, /showcase\./i],
  job_board: [/jobs\./i, /careers\./i, /indeed\./i, /linkedin\.com\/jobs/i],
  review_site: [/reviews?\./i, /rating\./i, /trustpilot\./i, /glassdoor\./i],
  non_business_page: [/about\./i, /contact\./i, /terms\./i, /privacy\./i],
  random_site: [], // Fallback for uncategorized
};

const BUSINESS_PATTERNS: Record<BusinessType, RegExp[]> = {
  real_estate_agency: [/realtor/i, /real.?estate.?agency/i, /properties?/i],
  real_estate_brokerage: [/brokerage/i, /brokers?/i, /real.?estate.?broker/i],
  property_management_company: [/property.?management/i, /rental.?management/i],
  commercial_real_estate_company: [/commercial.?real.?estate/i, /cre/i, /office.?space/i],
  real_estate_developer: [/developer/i, /development/i, /new.?construction/i],
  real_estate_investment_company: [/investment/i, /investing/i, /rei/i, /capital/i],
  mortgage_broker: [/mortgage/i, /loan.?officer/i, /lending/i],
  title_company: [/title.?company/i, /escrow/i, /closing/i],
  home_inspection_company: [/home.?inspection/i, /inspector/i, /property.?inspection/i],
  real_estate_photography_company: [/real.?estate.?photo/i, /property.?photo/i, /virtual.?tour/i],
};

// ============================================
// PUBLIC API
// ============================================

export function validateTarget(input: TargetingInput): TargetingResult {
  const { url } = input;

  // Check if URL matches excluded categories
  const excludedCategory = detectExcludedCategory(url);
  if (excludedCategory) {
    return {
      url,
      isTargeted: false,
      category: excludedCategory,
      confidence: 0.9,
      reason: `URL matches excluded category: ${excludedCategory}`,
    };
  }

  // Detect business type
  const businessType = input.detectedBusinessType
    ? (input.detectedBusinessType as BusinessType)
    : detectBusinessType(url, input.pageContent);

  // Check if business type is allowed
  if (businessType && isAllowedBusinessType(businessType)) {
    return {
      url,
      isTargeted: true,
      businessType,
      category: "business",
      confidence: 0.8,
      reason: `Valid business type: ${businessType}`,
    };
  }

  // If no business type detected, reject if strict mode
  return {
    url,
    isTargeted: false,
    confidence: 0.5,
    reason: businessType
      ? `Business type not in allowed list: ${businessType}`
      : "Could not determine business type",
  };
}

export function filterTargets(inputs: TargetingInput[]): TargetingResult[] {
  return inputs.map((input) => validateTarget(input));
}

export function getTargetingCriteria(): TargetingCriteria {
  return {
    allowedBusinessTypes: targetingConfig.allowedBusinessTypes,
    excludedCategories: targetingConfig.excludedCategories,
    targetCountry: targetingConfig.defaultCountry,
    targetIndustries: targetingConfig.defaultIndustries,
  };
}

// ============================================
// INTERNAL HELPERS
// ============================================

function detectExcludedCategory(url: string): ExcludedCategory | null {
  const lowerUrl = url.toLowerCase();

  for (const [category, patterns] of Object.entries(EXCLUDED_PATTERNS)) {
    for (const pattern of patterns) {
      if (pattern.test(lowerUrl)) {
        return category as ExcludedCategory;
      }
    }
  }

  return null;
}

function detectBusinessType(
  url: string,
  pageContent?: string
): BusinessType | null {
  const textToCheck = `${url} ${pageContent || ""}`.toLowerCase();

  for (const [businessType, patterns] of Object.entries(BUSINESS_PATTERNS)) {
    for (const pattern of patterns) {
      if (pattern.test(textToCheck)) {
        return businessType as BusinessType;
      }
    }
  }

  return null;
}

function isAllowedBusinessType(businessType: BusinessType): boolean {
  return targetingConfig.allowedBusinessTypes.includes(businessType);
}
