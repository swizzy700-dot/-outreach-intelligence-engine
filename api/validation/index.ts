// ============================================
// INPUT VALIDATION LAYER (Zod)
// ============================================

import { z } from "zod";

// ============================================
// CAMPAIGN VALIDATION
// ============================================

export const CampaignConfigSchema = z.object({
  testMode: z.boolean().default(true),
  maxLeads: z.number().int().positive().max(1000).default(100),
  minDelayMs: z.number().int().min(0).default(200),
  maxDelayMs: z.number().int().min(0).default(500),
  emailProvider: z.enum(["gmail", "smtp", "sendgrid", "mock"]).default("gmail"),
  rateLimitPerMinute: z.number().int().positive().max(60).default(10),
  country: z.string().min(1).max(100),
  city: z.string().optional(),
  industries: z.array(z.string()).min(1).default(["plumbing"]).transform((industries) => {
    // Deduplicate industries to ensure unique values
    return [...new Set(industries.map(industry => industry.trim().toLowerCase()))];
  }),
  keywords: z.array(z.string()).optional(),
});

export const LeadInputSchema = z.object({
  url: z.string().url(),
  email: z.string().email().optional(),
  companyName: z.string().min(1).max(200).optional(),
  industry: z.string().min(1).max(100).optional(),
  country: z.string().min(2).max(2).optional(), // ISO country code
});

export const MessagePayloadSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(10000),
});

export const CampaignStartSchema = z.object({
  name: z.string().min(1).max(200),
  leads: z.array(LeadInputSchema).max(1000).default([]), // Default to empty array for real discovery
  config: CampaignConfigSchema.optional(),
});

// ============================================
// TYPES (derived from schemas)
// ============================================

export type CampaignConfig = z.infer<typeof CampaignConfigSchema>;
export type LeadInput = z.infer<typeof LeadInputSchema>;
export type MessagePayload = z.infer<typeof MessagePayloadSchema>;
export type CampaignStartInput = z.infer<typeof CampaignStartSchema>;

// ============================================
// VALIDATION HELPERS
// ============================================

export function validateCampaignConfig(data: unknown): {
  success: boolean;
  data?: CampaignConfig;
  errors?: string[];
} {
  const result = CampaignConfigSchema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    errors: result.error.errors.map((e: z.ZodIssue) => `${e.path.join(".")}: ${e.message}`),
  };
}

export function validateLeadInput(data: unknown): {
  success: boolean;
  data?: LeadInput;
  errors?: string[];
} {
  const result = LeadInputSchema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    errors: result.error.errors.map((e: z.ZodIssue) => `${e.path.join(".")}: ${e.message}`),
  };
}

export function validateMessagePayload(data: unknown): {
  success: boolean;
  data?: MessagePayload;
  errors?: string[];
} {
  const result = MessagePayloadSchema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    errors: result.error.errors.map((e: z.ZodIssue) => `${e.path.join(".")}: ${e.message}`),
  };
}

export function validateCampaignStart(data: unknown): {
  success: boolean;
  data?: CampaignStartInput;
  errors?: string[];
} {
  const result = CampaignStartSchema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    errors: result.error.errors.map((e: z.ZodIssue) => `${e.path.join(".")}: ${e.message}`),
  };
}
