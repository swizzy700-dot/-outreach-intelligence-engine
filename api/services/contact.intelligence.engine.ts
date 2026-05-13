import {
  extractEmailCandidates,
  selectBusinessEmailForWebsite,
  validateBusinessWebsiteForLead,
} from "../../core/lead-validation";

export type ContactCheckResult = {
  hasContact: boolean;
  emails: string[];
  sourcePages: string[];
  rejectedEmails: Array<{
    email: string;
    reason: string;
    sourcePage: string;
  }>;
  reason?: string;
};

async function fetchPage(url: string): Promise<string | null> {
  try {
    const timeout = AbortSignal.timeout(8_000);
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; OutreachBot/1.0)",
      },
      signal: timeout,
    });

    if (!res.ok) return null;

    return await res.text();
  } catch {
    return null;
  }
}

export async function checkContactInfo(baseUrl: string): Promise<ContactCheckResult> {
  const websiteValidation = validateBusinessWebsiteForLead(baseUrl);
  if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
    return {
      hasContact: false,
      emails: [],
      sourcePages: [],
      rejectedEmails: [],
      reason: websiteValidation.reason,
    };
  }

  const websiteUrl = websiteValidation.normalizedUrl;
  const visitedPages: string[] = [];
  const rejectedEmails: ContactCheckResult["rejectedEmails"] = [];
  let emails: string[] = [];

  const contactPaths = [
    "",
    "/contact",
    "/contact-us",
    "/about",
    "/about-us",
    "/team",
    "/staff",
    "/locations",
    "/office",
    "/get-in-touch",
  ];

  const origin = new URL(websiteUrl).origin;
  const pagesToVisit = [...new Set(contactPaths.map((path) => `${origin}${path}`))];

  for (const url of pagesToVisit) {
    const html = await fetchPage(url);

    if (!html) {
      continue;
    }

    visitedPages.push(url);

    const selection = selectBusinessEmailForWebsite(
      extractEmailCandidates(html),
      websiteUrl,
    );

    rejectedEmails.push(
      ...selection.rejected.map((rejection) => ({
        ...rejection,
        sourcePage: url,
      })),
    );

    if (selection.email) {
      emails.push(selection.email);
      break;
    }
  }

  emails = [...new Set(emails)];

  return {
    hasContact: emails.length > 0,
    emails,
    sourcePages: visitedPages,
    rejectedEmails,
    reason:
      emails.length > 0
        ? "Domain-matched business email found"
        : "No domain-matched business email found",
  };
}
