const metrics = {
    emailsSent: 0,
    failedEmails: 0,
    decisionsMade: 0,
};
export const metricsEngine = {
    incrementSent() {
        metrics.emailsSent++;
    },
    incrementFailed() {
        metrics.failedEmails++;
    },
    incrementDecision() {
        metrics.decisionsMade++;
    },
    getMetrics() {
        return metrics;
    },
};
