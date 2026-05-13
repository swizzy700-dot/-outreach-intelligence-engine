const domainTracker: Record<string, number> = {};

export const complianceGuard = {
  canSend(domain: string) {
    const count = domainTracker[domain] || 0;

    if (count >= 2) {
      return {
        allowed: false,
        reason: "Daily domain limit reached",
      };
    }

    return {
      allowed: true,
      reason: "Allowed",
    };
  },

  recordSend(domain: string) {
    domainTracker[domain] =
      (domainTracker[domain] || 0) + 1;
  },
};