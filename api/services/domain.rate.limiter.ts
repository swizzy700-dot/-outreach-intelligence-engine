const limits: Record<string, number> = {};

export const domainRateLimiter = {
  canSend(domain: string) {
    const sent = limits[domain] || 0;

    return sent < 5;
  },

  track(domain: string) {
    limits[domain] =
      (limits[domain] || 0) + 1;
  },
};