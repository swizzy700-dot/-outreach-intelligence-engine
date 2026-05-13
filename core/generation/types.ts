import type { MessageTone } from "./prompt.templates";
export type { MessageTone };

export interface GeneratedMessage {
  subject: string;
  body: string;
  tone: MessageTone;
  personalizationPoints: string[];
}

export interface MessageGenerationInput {
  analysis: {
    url: string;
    performanceScore: number;
    issues: string[];
    businessImpactSummary: string;
  };
  leadScore: {
    score: number;
    tier: "low" | "medium" | "high";
    shouldContact: boolean;
    reasoning: string[];
  };
  contact: {
    email: string | null;
    url: string;
  };
}

export interface MessageInsight {
  category: "performance" | "seo" | "ux" | "contact" | "general";
  issue: string;
  observation: string;
  businessMeaning: string;
}
