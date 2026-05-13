const limits = {};
export const domainRateLimiter = {
    canSend(domain) {
        const sent = limits[domain] || 0;
        return sent < 5;
    },
    track(domain) {
        limits[domain] =
            (limits[domain] || 0) + 1;
    },
};
