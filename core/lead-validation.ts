import { scoreLead } from "../core/scoring";
export interface BusinessWebsiteValidation {
  valid: boolean;
  reason: string;
  normalizedUrl?: string;
  hostname?: string;
  rootDomain?: string;
}

export interface BusinessEmailValidation {
  valid: boolean;
  reason: string;
  normalizedEmail?: string;
  emailDomain?: string;
  websiteDomain?: string;
}

export interface EmailSelection {
  email: string | null;
  rejected: Array<{
    email: string;
    reason: string;
  }>;
}
export interface LeadScoringInput {
  analysis: {
    url: string;
    performanceScore: number;
    seoScore: number;
    uxScore: number;
    issues: string[];
  };
  contact: {
    hasEmail: boolean;
    email: string | null;
  };
}

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const COMPLETE_EMAIL_PATTERN = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

const TWO_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.za",
  "com.br",
  "com.mx",
  "com.sg",
  "com.hk",
  "co.in",
]);

const EXCLUDED_DOMAIN_SUFFIXES = [
  "google.com",
  "bing.com",
  "duckduckgo.com",
  "yahoo.com",
  "baidu.com",
  "yandex.com",
  "ask.com",
  "aol.com",
  "search.com",
  "brave.com",
  "reddit.com",
  "medium.com",
  "substack.com",
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "tiktok.com",
  "pinterest.com",
  "wikipedia.org",
  "wikimedia.org",
  "w3.org",
  "whatwg.org",
  "schema.org",
  "ietf.org",
  "rfc-editor.org",
  "github.com",
  "gitlab.com",
  "bitbucket.org",
  "readthedocs.io",
  "gitbook.io",
  "notion.site",
  "wordpress.com",
  "blogspot.com",
  "tumblr.com",
  "wixsite.com",
  "wix.com",
  "squarespace.com",
  "weebly.com",
  "webflow.io",
  "site123.me",
  "godaddysites.com",
  "myshopify.com",
  "shopify.com",
  "yelp.com",
  "yellowpages.com",
  "angi.com",
  "angieslist.com",
  "houzz.com",
  "trustpilot.com",
  "glassdoor.com",
  "indeed.com",
  "monster.com",
  "ziprecruiter.com",
  "crunchbase.com",
  "zoominfo.com",
  "apollo.io",
  "clutch.co",
  "g2.com",
  "capterra.com",
  "amazon.com",
  "walmart.com",
  "target.com",
  "bestbuy.com",
  "homedepot.com",
  "costco.com",
  "ikea.com",
  "wayfair.com",
  "etsy.com",
  "ebay.com",
  "booking.com",
  "tripadvisor.com",
  "airbnb.com",
  "craigslist.org",
  "buzzfeed.com",
  "huffpost.com",
  "forbes.com",
  "nytimes.com",
  "techcrunch.com",
  "mashable.com",
  "cnn.com",
  "bbc.com",
  // AI/SaaS/Software tools (non-business targets)
  "microsoft.com",
  "apple.com",
  "adobe.com",
  "salesforce.com",
  "huggingface.co",
  "openai.com",
  "chatgpt.com",
  "deepai.org",
  "quillbot.com",
  "grammarly.com",
  "perplexity.ai",
  "anthropic.com",
  "zhihu.com",
  // Government/Institutional (non-business)
  "bbb.org",
  "gov.com",
  "edu",
  // General directories
  "directory.com",
  "directories.com",
];

const EXCLUDED_HOST_PARTS = [
  "localhost",
  "127.0.0.1",
  "captcha",
  "cdn.",
  "assets.",
  "static.",
  "mail.",
  "email.",
  "smtp.",
  "imap.",
  "docs.",
  "developer.",
  "developers.",
  "api.",
  "status.",
  "help.",
  "support.",
  "community.",
  "forum.",
  "blog.",
  "news.",
];

const EXCLUDED_PATH_PARTS = [
  "/blog",
  "/blogs",
  "/news",
  "/article",
  "/articles",
  "/post",
  "/posts",
  "/forum",
  "/forums",
  "/community",
  "/docs",
  "/documentation",
  "/tr",
  "/standards",
  "/spec",
  "/specs",
  "/specification",
  "/specifications",
  "/rfc",
  "/developer",
  "/developers",
  "/api",
  "/status",
  "/help",
  "/support",
  "/login",
  "/signin",
  "/sign-in",
  "/register",
  "/signup",
  "/admin",
  "/dashboard",
  "/jobs",
  "/careers",
  "/privacy",
  "/terms",
  "/tag",
  "/category",
  "/author",
  "/search",
];

const EXCLUDED_FILE_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".svg",
  ".webp",
  ".ico",
  ".xml",
  ".dtd",
  ".xsd",
  ".xsl",
  ".xslt",
  ".rdf",
  ".ent",
  ".mod",
  ".dcl",
  ".rss",
  ".json",
  ".txt",
  ".zip",
];

const BLOCKED_EMAIL_LOCAL_PARTS = new Set([
  "admin",
  "administrator",
  "root",
  "system",
  "support",
  "help",
  "helpdesk",
  "service",
  "customerservice",
  "customer.service",
  "noreply",
  "no-reply",
  "no.reply",
  "donotreply",
  "do-not-reply",
  "do.not.reply",
  "postmaster",
  "hostmaster",
  "webmaster",
  "abuse",
  "security",
  "privacy",
  "legal",
  "compliance",
  "billing",
  "accounts",
  "accounting",
  "example",
  "test",
  // Monitoring/automation emails
  "sentry",
  "monitoring",
  "alerting",
  "alerts",
  "noreply-alerts",
  "notifications",
  "notify",
  "notification",
  "updates",
  "no-notifications",
  "bot",
  "robot",
  "automated",
  "automated.message",
  "auto-reply",
  "autoreply",
  "mailer-daemon",
  "mailer",
  "delivery",
  "bounces",
  "bounce",
]);

const BLOCKED_EMAIL_DOMAIN_SUFFIXES = [
  "example.com",
  "example.org",
  "example.net",
  "localhost",
  "mailchimp.com",
  "sendgrid.net",
  "sendgrid.com",
  "hubspot.com",
  "zendesk.com",
  "intercom.io",
  "freshdesk.com",
  "salesforce.com",
  "wix.com",
  "wixsite.com",
  "squarespace.com",
  "shopify.com",
  "myshopify.com",
  "wordpress.com",
  "google.com",
  "gmail.com",
  "yahoo.com",
  "hotmail.com",
  "outlook.com",
  "icloud.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
];

const INVALID_BUSINESS_NAME_PARTS = [
  "search result",
  "search results",
  "privacy policy",
  "terms of",
  "log in",
  "login",
  "sign in",
  "careers",
  "jobs",
  "news",
  "blog",
  "forum",
  "docs",
  "documentation",
];

/** Condition 1 — dictionaries, encyclopedias, knowledge bases */
const DICTIONARY_ENCYCLOPEDIA_KNOWLEDGE_DOMAINS = [
  "britannica.com",
  "merriam-webster.com",
  "dictionary.com",
  "thefreedictionary.com",
  "collinsdictionary.com",
  "usdictionary.com",
  "definitions.net",
  "vocabulary.com",
  "wordreference.com",
  "yourdictionary.com",
  "wiktionary.org",
  "investopedia.com",
  "ourcrowd.com",
  "mechforged.com",
  "engineeringproductdesign.com",
  "schemas.live.com",
  "live.com",
  "howstuffworks.com",
  "thoughtco.com",
  "reference.com",
  "infoplease.com",
  "encyclopedia.com",
  "wikipedia.org",
  "wikimedia.org",
  "fandom.com",
  "quora.com",
  "stackexchange.com",
  "stackoverflow.com",
] as const;

const KNOWLEDGE_BASE_PATH_MARKERS = [
  "/dictionary",
  "/definition",
  "/definitions",
  "/wiki",
  "/technology/",
  "/learn/",
  "/knowledge-base",
  "/knowledge_base",
  "/what-is-",
  "/glossary",
  "/encyclopedia",
] as const;

/** Condition 2 — news, editorial, article-only publishers */
const NEWS_ARTICLE_ONLY_DOMAINS = [
  "constructiondive.com",
  "construction-today.com",
  "manufacturing.net",
  "techcrunch.com",
  "forbes.com",
  "bloomberg.com",
  "reuters.com",
  "cnn.com",
  "bbc.com",
  "nytimes.com",
  "wsj.com",
  "huffpost.com",
  "mashable.com",
  "businessinsider.com",
  "theverge.com",
  "wired.com",
  "arstechnica.com",
  "zdnet.com",
] as const;

const ARTICLE_ONLY_PATH_MARKERS = [
  "/news",
  "/article",
  "/articles",
  "/post",
  "/posts",
  "/story",
  "/stories",
  "/press",
  "/press-release",
  "/outlook",
  "/insights/",
  "/resource-center/",
  "/resources/articles",
  "/portal/resource/articles",
  "/blog/",
  "/blogs/",
  "/editorial",
  "/opinion",
] as const;

/** Condition 3 — directories, aggregators, listing platforms */
const DIRECTORY_AGGREGATOR_DOMAINS = [
  "realtor.com",
  "zillow.com",
  "trulia.com",
  "redfin.com",
  "homes.com",
  "apartments.com",
  "loopnet.com",
  "yelp.com",
  "yellowpages.com",
  "angi.com",
  "angieslist.com",
  "houzz.com",
  "bbb.org",
  "manta.com",
  "superpages.com",
  "citysearch.com",
  "foursquare.com",
  "hotfrog.com",
  "brownbook.net",
  "albconnection.com",
  "biggerpockets.com",
  "alignable.com",
  "thumbtack.com",
  "homeadvisor.com",
  "bark.com",
  "expertise.com",
  "clutch.co",
  "g2.com",
  "capterra.com",
  "trustpilot.com",
  "tripadvisor.com",
  "indeed.com",
  "glassdoor.com",
  "crunchbase.com",
  "zoominfo.com",
  "apollo.io",
] as const;

const DIRECTORY_PATH_MARKERS = [
  "/directory",
  "/directories",
  "/listing",
  "/listings",
  "/category/",
  "/categories/",
  "/search?",
  "/find-a-",
  "/businesses/category",
  "/albanianbusinesses",
] as const;

/** Shallow paths acceptable for a commercial homepage */
const COMMERCIAL_HOMEPAGE_PATHS = new Set([
  "",
  "/",
  "/home",
  "/index",
  "/index.html",
  "/index.htm",
  "/about",
  "/about-us",
  "/contact",
  "/contact-us",
  "/services",
  "/products",
  "/solutions",
  "/company",
  "/commercial",
  "/residential",
]);

const COMMERCIAL_DOMAIN_HINTS = [
  "construction",
  "build",
  "contractor",
  "realty",
  "realestate",
  "properties",
  "plumbing",
  "roofing",
  "hvac",
  "dental",
  "clinic",
  "law",
  "legal",
  "insurance",
  "manufacturing",
  "industrial",
  "logistics",
  "consulting",
  "agency",
  "services",
  "solutions",
  "corp",
  "company",
  "inc",
  "llc",
  "group",
  "partners",
] as const;

const COMMERCIAL_PATH_HINTS = [
  "/services",
  "/products",
  "/solutions",
  "/commercial",
  "/residential",
  "/projects",
  "/portfolio",
  "/industries",
  "/markets",
  "/leasing",
  "/properties",
  "/contact",
] as const;

const PHONE_PATTERN =
  /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)?\d{3}[-.\s]?\d{4}/;

export type LeadValidationGateResult = BusinessWebsiteValidation & {
  failedCondition?: 1 | 2 | 3 | 4 | 5 | 6;
};

export type LeadValidationGateMode = "discovery" | "send";

export type LeadValidationGateInput = {
  websiteUrl: string | null | undefined;
  name?: string;
  industry?: string;
  email?: string | null;
  phone?: string | null;
  contactPageUrl?: string | null;
  /** When true, a domain-matched email or business phone is required (full lead). */
  requireContact?: boolean;
  /** discovery = permissive (pipeline flow); send = strict (outreach-ready). */
  gateMode?: LeadValidationGateMode;
};

function gateFailure(
  condition: 1 | 2 | 3 | 4 | 5 | 6,
  reason: string,
  partial: Partial<BusinessWebsiteValidation> = {},
): LeadValidationGateResult {
  return {
    valid: false,
    reason,
    failedCondition: condition,
    ...partial,
  };
}

function isDictionaryEncyclopediaOrKnowledgeBase(
  hostname: string,
  pathname: string,
): boolean {
  if (matchesDomainSuffix(hostname, DICTIONARY_ENCYCLOPEDIA_KNOWLEDGE_DOMAINS)) {
    return true;
  }

  return KNOWLEDGE_BASE_PATH_MARKERS.some(
    (marker) => pathname === marker || pathname.includes(marker),
  );
}

function isNewsOrArticleOnlyPage(hostname: string, pathname: string): boolean {
  if (matchesDomainSuffix(hostname, NEWS_ARTICLE_ONLY_DOMAINS)) {
    return true;
  }

  return ARTICLE_ONLY_PATH_MARKERS.some(
    (marker) => pathname === marker || pathname.includes(marker),
  );
}

function isDirectoryOrAggregator(hostname: string, pathname: string): boolean {
  if (matchesDomainSuffix(hostname, DIRECTORY_AGGREGATOR_DOMAINS)) {
    return true;
  }

  return DIRECTORY_PATH_MARKERS.some(
    (marker) => pathname === marker || pathname.includes(marker),
  );
}

function isBusinessHomepagePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (COMMERCIAL_HOMEPAGE_PATHS.has(normalized)) {
    return true;
  }

  const segments = normalized.split("/").filter(Boolean);
  if (segments.length > 2) {
    return false;
  }

  if (segments.length === 0) {
    return true;
  }

  if (segments.length === 1) {
    return !KNOWLEDGE_BASE_PATH_MARKERS.some((m) =>
      normalized.includes(m.replace(/\/$/, "")),
    );
  }

  return COMMERCIAL_PATH_HINTS.some((hint) => normalized.startsWith(hint));
}

function hasCommercialEntitySignals(
  hostname: string,
  pathname: string,
  businessName: string,
): boolean {
  const hostLower = hostname.toLowerCase();
  const nameLower = businessName.toLowerCase();
  const pathLower = pathname.toLowerCase();

  const hostOrNameSignal = COMMERCIAL_DOMAIN_HINTS.some(
    (hint) => hostLower.includes(hint) || nameLower.includes(hint),
  );
  const pathSignal = COMMERCIAL_PATH_HINTS.some((hint) => pathLower.includes(hint));

  return hostOrNameSignal || pathSignal || isBusinessHomepagePath(pathname);
}

function offersProductOrServiceSignals(
  hostname: string,
  pathname: string,
  businessName: string,
): boolean {
  if (!isBusinessHomepagePath(pathname)) {
    return false;
  }

  const informationalOnly =
    KNOWLEDGE_BASE_PATH_MARKERS.some((m) => pathname.includes(m)) ||
    ARTICLE_ONLY_PATH_MARKERS.some((m) => pathname.includes(m));

  if (informationalOnly) {
    return false;
  }

  return hasCommercialEntitySignals(hostname, pathname, businessName);
}

function hasDirectBusinessContactCapability(input: {
  email?: string | null;
  phone?: string | null;
  contactPageUrl?: string | null;
  websiteUrl: string;
  requireContact: boolean;
}): { valid: boolean; reason: string } {
  const phone = input.phone?.trim() ?? "";
  if (phone && PHONE_PATTERN.test(phone)) {
    return { valid: true, reason: "Business phone available for contact" };
  }

  if (input.contactPageUrl) {
    return { valid: true, reason: "Contact page available for direct contact" };
  }

  if (input.email) {
    const emailValidation = validateBusinessEmailForWebsite(
      input.email,
      input.websiteUrl,
    );
    if (emailValidation.valid) {
      return {
        valid: true,
        reason: "Domain-matched business email available for contact",
      };
    }
    if (input.requireContact) {
      return { valid: false, reason: emailValidation.reason };
    }
  }

  if (!input.requireContact) {
    return {
      valid: true,
      reason: "Business homepage eligible for contact discovery",
    };
  }

  return {
    valid: false,
    reason: "No verified business email or phone for direct contact",
  };
}

/**
 * Lead validation gate — ALL six conditions must pass.
 * Set requireContact=true when validating a send-ready lead (email/phone required).
 */
export function validateLeadValidationGate(
  input: LeadValidationGateInput,
): LeadValidationGateResult {
  const gateMode: LeadValidationGateMode = input.gateMode ?? "send";
  const normalizedUrl = normalizeWebsiteUrl(input.websiteUrl);

  if (!normalizedUrl) {
    return gateFailure(4, "Website URL is missing or invalid");
  }

  const parsed = new URL(normalizedUrl);
  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  const rootDomain = getRegistrableDomain(hostname);
  const businessName = normalizeText(input.name ?? "");
  const baseFields: Partial<BusinessWebsiteValidation> = {
    normalizedUrl,
    hostname,
    rootDomain: rootDomain ?? undefined,
  };

  if (!rootDomain || !hostname.includes(".")) {
    return gateFailure(4, "Website host is not a public business domain", baseFields);
  }

  if (matchesDomainSuffix(hostname, EXCLUDED_DOMAIN_SUFFIXES)) {
    return gateFailure(
      3,
      "Domain is in excluded list (platform, directory, or non-target site)",
      baseFields,
    );
  }

  const isMainDomain = hostname.split(".").length <= 2;
  if (
    gateMode === "send" &&
    EXCLUDED_HOST_PARTS.some((part) => hostname.includes(part)) &&
    isMainDomain
  ) {
    return gateFailure(4, "Likely non-business or utility host", baseFields);
  }

  if (
    gateMode === "send" &&
    EXCLUDED_PATH_PARTS.some((part) => pathname === part || pathname.startsWith(`${part}/`))
  ) {
    return gateFailure(
      2,
      "Website URL points to non-business content instead of a business site",
      baseFields,
    );
  }

  if (EXCLUDED_FILE_EXTENSIONS.some((extension) => pathname.endsWith(extension))) {
    return gateFailure(4, "Website URL points to a file asset instead of a business site", baseFields);
  }

  if (
    gateMode === "send" &&
    businessName &&
    INVALID_BUSINESS_NAME_PARTS.some((part) => businessName.includes(part))
  ) {
    return gateFailure(2, "SERP title describes non-business content", baseFields);
  }

  if (isDictionaryEncyclopediaOrKnowledgeBase(hostname, pathname)) {
    return gateFailure(
      1,
      "URL is a dictionary, encyclopedia, or knowledge-base property",
      baseFields,
    );
  }

  if (gateMode === "send" && isNewsOrArticleOnlyPage(hostname, pathname)) {
    return gateFailure(2, "URL is a news or article-only page, not a commercial entity", baseFields);
  }

  if (isDirectoryOrAggregator(hostname, pathname)) {
    return gateFailure(3, "URL is a directory, aggregator, or listing platform", baseFields);
  }

  if (
    gateMode === "send" &&
    !hasCommercialEntitySignals(hostname, pathname, businessName)
  ) {
    return gateFailure(
      4,
      "URL does not represent a recognizable real commercial entity",
      baseFields,
    );
  }

  if (
    gateMode === "send" &&
    !offersProductOrServiceSignals(hostname, pathname, businessName)
  ) {
    return gateFailure(
      5,
      "URL does not indicate a product or service offering (homepage or commercial path required)",
      baseFields,
    );
  }

  const contactCheck = hasDirectBusinessContactCapability({
    email: input.email,
    phone: input.phone,
    contactPageUrl: input.contactPageUrl,
    websiteUrl: normalizedUrl,
    requireContact: input.requireContact ?? false,
  });

  if (!contactCheck.valid) {
    return gateFailure(6, contactCheck.reason, baseFields);
  }

  return {
    valid: true,
    reason:
      gateMode === "discovery"
        ? "Lead passed discovery-stage validation"
        : "Lead passed all validation gate conditions",
    ...baseFields,
  };
}

/**
 * STAGE A VALIDATION (HIGH RECALL) - Ultra-permissive for raw candidate collection
 * Only checks: URL format, SERP noise filtering, basic domain validity
 * Skips: directory checks, commercial signals, entity validation
 * Used during initial SERP extraction to maximize raw yield
 */
export function validateBusinessWebsiteForDiscovery(
  value: string | null | undefined,
  context: { name?: string; industry?: string } = {},
): BusinessWebsiteValidation {
  const normalizedUrl = normalizeWebsiteUrl(value);

  if (!normalizedUrl) {
    return {
      valid: false,
      reason: "Website URL is missing or invalid",
    };
  }

  try {
    const parsed = new URL(normalizedUrl);
    const hostname = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();

    // -------------------------------
    // SOFT EXCLUSION SYSTEM (SAFE)
    // -------------------------------

    const isExcludedDomain =
      EXCLUDED_DOMAIN_SUFFIXES.some(
        (suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`)
      );

    const isExcludedHost =
      EXCLUDED_HOST_PARTS.some((part) => hostname.includes(part));

    const isExcludedPath =
      EXCLUDED_PATH_PARTS.some(
        (marker) => pathname === marker || pathname.startsWith(`${marker}/`)
      );

    const isExcludedFile =
      EXCLUDED_FILE_EXTENSIONS.some((ext) => pathname.endsWith(ext));

    // 🧠 BUSINESS OVERRIDE SIGNAL (prevents over-filtering real companies)
    const isLikelyBusinessSignal =
      hostname.includes(".com") ||
      hostname.includes(".org") ||
      hostname.includes(".net");

    if (
      (isExcludedDomain || isExcludedHost || isExcludedPath || isExcludedFile) &&
      !isLikelyBusinessSignal
    ) {
      return {
        valid: false,
        reason: "URL appears to be platform, asset, or non-business path",
      };
    }

    // -------------------------------
    // STRUCTURE VALIDATION
    // -------------------------------

    if (!hostname.includes(".") || hostname.split(".").length < 2) {
      return {
        valid: false,
        reason: "Not a valid domain",
      };
    }

    const rootDomain = getRegistrableDomain(hostname);

    if (!rootDomain) {
      return {
        valid: false,
        reason: "Cannot resolve registrable domain",
      };
    }

    // -------------------------------
    // SUCCESS OUTPUT
    // -------------------------------

    return {
      valid: true,
      reason: "Passed discovery-stage collection (Stage A)",
      normalizedUrl,
      hostname,
      rootDomain,
    };
  } catch {
    return {
      valid: false,
      reason: "URL parsing failed",
    };
  }
}

export function validateBusinessWebsiteForLead(
  value: string | null | undefined,
  context: { name?: string; industry?: string } = {},
): BusinessWebsiteValidation {
  return validateLeadValidationGate({
    websiteUrl: value,
    name: context.name,
    industry: context.industry,
    requireContact: false,
    gateMode: "discovery",
  });
}

export function validateBusinessEmailForWebsite(
  value: string | null | undefined,
  websiteUrl: string | null | undefined,
): BusinessEmailValidation {
  const normalizedEmail = normalizeEmailAddress(value ?? "");

  if (!normalizedEmail || !COMPLETE_EMAIL_PATTERN.test(normalizedEmail)) {
    return { valid: false, reason: "Email address is malformed" };
  }

  const [localPart, emailHost] = normalizedEmail.split("@");
  if (!localPart || !emailHost) {
    return { valid: false, reason: "Email address is malformed" };
  }

  const normalizedLocalPart = localPart.toLowerCase();

  if (BLOCKED_EMAIL_LOCAL_PARTS.has(normalizedLocalPart)) {
    return {
      valid: false,
      reason: "Email local part is a system or support mailbox",
      normalizedEmail,
      emailDomain: emailHost,
    };
  }

  const blockedPrefixes = [
    "noreply", "no-reply", "no.reply",
    "support", "helpdesk",
    "admin", "administrator",
    "sentry", "monitoring", "alerting", "alerts", "notifications", "notify",
    "bot", "robot", "automated", "auto-reply", "autoreply",
    "mailer", "bounce", "delivery",
  ] as const;

  for (const prefix of blockedPrefixes) {
    if (normalizedLocalPart.startsWith(prefix)) {
      return {
        valid: false,
        reason: `Email local part starts with blocked prefix: ${prefix}`,
        normalizedEmail,
        emailDomain: emailHost,
      };
    }
  }

  if (
    emailHost.includes("..") ||
    matchesDomainSuffix(emailHost, BLOCKED_EMAIL_DOMAIN_SUFFIXES)
  ) {
    return {
      valid: false,
      reason: "Email domain is a platform, disposable, or non-business provider",
      normalizedEmail,
      emailDomain: emailHost,
    };
  }

  const websiteValidation = resolveWebsiteForEmailMatch(websiteUrl);

  if (!websiteValidation.valid || !websiteValidation.rootDomain) {
    return {
      valid: false,
      reason: "Website domain cannot be verified for email matching",
      normalizedEmail,
      emailDomain: emailHost,
    };
  }

  const emailRootDomain = getRegistrableDomain(emailHost);
  const websiteRoot = websiteValidation.rootDomain;

  if (!emailRootDomain || !websiteRoot) {
    return {
      valid: false,
      reason: "Email or website domain cannot be resolved",
      normalizedEmail,
      emailDomain: emailHost,
    };
  }

  const isMatch =
    emailRootDomain === websiteRoot ||
    emailHost.includes(websiteRoot) ||
    websiteRoot.includes(emailRootDomain);

  if (!isMatch) {
    return {
      valid: false,
      reason: "Email domain not clearly associated with business website",
      normalizedEmail,
      emailDomain: emailRootDomain,
      websiteDomain: websiteRoot,
    };
  }

  return {
    valid: true,
    reason: "Email is domain-matched and business-relevant",
    normalizedEmail,
    emailDomain: emailRootDomain,
    websiteDomain: websiteRoot,
  };
}

export function selectBusinessEmailForWebsite(
  candidates: readonly string[],
  websiteUrl: string,
): EmailSelection {
  const rejected: EmailSelection["rejected"] = [];

  const uniqueCandidates = unique(
    candidates
      .map((candidate) => normalizeEmailAddress(candidate))
      .filter((v): v is string => typeof v === "string" && v.length > 0)
  );

  for (const candidate of uniqueCandidates) {
    const validation = validateBusinessEmailForWebsite(candidate, websiteUrl);

    if (validation.valid && validation.normalizedEmail) {
      return {
        email: validation.normalizedEmail,
        rejected,
      };
    }

    rejected.push({
      email: validation.normalizedEmail ?? candidate,
      reason: validation.reason,
    });
  }

  return {
    email: null,
    rejected,
  };
}

export function extractEmailCandidates(value: string): string[] {
  const decodedValue = decodeHtmlText(value);
  const mailtoEmails = [...decodedValue.matchAll(/mailto:([^"'?#\s>]+)/gi)].map(
    (match) => match[1] ?? "",
  );
  const patternEmails = decodedValue.match(EMAIL_PATTERN) ?? [];

  return unique([...mailtoEmails, ...patternEmails].map(normalizeEmailAddress).filter(isString));
}

export function normalizeEmailAddress(value: string): string | null {
  const decoded = safelyDecodeURIComponent(decodeHtmlText(value))
    .trim()
    .replace(/^mailto:/i, "")
    .replace(/[),.;:!?]+$/g, "")
    .toLowerCase();
  const match = decoded.match(EMAIL_PATTERN);
  EMAIL_PATTERN.lastIndex = 0;

  return match?.[0] ?? null;
}



export function getHostname(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = value.includes("://")
      ? new URL(value)
      : new URL(`https://${value}`);

    return parsed.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    const hostname = value.replace(/^www\./, "").toLowerCase();
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(hostname) ? hostname : null;
  }
}

export function decodeHtmlText(value: string): string {
  return value
    .replace(/&commat;/gi, "@")
    .replace(/&#64;/g, "@")
    .replace(/&#x40;/gi, "@")
    .replace(/&period;/gi, ".")
    .replace(/&#46;/g, ".")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function resolveWebsiteForEmailMatch(
  value: string | null | undefined,
): BusinessWebsiteValidation {
  const normalizedUrl = normalizeWebsiteUrl(value);

  if (!normalizedUrl) {
    return { valid: false, reason: "Website URL is missing or invalid" };
  }

  const parsed = new URL(normalizedUrl);
  const hostname = parsed.hostname.toLowerCase();
  const rootDomain = getRegistrableDomain(hostname);

  if (!rootDomain || !hostname.includes(".")) {
    return {
      valid: false,
      reason: "Website host is not a public business domain",
      normalizedUrl,
      hostname,
    };
  }

  return {
    valid: true,
    reason: "Website domain resolved for email matching",
    normalizedUrl,
    hostname,
    rootDomain,
  };
}

function matchesDomainSuffix(hostname: string, suffixes: readonly string[]): boolean {
  return suffixes.some(
    (suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`)
  );
}

function normalizeText(value: string): string {
  return decodeHtmlText(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function safelyDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function isString(value: string | null): value is string {
  return typeof value === "string" && value.length > 0;
}

export function normalizeWebsiteUrl(value: string | null | undefined): string | null {
  if (!value) return null;

  const raw = value.trim();

  try {
    const url = raw.startsWith("http") ? raw : `https://${raw}`;
    const parsed = new URL(url);

    parsed.hash = "";
    parsed.username = "";
    parsed.password = "";

    return parsed.toString();
  } catch {
    return null;
  }
}

export function getRegistrableDomain(hostname: string): string | null {
  try {
    const parts = hostname.split(".").filter(Boolean);
    if (parts.length < 2) return null;

    return parts.slice(-2).join(".");
  } catch {
    return null;
  }
}

export function finalizeLeadDecision(input: LeadScoringInput & {
  website: string;
  city?: string;
  industry?: string;
}) {
  const scored = scoreLead(input);

  // optional extra contextual rules (keep lightweight)
  const blocked =
    !scored.shouldContact ||
    scored.tier === "low" ||
    scored.score < 60;

  const decision = blocked ? "SKIP" : "SEND";

  return {
    website: input.website,
    url: scored.url,
    score: scored.score,
    tier: scored.tier,

    decision,
    shouldSendEmail: decision === "SEND",

    reason: scored.reasoning.join(" | "),

    meta: {
      city: input.city ?? null,
      industry: input.industry ?? null,
    },
  };
}