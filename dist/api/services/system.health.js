export const systemHealth = {
    check() {
        return {
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            timestamp: Date.now(),
            status: "healthy",
        };
    },
};
