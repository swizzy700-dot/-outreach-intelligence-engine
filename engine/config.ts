export type EngineConfig = {
  country: string;
  city: string;
  industries: string[];
  keywords: string[];
  websiteTypes: string[];
  maxLeads: number;
  testMode: boolean;
};

export const config: EngineConfig = {
  country: "United States",
  city: "New York",
  industries: ["plumbing"],
  keywords: ["services", "company"],
  websiteTypes: ["business", "local"],
  maxLeads: 500,
  testMode: false,
};
