import {
  validateBusinessEmailForWebsite,
  validateLeadValidationGate,
} from "../../core/lead-validation";

export type Lead = {
  id: string;
  email?: string;
  website?: string;
  industry?: string;
  score?: number;
  hasIssue?: boolean;
};

export type Decision = {
  action: "SEND" | "SKIP" | "HOLD";
  reason: string;
  confidence: number;
  messageType: "INSIGHT_BASED" | "GENERIC" | "FOLLOW_UP";
  delayMs: number;
};


export function makeDecision(input: { lead: any; websiteReport: any }) {

   const { lead, websiteReport } = input;
  const gate = validateLeadValidationGate({
    websiteUrl: lead.website,
    name: lead.companyName ?? lead.name,
    industry: lead.industry,
    email: lead.email,
    phone: lead.phone,
    requireContact: true,
  });

  if (!gate.valid || !gate.normalizedUrl) {
    return {
      action: "SKIP",
      reason: gate.failedCondition
        ? `Lead validation gate failed (condition ${gate.failedCondition}): ${gate.reason}`
        : gate.reason,
      confidence: 1,
      messageType: "GENERIC",
      delayMs: 0,
    };
  }

  const emailValidation = validateBusinessEmailForWebsite(
    lead.email,
    gate.normalizedUrl,
  );
  if (!emailValidation.valid) {
    return {
      action: "SKIP",
      reason: emailValidation.reason,
      confidence: 1,
      messageType: "GENERIC",
      delayMs: 0,
    };
  }

  if (
    lead.qualityStatus &&
    lead.qualityStatus !== "premium" &&
    lead.qualityStatus !== "low_priority"
  ) {
    return {
      action: "SKIP",
      reason: `Lead quality score ${lead.quality_score ?? "unknown"} — not eligible for outreach`,
      confidence: 1,
      messageType: "GENERIC",
      delayMs: 0,
    };
  }
  
  // A verified website plus a domain-matched business email can proceed.
  // Intelligence score is informational only after validation succeeds.
  if (emailValidation.normalizedEmail && gate.normalizedUrl) {
    const score =
      (websiteReport.performance +
        websiteReport.seo +
        websiteReport.accessibility +
        websiteReport.bestPractices) /
      4;
    
    return {
      action: "SEND",
      reason: `Valid email confirmed - Intelligence score: ${Math.round(score)} (informational)`,
      confidence: 0.95,
      messageType: "INSIGHT_BASED",
      delayMs: 0,
    };
  }

  // Only skip if truly invalid (no email or website)
  if (!lead.email || !lead.website) {
    return {
      action: "SKIP",
      reason: "Missing email or website",
      confidence: 1,
      messageType: "GENERIC",
      delayMs: 0,
    };
  }

  // Default fallback (should never reach here due to logic above)
  return {
    action: "SKIP",
    reason: "Unknown error in decision logic",
    confidence: 0.5,
    messageType: "GENERIC",
    delayMs: 0,
  };
}
