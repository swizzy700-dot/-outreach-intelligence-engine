import { EngineConfig } from "./config";

export function validateConfig(config: EngineConfig): void {
  if (!config) {
    throw new Error("❌ Config is missing");
  }

  if (!config.country) {
    throw new Error("❌ country is required");
  }

  if (!config.industries?.length) {
    throw new Error("❌ industries must not be empty");
  }

  if (!config.keywords?.length) {
    throw new Error("❌ keywords must not be empty");
  }

  if (!config.websiteTypes?.length) {
    throw new Error("❌ websiteTypes must not be empty");
  }

  if (typeof config.maxLeads !== "number" || config.maxLeads <= 0) {
    throw new Error("❌ maxLeads must be a positive number");
  }

  if (typeof config.testMode !== "boolean") {
    throw new Error("❌ testMode must be boolean");
  }
}