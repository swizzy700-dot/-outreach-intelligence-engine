export type MessageTone = "soft" | "neutral" | "urgent";

export const SUBJECTS_BY_TONE: Record<MessageTone, readonly string[]> = {
  soft: [
    "Quick thought about your website",
    "Small idea for your website",
    "Noticed something on your site",
  ],
  neutral: [
    "Quick observation about your website",
    "A small improvement idea for your site",
    "Noticed something that may help your site",
  ],
  urgent: [
    "Quick insight on your website performance",
    "Something that may be affecting your site",
    "Website improvement opportunity",
  ],
};

export const GREETINGS_BY_TONE: Record<MessageTone, string> = {
  soft: "Hey, hope you're doing well,",
  neutral: "Hi, I was just looking at your website,",
  urgent: "Hi there, I had a quick look at your website,",
};

export const OFFER_BY_TONE: Record<MessageTone, string> = {
  soft:
    "If it's helpful, I can share a few simple things I noticed that might improve performance or visibility.",
  neutral:
    "If useful, I can quickly point out a few things that may help improve performance and conversions.",
  urgent:
    "If helpful, I can send a short breakdown of the key issues and what you could fix for faster results.",
};

export const CLOSING = "Best regards,";