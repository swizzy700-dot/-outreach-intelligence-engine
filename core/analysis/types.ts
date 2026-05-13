export interface WebsiteAnalysis {
  url: string;
  performanceScore: number;
  seoScore: number;
  uxScore: number;
  issues: string[];
  opportunities: string[];
  businessImpactSummary: string;
}

export interface WebsiteAnalysisOptions {
  fetcher?: AnalysisFetch;
  timeoutMs?: number;
  pageSpeedApiKey?: string;
  usePageSpeedInsights?: boolean;
}

export interface AnalysisFetchResponse {
  ok: boolean;
  status: number;
  headers?: {
    get(name: string): string | null;
  };
  text(): Promise<string>;
}

export type AnalysisFetch = (
  url: string,
  init?: {
    headers?: Record<string, string>;
    redirect?: "follow";
    signal?: AbortSignal;
  },
) => Promise<AnalysisFetchResponse>;

export interface PageSpeedInsightsResult {
  performanceScore?: number;
  seoScore?: number;
}
