export type LeadScoreTier = "low" | "medium" | "high";

export interface LeadScore {
  url: string;
  score: number;
  tier: LeadScoreTier;
  shouldContact: boolean;
  reasoning: string[];
}

export interface LeadScoringInput {
  analysis: {
    url: string;
    performanceScore: number;
    seoScore: number;
    uxScore: number;
    issues: string[];
  };
  contact: {
    hasEmail: boolean;
    email: string | null;
  };
}
