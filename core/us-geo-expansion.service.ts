/**
 * US Geo Expansion Service - Commercial Quality-Aware Version
 * Provides functions to expand cities/locations into nearby hubs prioritizing commercial density
 * 
 * CRITICAL: Used ONLY for Stage A query generation
 * DO NOT USE FOR: validation, filtering, scoring, or lead qualification
 */

import { US_GEO_EXPANSION_DATASET, CityEntry, StateEntry, NearbyHub } from "./us-geo-expansion.dataset";

export interface GeoExpansionResult {
  primaryCity: string;
  nearbyHubs: string[];
  metroName: string | null;
  stateCode: string | null;
  expansionLevel: number;
  hubsAdded: number;
  tierBreakdown?: {
    tierA: string[];
    tierB: string[];
    tierC: string[];
  };
}

export interface HubsByTier {
  tierA: NearbyHub[];
  tierB: NearbyHub[];
  tierC: NearbyHub[];
}

/**
 * Categorize hubs by commercial tier
 * Returns hubs grouped and sorted by tier and commercial weight
 */
function categorizeHubsByTier(hubs: NearbyHub[]): HubsByTier {
  const tierA = hubs.filter(h => h.commercialTier === "tierA").sort((a, b) => b.commercialWeight - a.commercialWeight);
  const tierB = hubs.filter(h => h.commercialTier === "tierB").sort((a, b) => b.commercialWeight - a.commercialWeight);
  const tierC = hubs.filter(h => h.commercialTier === "tierC").sort((a, b) => b.commercialWeight - a.commercialWeight);
  
  return { tierA, tierB, tierC };
}

/**
 * Extract state code from location string (e.g., "New York" -> "NY")
 * Used to normalize location inputs
 */
function getStateCodeFromLocation(location: string): string | null {
  if (!location) return null;
  
  const normalized = location.toLowerCase().trim();
  
  // Try to find matching state by name or code
  for (const [code, state] of Object.entries(US_GEO_EXPANSION_DATASET)) {
    if (normalized === code.toLowerCase() || 
        normalized === state.stateName.toLowerCase() ||
        normalized.includes(state.stateName.toLowerCase())) {
      return code;
    }
  }
  
  return null;
}

/**
 * Extract city name from location string
 * Examples: "New York City" -> "New York City", "San Francisco, CA" -> "San Francisco"
 */
function extractCityName(location: string): string | null {
  if (!location) return null;
  
  const normalized = location.trim();
  // Split by comma and take first part
  const cityPart = normalized.split(",")[0].trim();
  
  if (cityPart.length < 2) return null;
  return cityPart;
}

/**
 * Find city entry in geo dataset by name (case-insensitive)
 */
function findCityInDataset(cityName: string, stateCode?: string): { city: CityEntry; state: StateEntry; stateCode: string } | null {
  if (!cityName) return null;
  
  const normalizedCity = cityName.toLowerCase().trim();
  
  // If state code provided, search only in that state
  if (stateCode) {
    const state = US_GEO_EXPANSION_DATASET[stateCode.toUpperCase()];
    if (state) {
      const city = state.majorCities.find(c => c.name.toLowerCase() === normalizedCity);
      if (city) {
        return { city, state, stateCode: stateCode.toUpperCase() };
      }
    }
  }
  
  // Search across all states
  for (const [code, state] of Object.entries(US_GEO_EXPANSION_DATASET)) {
    const city = state.majorCities.find(c => c.name.toLowerCase() === normalizedCity);
    if (city) {
      return { city, state, stateCode: code };
    }
  }
  
  return null;
}

/**
 * Expand a city into nearby hubs with commercial quality prioritization (Level 2 expansion - PRIMARY)
 * 
 * TIERING RULES:
 * - Tier A (90-100): Always included - highest commercial density
 * - Tier B (70-89): Limited to top 2 hubs by commercial weight - secondary expansion
 * - Tier C (40-69): Fallback only if Tier A + B result < 2 hubs
 * 
 * Returns primary city + selected hubs, prioritizing commercial value
 */
export function expandCityToNearbyHubs(
  location: string,
  maxHubsToReturn: number = 4
): GeoExpansionResult | null {
  const cityName = extractCityName(location);
  const stateCode = getStateCodeFromLocation(location);
  
  if (!cityName) {
    return null;
  }
  
  const result = findCityInDataset(cityName, stateCode);
  if (!result) {
    return null;
  }
  
  const { city, state } = result;
  
  // Categorize hubs by tier
  const hubsByTier = categorizeHubsByTier(city.nearbyHubs);
  
  const selectedHubs: string[] = [];
  const tierBreakdown = {
    tierA: [] as string[],
    tierB: [] as string[],
    tierC: [] as string[]
  };
  
  // Step 1: Always include all Tier A hubs (primary expansion)
  for (const hub of hubsByTier.tierA) {
    if (selectedHubs.length < maxHubsToReturn) {
      selectedHubs.push(hub.name);
      tierBreakdown.tierA.push(hub.name);
    }
  }
  
  // Step 2: Add limited Tier B hubs (secondary expansion - top 2 by weight)
  const maxTierB = 2;
  for (let i = 0; i < Math.min(hubsByTier.tierB.length, maxTierB); i++) {
    if (selectedHubs.length < maxHubsToReturn) {
      selectedHubs.push(hubsByTier.tierB[i].name);
      tierBreakdown.tierB.push(hubsByTier.tierB[i].name);
    }
  }
  
  // Step 3: Add Tier C only if result count is low (fallback for sparse markets)
  if (selectedHubs.length < 2 && hubsByTier.tierC.length > 0) {
    for (const hub of hubsByTier.tierC) {
      if (selectedHubs.length < maxHubsToReturn) {
        selectedHubs.push(hub.name);
        tierBreakdown.tierC.push(hub.name);
      }
    }
  }
  
  return {
    primaryCity: city.name,
    nearbyHubs: selectedHubs,
    metroName: city.metros?.[0] || null,
    stateCode: result.stateCode,
    expansionLevel: 2,
    hubsAdded: selectedHubs.length,
    tierBreakdown
  };
}

/**
 * Expand a city to its full metro area (Level 3 expansion)
 */
export function expandCityToMetro(location: string): string | null {
  const cityName = extractCityName(location);
  const stateCode = getStateCodeFromLocation(location);
  
  if (!cityName) {
    return null;
  }
  
  const result = findCityInDataset(cityName, stateCode);
  if (!result) {
    return null;
  }
  
  return result.city.metros?.[0] || null;
}

/**
 * Expand a city to state-wide search (Level 4 expansion - FALLBACK ONLY)
 */
export function expandCityToState(location: string): string | null {
  const stateCode = getStateCodeFromLocation(location);
  if (!stateCode) {
    return null;
  }
  
  const state = US_GEO_EXPANSION_DATASET[stateCode];
  return state ? state.stateName : null;
}

/**
 * Determine if a location is in the US geo expansion dataset
 * Used to gate expansion behavior to known US locations only
 */
export function isLocationInUSDataset(location: string): boolean {
  if (!location) return false;
  
  const cityName = extractCityName(location);
  const stateCode = getStateCodeFromLocation(location);
  
  if (!cityName) return false;
  
  return findCityInDataset(cityName, stateCode) !== null;
}

/**
 * Get all expansion options for a location
 * Returns all levels of expansion available
 */
export function getAvailableExpansions(location: string): {
  level1_city: string;
  level2_nearbyHubs: string[] | null;
  level3_metro: string | null;
  level4_state: string | null;
} {
  const cityName = extractCityName(location);
  const stateCode = getStateCodeFromLocation(location);
  
  const result = findCityInDataset(cityName || "", stateCode);
  
  if (!result) {
    return {
      level1_city: cityName || "",
      level2_nearbyHubs: null,
      level3_metro: null,
      level4_state: null
    };
  }
  
  const { city, state } = result;
  
  return {
    level1_city: city.name,
    level2_nearbyHubs: city.nearbyHubs.slice(0, 4).map(h => h.name),
    level3_metro: city.metros?.[0] || null,
    level4_state: state.stateName
  };
}
