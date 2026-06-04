import { EngineConfig } from "./config";

const queryFormats = [
  (industry: string, city: string, country: string) =>
    `"${industry} in ${city} ${country}"`,
  (industry: string, city: string, country: string) =>
    `"${industry} near ${city} ${country}"`,
  (industry: string, city: string, country: string) =>
    `"best ${industry} in ${city} ${country}"`,
  (industry: string, city: string, country: string) =>
    `"local ${industry} ${city} ${country}"`,
  (industry: string, city: string, country: string) =>
    `"${industry} company ${city} ${country}"`,
  (industry: string, city: string, country: string) =>
    `"${industry} services ${city} ${country}"`,
  (industry: string, city: string, country: string) =>
    `"${industry} contractor ${city} ${country}"`,
  (industry: string, city: string, country: string) =>
    `"affordable ${industry} ${city} ${country}"`,
];

export function generateQueries(config: EngineConfig, usedQueries: Set<string>): string[] {
  const queries: string[] = [];
  const city = config.city || "";
  const country = config.country;

  for (const industry of config.industries) {
    for (const format of queryFormats) {
      const query = format(industry, city, country);
      if (!usedQueries.has(query)) {
        queries.push(query);
      }
    }
  }

  return queries;
}
