export type EngineConfig = {
  country: string;
  industries: string[];
  keywords: string[];
  websiteTypes: string[];
  maxLeads: number;
  testMode: boolean;
};

export const config: EngineConfig = {
  country: "South Africa",
  industries: ["plumbing", "dentist", "restaurant"],
  keywords: ["near me", "services", "company"],
  websiteTypes: ["business", "local"],
  maxLeads: 20,
  testMode: false,
};