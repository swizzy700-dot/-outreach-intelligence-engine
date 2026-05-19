export type EngineConfig = {
  country: string;
  industries: string[];
  keywords: string[];
  websiteTypes: string[];
  maxLeads: number;
  testMode: boolean;
};

export const config: EngineConfig = {
  country: "United States",
  industries: ["plumbing", "dentist", "restaurant"],
  keywords: ["services", "company"],
  websiteTypes: ["business", "local"],
  maxLeads: 200,
  testMode: false,
};