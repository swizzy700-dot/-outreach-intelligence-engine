import { EngineConfig } from "./config";

export function logStartup(config: EngineConfig) {
  console.log("🚀 Outreach Intelligence Engine Starting...\n");

  console.log("📍 Country:", config.country);
  console.log("🏭 Industries:", config.industries.join(", "));
  console.log("🔑 Keywords:", config.keywords.join(", "));
  console.log("🌐 Website Types:", config.websiteTypes.join(", "));
  console.log("🎯 Max Leads:", config.maxLeads);
  console.log("🧪 Test Mode:", config.testMode ? "ON" : "OFF");

  console.log("\n--------------------------------------\n");
}