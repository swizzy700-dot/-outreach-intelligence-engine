type CampaignConfig = {
  maxLeads?: number;
  dailyLimit?: number;
};

type RuleResult = {
  allowed: boolean;
  reason: string;
  rule: string;
};

let dailyCount = 0;
let lastReset = Date.now();

/**
 * Reset daily counter every 24 hours
 */
function resetIfNewDay() {
  const now = Date.now();
  const oneDay = 24 * 60 * 60 * 1000;

  if (now - lastReset > oneDay) {
    dailyCount = 0;
    lastReset = now;
  }
}

/**
 * Campaign safety rule evaluation
 */
export function evaluateRules(config: CampaignConfig): RuleResult {
  resetIfNewDay();

  /**
   * RULE 1: Daily send limit
   */
  if (
    typeof config.dailyLimit === "number" &&
    config.dailyLimit > 0 &&
    dailyCount >= config.dailyLimit
  ) {
    return {
      allowed: false,
      reason: "Daily sending limit reached",
      rule: "DAILY_LIMIT",
    };
  }

  /**
   * RULE 2: Validate maxLeads only if explicitly invalid
   *
   * Important:
   * Do NOT block when maxLeads is undefined.
   * Default to allowing campaign.
   */
  if (
    typeof config.maxLeads === "number" &&
    config.maxLeads <= 0
  ) {
    return {
      allowed: false,
      reason: "Invalid maxLeads value",
      rule: "LEAD_LIMIT",
    };
  }

  /**
   * RULE PASSED
   */
  dailyCount++;

  return {
    allowed: true,
    reason: "All rules passed",
    rule: "OK",
  };
}