export type EmailSource = "footer" | "contact-page" | "unknown";

export interface ContactResult {
  url: string;
  hasEmail: boolean;
  email: string | null;
  contactPageFound: boolean;
  emailSource: EmailSource;
  isValidLead: boolean;
}

export interface ContactDiscoveryOptions {
  fetcher?: ContactFetch;
  timeoutMs?: number;
}

export interface ContactFetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

export type ContactFetch = (
  url: string,
  init?: {
    headers?: Record<string, string>;
    redirect?: "follow";
    signal?: AbortSignal;
  },
) => Promise<ContactFetchResponse>;
