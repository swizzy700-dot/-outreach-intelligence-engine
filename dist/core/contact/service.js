import { extractEmailCandidates, selectBusinessEmailForWebsite, validateBusinessWebsiteForLead, } from "../lead-validation";
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_HTML_BYTES = 750_000;
const CONTACT_LINK_PATTERN = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
const CONTACT_PATH_SIGNALS = [
    "contact",
    "contact-us",
    "contactus",
    "get-in-touch",
    "reach-us",
    "locations",
    "office",
];
async function discoverContact(url, options = {}) {
    const websiteValidation = validateBusinessWebsiteForLead(url);
    if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
        return buildRejectedResult(url, false, websiteValidation.reason);
    }
    const normalizedUrl = websiteValidation.normalizedUrl;
    const fetcher = options.fetcher ?? getDefaultFetch();
    if (!fetcher) {
        return buildRejectedResult(normalizedUrl, false, "Contact discovery requires a fetch implementation");
    }
    const homepageHtml = await fetchHtml(normalizedUrl, fetcher, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    if (!homepageHtml) {
        return buildRejectedResult(normalizedUrl, false, "Homepage could not be loaded");
    }
    const homepageEmail = findFirstValidBusinessEmail(homepageHtml, normalizedUrl);
    if (homepageEmail) {
        return buildAcceptedResult(normalizedUrl, homepageEmail, false, "footer");
    }
    const contactPageUrl = findContactPageUrl(homepageHtml, normalizedUrl);
    if (!contactPageUrl) {
        return buildRejectedResult(normalizedUrl, false, "No contact page or domain-matched business email found");
    }
    const contactPageHtml = await fetchHtml(contactPageUrl, fetcher, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    if (!contactPageHtml) {
        return buildRejectedResult(normalizedUrl, true, "Contact page could not be loaded");
    }
    const contactPageEmail = findFirstValidBusinessEmail(contactPageHtml, normalizedUrl);
    if (!contactPageEmail) {
        return buildRejectedResult(normalizedUrl, true, "Contact page did not contain a valid business email");
    }
    return buildAcceptedResult(normalizedUrl, contactPageEmail, true, "contact-page");
}
async function validateContactGate(url, options = {}) {
    const result = await discoverContact(url, options);
    return result.isValidLead ? result : null;
}
async function fetchHtml(url, fetcher, timeoutMs) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetcher(url, {
            headers: {
                accept: "text/html,application/xhtml+xml",
                "user-agent": "solo-outreach-contact-discovery/1.0",
            },
            redirect: "follow",
            signal: controller.signal,
        });
        if (!response.ok) {
            return null;
        }
        const html = await response.text();
        return html.slice(0, MAX_HTML_BYTES);
    }
    catch {
        return null;
    }
    finally {
        clearTimeout(timeout);
    }
}
function findFirstValidBusinessEmail(html, websiteUrl) {
    const selection = selectBusinessEmailForWebsite(extractEmailCandidates(html), websiteUrl);
    return selection.email;
}
function findContactPageUrl(html, baseUrl) {
    const base = new URL(baseUrl);
    for (const match of html.matchAll(CONTACT_LINK_PATTERN)) {
        const href = match[1] ?? match[2] ?? match[3] ?? "";
        const label = stripHtml(match[4] ?? "");
        const contactUrl = resolveContactUrl(href, label, base);
        if (contactUrl) {
            return contactUrl;
        }
    }
    return null;
}
function resolveContactUrl(href, label, base) {
    if (!href || href.startsWith("#") || href.startsWith("mailto:")) {
        return null;
    }
    let candidate;
    try {
        candidate = new URL(decodeHtmlText(href), base);
    }
    catch {
        return null;
    }
    if (candidate.hostname !== base.hostname) {
        return null;
    }
    const searchableText = `${candidate.pathname} ${label}`.toLowerCase();
    const isContactLink = CONTACT_PATH_SIGNALS.some((signal) => searchableText.includes(signal));
    return isContactLink ? candidate.toString() : null;
}
function decodeHtmlText(value) {
    return value
        .replace(/&commat;/gi, "@")
        .replace(/&#64;/g, "@")
        .replace(/&#x40;/gi, "@")
        .replace(/&period;/gi, ".")
        .replace(/&#46;/g, ".")
        .replace(/&amp;/gi, "&");
}
function stripHtml(value) {
    return decodeHtmlText(value.replace(/<[^>]*>/g, " ")).trim();
}
function buildAcceptedResult(url, email, contactPageFound, emailSource) {
    return {
        url,
        hasEmail: true,
        email,
        contactPageFound,
        emailSource,
        isValidLead: true,
    };
}
function buildRejectedResult(url, contactPageFound = false, rejectionReason = "Lead failed contact validation") {
    return {
        url,
        hasEmail: false,
        email: null,
        contactPageFound,
        emailSource: "unknown",
        isValidLead: false,
        rejectionReason,
    };
}
function getDefaultFetch() {
    if (!globalThis.fetch) {
        return null;
    }
    return globalThis.fetch;
}
export { discoverContact, validateContactGate };
