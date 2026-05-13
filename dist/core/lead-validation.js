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
export function validateBusinessWebsiteForLead(value, context = {}) {
    const normalizedUrl = normalizeWebsiteUrl(value);
    if (!normalizedUrl) {
        return { valid: false, reason: "Website URL is missing or invalid" };
    }
    const parsed = new URL(normalizedUrl);
    const hostname = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    const rootDomain = getRegistrableDomain(hostname);
    if (!rootDomain || !hostname.includes(".")) {
        return {
            valid: false,
            reason: "Website host is not a public business domain",
            normalizedUrl,
            hostname,
        };
    }
    if (matchesDomainSuffix(hostname, EXCLUDED_DOMAIN_SUFFIXES)) {
        return {
            valid: false,
            reason: "Website is a platform, directory, search engine, or content site",
            normalizedUrl,
            hostname,
            rootDomain,
        };
    }
    if (EXCLUDED_HOST_PARTS.some((part) => hostname.includes(part))) {
        return {
            valid: false,
            reason: "Website host points to a system, docs, support, or content area",
            normalizedUrl,
            hostname,
            rootDomain,
        };
    }
    if (EXCLUDED_PATH_PARTS.some((part) => pathname === part || pathname.startsWith(`${part}/`))) {
        return {
            valid: false,
            reason: "Website URL points to non-business content instead of a business site",
            normalizedUrl,
            hostname,
            rootDomain,
        };
    }
    if (EXCLUDED_FILE_EXTENSIONS.some((extension) => pathname.endsWith(extension))) {
        return {
            valid: false,
            reason: "Website URL points to a file asset instead of a business site",
            normalizedUrl,
            hostname,
            rootDomain,
        };
    }
    const businessName = normalizeText(context.name ?? "");
    if (businessName &&
        INVALID_BUSINESS_NAME_PARTS.some((part) => businessName.includes(part))) {
        return {
            valid: false,
            reason: "SERP title describes non-business content",
            normalizedUrl,
            hostname,
            rootDomain,
        };
    }
    return {
        valid: true,
        reason: "Website appears to be a real business domain",
        normalizedUrl,
        hostname,
        rootDomain,
    };
}
export function validateBusinessEmailForWebsite(value, websiteUrl) {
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
    if (normalizedLocalPart.startsWith("noreply") ||
        normalizedLocalPart.startsWith("no-reply") ||
        normalizedLocalPart.startsWith("support") ||
        normalizedLocalPart.startsWith("admin") ||
        normalizedLocalPart.startsWith("system")) {
        return {
            valid: false,
            reason: "Email local part is a system or support mailbox",
            normalizedEmail,
            emailDomain: emailHost,
        };
    }
    if (emailHost.includes("..") || matchesDomainSuffix(emailHost, BLOCKED_EMAIL_DOMAIN_SUFFIXES)) {
        return {
            valid: false,
            reason: "Email domain is a platform, disposable, or non-business provider",
            normalizedEmail,
            emailDomain: emailHost,
        };
    }
    const websiteValidation = validateBusinessWebsiteForLead(websiteUrl);
    if (!websiteValidation.valid || !websiteValidation.rootDomain) {
        return {
            valid: false,
            reason: "Website domain cannot be verified for email matching",
            normalizedEmail,
            emailDomain: emailHost,
        };
    }
    const emailRootDomain = getRegistrableDomain(emailHost);
    if (!emailRootDomain || emailRootDomain !== websiteValidation.rootDomain) {
        return {
            valid: false,
            reason: "Email domain does not match the verified business website domain",
            normalizedEmail,
            emailDomain: emailRootDomain ?? emailHost,
            websiteDomain: websiteValidation.rootDomain,
        };
    }
    return {
        valid: true,
        reason: "Email is domain-matched and business-relevant",
        normalizedEmail,
        emailDomain: emailRootDomain,
        websiteDomain: websiteValidation.rootDomain,
    };
}
export function selectBusinessEmailForWebsite(candidates, websiteUrl) {
    const rejected = [];
    const uniqueCandidates = unique(candidates.map((candidate) => normalizeEmailAddress(candidate)).filter(isString));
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
export function extractEmailCandidates(value) {
    const decodedValue = decodeHtmlText(value);
    const mailtoEmails = [...decodedValue.matchAll(/mailto:([^"'?#\s>]+)/gi)].map((match) => match[1] ?? "");
    const patternEmails = decodedValue.match(EMAIL_PATTERN) ?? [];
    return unique([...mailtoEmails, ...patternEmails].map(normalizeEmailAddress).filter(isString));
}
export function normalizeEmailAddress(value) {
    const decoded = safelyDecodeURIComponent(decodeHtmlText(value))
        .trim()
        .replace(/^mailto:/i, "")
        .replace(/[),.;:!?]+$/g, "")
        .toLowerCase();
    const match = decoded.match(EMAIL_PATTERN);
    EMAIL_PATTERN.lastIndex = 0;
    return match?.[0] ?? null;
}
export function normalizeWebsiteUrl(value) {
    const rawValue = decodeHtmlText(value ?? "").trim();
    if (!rawValue) {
        return null;
    }
    const withProtocol = rawValue.startsWith("//")
        ? `https:${rawValue}`
        : /^https?:\/\//i.test(rawValue)
            ? rawValue
            : `https://${rawValue}`;
    try {
        const candidate = new URL(withProtocol);
        if (!["http:", "https:"].includes(candidate.protocol)) {
            return null;
        }
        candidate.hash = "";
        candidate.username = "";
        candidate.password = "";
        return candidate.toString();
    }
    catch {
        return null;
    }
}
export function getRegistrableDomain(hostnameOrUrl) {
    const hostname = getHostname(hostnameOrUrl);
    if (!hostname) {
        return null;
    }
    const labels = hostname.split(".").filter(Boolean);
    if (labels.length < 2) {
        return null;
    }
    const lastTwoLabels = labels.slice(-2).join(".");
    if (TWO_PART_TLDS.has(lastTwoLabels) && labels.length >= 3) {
        return labels.slice(-3).join(".");
    }
    return lastTwoLabels;
}
export function getHostname(value) {
    if (!value) {
        return null;
    }
    try {
        const parsed = value.includes("://")
            ? new URL(value)
            : new URL(`https://${value}`);
        return parsed.hostname.replace(/^www\./, "").toLowerCase();
    }
    catch {
        const hostname = value.replace(/^www\./, "").toLowerCase();
        return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(hostname) ? hostname : null;
    }
}
export function decodeHtmlText(value) {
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
function matchesDomainSuffix(hostname, suffixes) {
    return suffixes.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
}
function normalizeText(value) {
    return decodeHtmlText(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}
function safelyDecodeURIComponent(value) {
    try {
        return decodeURIComponent(value);
    }
    catch {
        return value;
    }
}
function unique(values) {
    return [...new Set(values)];
}
function isString(value) {
    return typeof value === "string" && value.length > 0;
}
