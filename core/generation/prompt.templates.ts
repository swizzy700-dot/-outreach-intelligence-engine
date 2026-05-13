export type MessageTone = "soft" | "neutral" | "urgent";

export const SUBJECTS_BY_TONE: Record<MessageTone, readonly string[]> = {
  soft: [
    "Website optimization observation",
    "A small website improvement idea",
    "Quick note about your website",
  ],
  neutral: [
    "Quick insight about your website performance",
    "Potential conversion improvement opportunity for your site",
    "Website optimization observation",
  ],
  urgent: [
    "Potential conversion improvement opportunity for your site",
    "Quick insight about your website performance",
    "Website performance and conversion opportunity",
  ],
};

export const GREETINGS_BY_TONE: Record<MessageTone, string> = {
  soft: "Hi there,",
  neutral: "Hi there,",
  urgent: "Hi there,",
};

export const OFFER_BY_TONE: Record<MessageTone, string> = {
  soft:
    "If useful, I can share a short breakdown of a few practical improvements that may help.",
  neutral:
    "If useful, I can share a concise breakdown of the specific improvements that could help.",
  urgent:
    "If useful, I can share a short, prioritized breakdown of the improvements that may create the quickest lift.",
};

export const CLOSING = "Best regards,";
