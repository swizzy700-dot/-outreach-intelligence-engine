import { logger } from "./logger.service";

// ============================================
// GOOGLE PAGESPEED AUDIT SERVICE
// ============================================
// Falls back to mock mode if GOOGLE_PAGESPEED_API_KEY is not set

export interface PageSpeedResult {
  performance: number;
  seo: number;
  accessibility: number;
  bestPractices: number;
  issues: (string | undefined)[];
  raw?: any;
  error?: string;
  mode?: "real" | "mock";
}

export async function runGooglePageSpeedAudit(websiteUrl: string): Promise<PageSpeedResult> {
  const apiKey = process.env.GOOGLE_PAGESPEED_API_KEY;

  // If no API key, use mock mode
  if (!apiKey) {
    logger.warn(`[PAGESPEED] No GOOGLE_PAGESPEED_API_KEY found, using MOCK mode for ${websiteUrl}`);
    logger.info(`[PAGESPEED] To enable real analysis, add GOOGLE_PAGESPEED_API_KEY to .env`);
    return generateMockResult(websiteUrl);
  }

  try {
    const normalizedUrl = websiteUrl.startsWith("http") ? websiteUrl : `https://${websiteUrl}`;

    const endpoint = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(
      normalizedUrl
    )}&key=${apiKey}&strategy=mobile`;

    logger.info(`[PAGESPEED] Running audit for: ${websiteUrl}`);

    const response = await fetch(endpoint);

    if (!response.ok) {
      throw new Error(`Google API failed with status ${response.status}`);
    }

    const data: any = await response.json();

    const lighthouse = data.lighthouseResult;
    const categories = lighthouse.categories;
    const audits = lighthouse.audits;

    logger.info(`[PAGESPEED] Audit completed successfully for: ${websiteUrl}`);

    return {
      performance: Math.round(categories.performance.score * 100) || 0,
      seo: Math.round(categories.seo.score * 100) || 0,
      accessibility: Math.round(categories.accessibility.score * 100) || 0,
      bestPractices: Math.round(categories["best-practices"].score * 100) || 0,
      issues: [
        audits["render-blocking-resources"]?.title,
        audits["unused-css-rules"]?.title,
        audits["largest-contentful-paint"]?.title,
        audits["uses-responsive-images"]?.title,
      ].filter(Boolean),
      raw: data,
      mode: "real",
    };
  } catch (err: any) {
    logger.error(`[PAGESPEED] Audit failed for ${websiteUrl}: ${err.message}`);
    logger.warn(`[PAGESPEED] Falling back to MOCK mode`);

    // Return mock data on error so system continues working
    return {
      ...generateMockResult(websiteUrl),
      error: err.message,
    };
  }
}

function generateMockResult(websiteUrl: string): PageSpeedResult {
  // Generate consistent mock scores based on URL hash
  const urlHash = hashString(websiteUrl);
  const baseScore = 50 + (urlHash % 40); // 50-90 range

  return {
    performance: baseScore,
    seo: baseScore + 5,
    accessibility: baseScore - 5,
    bestPractices: baseScore + 3,
    issues: [
      "Large network payloads detected",
      "Reduce unused JavaScript",
      "Image elements do not have explicit width and height",
    ],
    mode: "mock",
  };
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash);
}