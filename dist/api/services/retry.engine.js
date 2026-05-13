export const retryEngine = {
    shouldRetry(retries) {
        return retries < 3;
    },
    getDelay(retries) {
        if (retries === 0)
            return 1000 * 60 * 5;
        if (retries === 1)
            return 1000 * 60 * 30;
        return 1000 * 60 * 60;
    },
};
