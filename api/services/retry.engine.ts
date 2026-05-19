export const retryEngine = {
  shouldRetry(retries: number) {
    return retries <= 1;
  },

  getDelay(retries: number) {
    return retries <= 1 ? 1000 * 60 * 5 : 0;
  },
};
