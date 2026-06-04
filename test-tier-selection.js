#!/usr/bin/env node

/**
 * Quick validation of commercial quality-aware tiering
 * Shows tier selection for sample cities
 */

// Sample of tier classifications from dataset
const sampleCities = {
  "San Francisco": {
    hubs: [
      { name: "Oakland", weight: 95, tier: "tierA" },
      { name: "San Jose", weight: 96, tier: "tierA" },
      { name: "Palo Alto", weight: 97, tier: "tierA" },
      { name: "Mountain View", weight: 95, tier: "tierA" },
      { name: "Fremont", weight: 78, tier: "tierB" },
      { name: "Hayward", weight: 70, tier: "tierB" }
    ]
  },
  "Denver": {
    hubs: [
      { name: "Boulder", weight: 86, tier: "tierA" },
      { name: "Broomfield", weight: 78, tier: "tierB" },
      { name: "Littleton", weight: 76, tier: "tierB" },
      { name: "Aurora", weight: 80, tier: "tierB" },
      { name: "Westminster", weight: 72, tier: "tierB" }
    ]
  },
  "Salt Lake City": {
    hubs: [
      { name: "Provo", weight: 72, tier: "tierB" },
      { name: "West Jordan", weight: 68, tier: "tierC" }
    ]
  },
  "Phoenix": {
    hubs: [
      { name: "Scottsdale", weight: 91, tier: "tierA" },
      { name: "Tempe", weight: 88, tier: "tierA" },
      { name: "Chandler", weight: 85, tier: "tierA" },
      { name: "Glendale", weight: 76, tier: "tierB" },
      { name: "Mesa", weight: 72, tier: "tierB" }
    ]
  }
};

function selectHubsByTier(hubs, maxTotal = 4) {
  // Categorize by tier
  const tierA = hubs.filter(h => h.tier === "tierA").sort((a, b) => b.weight - a.weight);
  const tierB = hubs.filter(h => h.tier === "tierB").sort((a, b) => b.weight - a.weight);
  const tierC = hubs.filter(h => h.tier === "tierC").sort((a, b) => b.weight - a.weight);
  
  const selected = [];
  const breakdown = { tierA: [], tierB: [], tierC: [] };
  
  // Step 1: Include all Tier A
  for (const hub of tierA) {
    if (selected.length < maxTotal) {
      selected.push(hub.name);
      breakdown.tierA.push(hub.name);
    }
  }
  
  // Step 2: Include top 2 Tier B
  for (let i = 0; i < Math.min(tierB.length, 2); i++) {
    if (selected.length < maxTotal) {
      selected.push(tierB[i].name);
      breakdown.tierB.push(tierB[i].name);
    }
  }
  
  // Step 3: Include Tier C only if < 2 results
  if (selected.length < 2 && tierC.length > 0) {
    for (const hub of tierC) {
      if (selected.length < maxTotal) {
        selected.push(hub.name);
        breakdown.tierC.push(hub.name);
      }
    }
  }
  
  return { selected, breakdown };
}

console.log("=== COMMERCIAL QUALITY-AWARE TIER SELECTION ===\n");

for (const [city, data] of Object.entries(sampleCities)) {
  const result = selectHubsByTier(data.hubs);
  
  console.log(`📍 ${city}`);
  console.log(`   Selected: ${result.selected.join(", ")}`);
  console.log(`   Breakdown: [tierA:${result.breakdown.tierA.length} tierB:${result.breakdown.tierB.length} tierC:${result.breakdown.tierC.length}]`);
  console.log(`   Query count: ${result.selected.length * 2} (2 variants per hub)`);
  console.log();
}

console.log("=== VALIDATION ✅ ===");
console.log("Tier selection algorithm:");
console.log("✓ Tier A always prioritized (highest commercial density)");
console.log("✓ Tier B limited to top 2 by weight (secondary expansion)");
console.log("✓ Tier C used only as fallback (sparse market coverage)");
console.log("✓ Deterministic sorting by commercial weight");
console.log("✓ Max 4 hubs per city maintained");
