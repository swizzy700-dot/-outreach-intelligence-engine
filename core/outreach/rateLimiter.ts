interface RateLimitOptions {
  maxPerMinute?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
}

const DEFAULT_MAX_PER_MINUTE = 10;
const DEFAULT_MIN_DELAY_MS = 3_000;
const DEFAULT_MAX_DELAY_MS = 12_000;
const ONE_MINUTE_MS = 60_000;

class OutreachRateLimiter {
  private sentAt: number[] = [];

  constructor(private readonly options: RateLimitOptions = {}) {}

  async waitForTurn(): Promise<void> {
    const now = Date.now();
    const maxPerMinute = getSafeMaxPerMinute(this.options.maxPerMinute);
    this.sentAt = this.sentAt.filter(
      (timestamp) => now - timestamp < ONE_MINUTE_MS,
    );

    if (this.sentAt.length >= maxPerMinute) {
      const oldestTimestamp = this.sentAt[0];
      const waitMs =
        oldestTimestamp === undefined
          ? 0
          : Math.max(0, ONE_MINUTE_MS - (now - oldestTimestamp));

      await sleep(waitMs);
    }

    await sleep(this.getRandomDelayMs());
    this.sentAt.push(Date.now());
  }

  private getRandomDelayMs(): number {
    const minDelayMs = this.options.minDelayMs ?? DEFAULT_MIN_DELAY_MS;
    const maxDelayMs = this.options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
    const safeMinDelayMs = Math.max(
      DEFAULT_MIN_DELAY_MS,
      Math.min(minDelayMs, DEFAULT_MAX_DELAY_MS),
    );
    const safeMaxDelayMs = Math.max(
      safeMinDelayMs,
      Math.min(maxDelayMs, DEFAULT_MAX_DELAY_MS),
    );

    return Math.floor(
      safeMinDelayMs + Math.random() * (safeMaxDelayMs - safeMinDelayMs + 1),
    );
  }
}

function createOutreachRateLimiter(
  options: RateLimitOptions = {},
): OutreachRateLimiter {
  return new OutreachRateLimiter(options);
}

function getSafeMaxPerMinute(maxPerMinute: number | undefined): number {
  return Math.max(
    1,
    Math.min(maxPerMinute ?? DEFAULT_MAX_PER_MINUTE, DEFAULT_MAX_PER_MINUTE),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { OutreachRateLimiter, createOutreachRateLimiter };
