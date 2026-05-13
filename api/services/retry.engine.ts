export const retryEngine = {
  shouldRetry(retries: number) {
    return retries < 3;
  },

  getDelay(retries: number) {
    if (retries === 0) return 1000 * 60 * 5;

    if (retries === 1) return 1000 * 60 * 30;

    return 1000 * 60 * 60;
  },
};