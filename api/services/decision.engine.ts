import {
  validateBusinessEmailForWebsite,
  validateBusinessWebsiteForLead,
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
  const websiteValidation = validateBusinessWebsiteForLead(lead.website);
  if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
    return {
      action: "SKIP",
      reason: websiteValidation.reason,
      confidence: 1,
      messageType: "GENERIC",
      delayMs: 0,
    };
  }

  const emailValidation = validateBusinessEmailForWebsite(
    lead.email,
    websiteValidation.normalizedUrl,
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
  
  // A verified website plus a domain-matched business email can proceed.
  // Intelligence score is informational only after validation succeeds.
  if (emailValidation.normalizedEmail && websiteValidation.normalizedUrl) {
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
