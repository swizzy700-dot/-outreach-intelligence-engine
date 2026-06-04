/**
 * US Geo Expansion Dataset - Commercial Quality-Aware Version
 * Hierarchical mapping of US states/cities to nearby business hubs with commercial weights
 * Used ONLY for Stage A query generation expansion
 * 
 * Commercial Tiers:
 * - tierA (90-100): Financial districts, major tech hubs, downtown cores
 * - tierB (70-89): Business suburbs, secondary hubs, strong SMB presence
 * - tierC (40-69): Residential-heavy, low business activity
 * 
 * DO NOT USE FOR: validation, filtering, scoring, or lead qualification
 */

export interface NearbyHub {
  name: string;
  distance_miles: number;
  commercialWeight: number; // 40-100, higher = more commercial activity
  commercialTier: "tierA" | "tierB" | "tierC";
}

export interface CityEntry {
  name: string;
  type: "major_metro" | "secondary_hub" | "business_center";
  metros: string[];
  nearbyHubs: NearbyHub[];
}

export interface StateEntry {
  stateName: string;
  commercialTier: "tier1" | "tier2" | "tier3";
  majorCities: CityEntry[];
}

export const US_GEO_EXPANSION_DATASET: Record<string, StateEntry> = {
  CA: {
    stateName: "California",
    commercialTier: "tier1",
    majorCities: [
      {
        name: "San Francisco",
        type: "major_metro",
        metros: ["San Francisco Bay Area"],
        nearbyHubs: [
          { name: "Oakland", distance_miles: 12, commercialWeight: 95, commercialTier: "tierA" },
          { name: "San Jose", distance_miles: 50, commercialWeight: 96, commercialTier: "tierA" },
          { name: "Palo Alto", distance_miles: 35, commercialWeight: 97, commercialTier: "tierA" },
          { name: "Mountain View", distance_miles: 40, commercialWeight: 95, commercialTier: "tierA" },
          { name: "Fremont", distance_miles: 45, commercialWeight: 78, commercialTier: "tierB" },
          { name: "Hayward", distance_miles: 30, commercialWeight: 70, commercialTier: "tierB" }
        ]
      },
      {
        name: "Los Angeles",
        type: "major_metro",
        metros: ["Los Angeles Metropolitan Area"],
        nearbyHubs: [
          { name: "Long Beach", distance_miles: 25, commercialWeight: 92, commercialTier: "tierA" },
          { name: "Pasadena", distance_miles: 15, commercialWeight: 91, commercialTier: "tierA" },
          { name: "Santa Monica", distance_miles: 20, commercialWeight: 88, commercialTier: "tierA" },
          { name: "Irvine", distance_miles: 50, commercialWeight: 90, commercialTier: "tierA" },
          { name: "Torrance", distance_miles: 25, commercialWeight: 82, commercialTier: "tierB" },
          { name: "Anaheim", distance_miles: 30, commercialWeight: 76, commercialTier: "tierB" },
          { name: "Culver City", distance_miles: 18, commercialWeight: 80, commercialTier: "tierB" }
        ]
      },
      {
        name: "San Diego",
        type: "major_metro",
        metros: ["San Diego Metropolitan Area"],
        nearbyHubs: [
          { name: "Carlsbad", distance_miles: 25, commercialWeight: 82, commercialTier: "tierB" },
          { name: "La Jolla", distance_miles: 20, commercialWeight: 81, commercialTier: "tierB" },
          { name: "Escondido", distance_miles: 30, commercialWeight: 68, commercialTier: "tierC" },
          { name: "Oceanside", distance_miles: 35, commercialWeight: 62, commercialTier: "tierC" },
          { name: "Del Mar", distance_miles: 25, commercialWeight: 65, commercialTier: "tierC" }
        ]
      },
      {
        name: "Sacramento",
        type: "secondary_hub",
        metros: ["Sacramento Metropolitan Area"],
        nearbyHubs: [
          { name: "Folsom", distance_miles: 25, commercialWeight: 72, commercialTier: "tierB" },
          { name: "Elk Grove", distance_miles: 15, commercialWeight: 68, commercialTier: "tierC" }
        ]
      }
    ]
  },
  TX: {
    stateName: "Texas",
    commercialTier: "tier1",
    majorCities: [
      {
        name: "Houston",
        type: "major_metro",
        metros: ["Greater Houston Area"],
        nearbyHubs: [
          { name: "The Woodlands", distance_miles: 30, commercialWeight: 85, commercialTier: "tierA" },
          { name: "Sugar Land", distance_miles: 25, commercialWeight: 86, commercialTier: "tierA" },
          { name: "Pasadena", distance_miles: 20, commercialWeight: 80, commercialTier: "tierB" },
          { name: "Pearland", distance_miles: 25, commercialWeight: 80, commercialTier: "tierB" },
          { name: "Katy", distance_miles: 25, commercialWeight: 78, commercialTier: "tierB" }
        ]
      },
      {
        name: "Dallas",
        type: "major_metro",
        metros: ["Dallas-Fort Worth Metropolitan Area"],
        nearbyHubs: [
          { name: "Plano", distance_miles: 20, commercialWeight: 91, commercialTier: "tierA" },
          { name: "Irving", distance_miles: 15, commercialWeight: 89, commercialTier: "tierA" },
          { name: "Frisco", distance_miles: 25, commercialWeight: 87, commercialTier: "tierA" },
          { name: "Arlington", distance_miles: 20, commercialWeight: 84, commercialTier: "tierB" },
          { name: "Carrollton", distance_miles: 15, commercialWeight: 75, commercialTier: "tierB" },
          { name: "Lewisville", distance_miles: 30, commercialWeight: 68, commercialTier: "tierC" }
        ]
      },
      {
        name: "Austin",
        type: "major_metro",
        metros: ["Austin Metropolitan Area"],
        nearbyHubs: [
          { name: "Round Rock", distance_miles: 20, commercialWeight: 88, commercialTier: "tierA" },
          { name: "Cedar Park", distance_miles: 15, commercialWeight: 82, commercialTier: "tierB" },
          { name: "Pflugerville", distance_miles: 20, commercialWeight: 75, commercialTier: "tierB" },
          { name: "Lakeway", distance_miles: 15, commercialWeight: 70, commercialTier: "tierB" }
        ]
      },
      {
        name: "Fort Worth",
        type: "secondary_hub",
        metros: ["Dallas-Fort Worth Metropolitan Area"],
        nearbyHubs: [
          { name: "Arlington", distance_miles: 25, commercialWeight: 84, commercialTier: "tierB" }
        ]
      },
      {
        name: "San Antonio",
        type: "secondary_hub",
        metros: ["San Antonio Metropolitan Area"],
        nearbyHubs: [
          { name: "Alamo Heights", distance_miles: 10, commercialWeight: 76, commercialTier: "tierB" }
        ]
      }
    ]
  },
  NY: {
    stateName: "New York",
    commercialTier: "tier1",
    majorCities: [
      {
        name: "New York City",
        type: "major_metro",
        metros: ["New York Metropolitan Area"],
        nearbyHubs: [
          { name: "Jersey City", distance_miles: 8, commercialWeight: 93, commercialTier: "tierA" },
          { name: "Stamford", distance_miles: 30, commercialWeight: 91, commercialTier: "tierA" },
          { name: "Long Island City", distance_miles: 8, commercialWeight: 90, commercialTier: "tierA" },
          { name: "Newark", distance_miles: 10, commercialWeight: 87, commercialTier: "tierA" },
          { name: "Brooklyn", distance_miles: 5, commercialWeight: 88, commercialTier: "tierA" },
          { name: "White Plains", distance_miles: 25, commercialWeight: 84, commercialTier: "tierB" },
          { name: "Queens", distance_miles: 10, commercialWeight: 82, commercialTier: "tierB" },
          { name: "Yonkers", distance_miles: 20, commercialWeight: 76, commercialTier: "tierB" }
        ]
      }
    ]
  },
  IL: {
    stateName: "Illinois",
    commercialTier: "tier1",
    majorCities: [
      {
        name: "Chicago",
        type: "major_metro",
        metros: ["Chicago Metropolitan Area"],
        nearbyHubs: [
          { name: "Schaumburg", distance_miles: 25, commercialWeight: 92, commercialTier: "tierA" },
          { name: "Oak Brook", distance_miles: 20, commercialWeight: 89, commercialTier: "tierA" },
          { name: "Evanston", distance_miles: 15, commercialWeight: 86, commercialTier: "tierA" },
          { name: "Naperville", distance_miles: 30, commercialWeight: 82, commercialTier: "tierB" },
          { name: "Downers Grove", distance_miles: 25, commercialWeight: 78, commercialTier: "tierB" },
          { name: "Aurora", distance_miles: 40, commercialWeight: 72, commercialTier: "tierB" }
        ]
      }
    ]
  },
  FL: {
    stateName: "Florida",
    commercialTier: "tier1",
    majorCities: [
      {
        name: "Miami",
        type: "major_metro",
        metros: ["Miami Metropolitan Area"],
        nearbyHubs: [
          { name: "Brickell", distance_miles: 5, commercialWeight: 96, commercialTier: "tierA" },
          { name: "Coral Gables", distance_miles: 10, commercialWeight: 94, commercialTier: "tierA" },
          { name: "Doral", distance_miles: 15, commercialWeight: 89, commercialTier: "tierA" },
          { name: "Aventura", distance_miles: 20, commercialWeight: 81, commercialTier: "tierB" },
          { name: "Fort Lauderdale", distance_miles: 25, commercialWeight: 87, commercialTier: "tierA" }
        ]
      },
      {
        name: "Fort Lauderdale",
        type: "major_metro",
        metros: ["Miami-Fort Lauderdale Area"],
        nearbyHubs: [
          { name: "Boca Raton", distance_miles: 30, commercialWeight: 84, commercialTier: "tierB" },
          { name: "Plantation", distance_miles: 15, commercialWeight: 75, commercialTier: "tierB" },
          { name: "Sunrise", distance_miles: 20, commercialWeight: 72, commercialTier: "tierB" }
        ]
      },
      {
        name: "Orlando",
        type: "secondary_hub",
        metros: ["Orlando Metropolitan Area"],
        nearbyHubs: [
          { name: "Winter Park", distance_miles: 10, commercialWeight: 72, commercialTier: "tierB" },
          { name: "Maitland", distance_miles: 12, commercialWeight: 68, commercialTier: "tierC" }
        ]
      },
      {
        name: "Tampa",
        type: "secondary_hub",
        metros: ["Tampa Bay Area"],
        nearbyHubs: [
          { name: "St. Petersburg", distance_miles: 20, commercialWeight: 75, commercialTier: "tierB" },
          { name: "Clearwater", distance_miles: 25, commercialWeight: 68, commercialTier: "tierC" }
        ]
      }
    ]
  },
  PA: {
    stateName: "Pennsylvania",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Philadelphia",
        type: "major_metro",
        metros: ["Philadelphia Metropolitan Area"],
        nearbyHubs: [
          { name: "Bala Cynwyd", distance_miles: 15, commercialWeight: 80, commercialTier: "tierB" },
          { name: "Cherry Hill", distance_miles: 12, commercialWeight: 81, commercialTier: "tierB" },
          { name: "Radnor", distance_miles: 18, commercialWeight: 78, commercialTier: "tierB" },
          { name: "Camden", distance_miles: 10, commercialWeight: 65, commercialTier: "tierC" }
        ]
      },
      {
        name: "Pittsburgh",
        type: "secondary_hub",
        metros: ["Pittsburgh Metropolitan Area"],
        nearbyHubs: [
          { name: "Mount Lebanon", distance_miles: 12, commercialWeight: 72, commercialTier: "tierB" }
        ]
      }
    ]
  },
  MA: {
    stateName: "Massachusetts",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Boston",
        type: "major_metro",
        metros: ["Boston Metropolitan Area"],
        nearbyHubs: [
          { name: "Cambridge", distance_miles: 5, commercialWeight: 95, commercialTier: "tierA" },
          { name: "Waltham", distance_miles: 15, commercialWeight: 82, commercialTier: "tierB" },
          { name: "Brookline", distance_miles: 8, commercialWeight: 84, commercialTier: "tierB" },
          { name: "Newton", distance_miles: 12, commercialWeight: 80, commercialTier: "tierB" },
          { name: "Burlington", distance_miles: 18, commercialWeight: 74, commercialTier: "tierB" }
        ]
      }
    ]
  },
  WA: {
    stateName: "Washington",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Seattle",
        type: "major_metro",
        metros: ["Seattle Metropolitan Area"],
        nearbyHubs: [
          { name: "Redmond", distance_miles: 20, commercialWeight: 96, commercialTier: "tierA" },
          { name: "Bellevue", distance_miles: 15, commercialWeight: 94, commercialTier: "tierA" },
          { name: "Kirkland", distance_miles: 18, commercialWeight: 88, commercialTier: "tierA" },
          { name: "Renton", distance_miles: 12, commercialWeight: 84, commercialTier: "tierB" },
          { name: "Sammamish", distance_miles: 25, commercialWeight: 80, commercialTier: "tierB" }
        ]
      }
    ]
  },
  CO: {
    stateName: "Colorado",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Denver",
        type: "major_metro",
        metros: ["Denver Metropolitan Area"],
        nearbyHubs: [
          { name: "Boulder", distance_miles: 30, commercialWeight: 86, commercialTier: "tierA" },
          { name: "Broomfield", distance_miles: 25, commercialWeight: 78, commercialTier: "tierB" },
          { name: "Littleton", distance_miles: 20, commercialWeight: 76, commercialTier: "tierB" },
          { name: "Aurora", distance_miles: 15, commercialWeight: 80, commercialTier: "tierB" },
          { name: "Westminster", distance_miles: 15, commercialWeight: 72, commercialTier: "tierB" }
        ]
      }
    ]
  },
  AZ: {
    stateName: "Arizona",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Phoenix",
        type: "major_metro",
        metros: ["Phoenix Metropolitan Area"],
        nearbyHubs: [
          { name: "Scottsdale", distance_miles: 15, commercialWeight: 91, commercialTier: "tierA" },
          { name: "Tempe", distance_miles: 20, commercialWeight: 88, commercialTier: "tierA" },
          { name: "Chandler", distance_miles: 30, commercialWeight: 85, commercialTier: "tierA" },
          { name: "Glendale", distance_miles: 15, commercialWeight: 76, commercialTier: "tierB" },
          { name: "Mesa", distance_miles: 25, commercialWeight: 72, commercialTier: "tierB" }
        ]
      }
    ]
  },
  MI: {
    stateName: "Michigan",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Detroit",
        type: "major_metro",
        metros: ["Detroit Metropolitan Area"],
        nearbyHubs: [
          { name: "Dearborn", distance_miles: 10, commercialWeight: 86, commercialTier: "tierA" },
          { name: "Troy", distance_miles: 25, commercialWeight: 84, commercialTier: "tierB" },
          { name: "Bloomfield Hills", distance_miles: 20, commercialWeight: 82, commercialTier: "tierB" },
          { name: "Ann Arbor", distance_miles: 40, commercialWeight: 78, commercialTier: "tierB" }
        ]
      }
    ]
  },
  OH: {
    stateName: "Ohio",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Columbus",
        type: "major_metro",
        metros: ["Columbus Metropolitan Area"],
        nearbyHubs: [
          { name: "New Albany", distance_miles: 15, commercialWeight: 81, commercialTier: "tierB" },
          { name: "Worthington", distance_miles: 12, commercialWeight: 78, commercialTier: "tierB" }
        ]
      },
      {
        name: "Cleveland",
        type: "secondary_hub",
        metros: ["Cleveland Metropolitan Area"],
        nearbyHubs: [
          { name: "Shaker Heights", distance_miles: 15, commercialWeight: 72, commercialTier: "tierB" }
        ]
      },
      {
        name: "Cincinnati",
        type: "secondary_hub",
        metros: ["Cincinnati Metropolitan Area"],
        nearbyHubs: [
          { name: "Mason", distance_miles: 25, commercialWeight: 68, commercialTier: "tierC" }
        ]
      }
    ]
  },
  GA: {
    stateName: "Georgia",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Atlanta",
        type: "major_metro",
        metros: ["Atlanta Metropolitan Area"],
        nearbyHubs: [
          { name: "Alpharetta", distance_miles: 20, commercialWeight: 90, commercialTier: "tierA" },
          { name: "Johns Creek", distance_miles: 25, commercialWeight: 88, commercialTier: "tierA" },
          { name: "Sandy Springs", distance_miles: 15, commercialWeight: 87, commercialTier: "tierA" },
          { name: "Dunwoody", distance_miles: 15, commercialWeight: 86, commercialTier: "tierA" },
          { name: "Marietta", distance_miles: 25, commercialWeight: 79, commercialTier: "tierB" }
        ]
      }
    ]
  },
  NC: {
    stateName: "North Carolina",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Charlotte",
        type: "major_metro",
        metros: ["Charlotte Metropolitan Area"],
        nearbyHubs: [
          { name: "Concord", distance_miles: 25, commercialWeight: 70, commercialTier: "tierB" },
          { name: "Cornelius", distance_miles: 20, commercialWeight: 68, commercialTier: "tierC" }
        ]
      },
      {
        name: "Raleigh",
        type: "secondary_hub",
        metros: ["Raleigh Metropolitan Area"],
        nearbyHubs: [
          { name: "Durham", distance_miles: 25, commercialWeight: 83, commercialTier: "tierB" },
          { name: "Chapel Hill", distance_miles: 30, commercialWeight: 75, commercialTier: "tierB" }
        ]
      }
    ]
  },
  VA: {
    stateName: "Virginia",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Arlington",
        type: "major_metro",
        metros: ["Washington, D.C. Metropolitan Area"],
        nearbyHubs: [
          { name: "Alexandria", distance_miles: 8, commercialWeight: 92, commercialTier: "tierA" },
          { name: "Reston", distance_miles: 20, commercialWeight: 90, commercialTier: "tierA" },
          { name: "Herndon", distance_miles: 15, commercialWeight: 87, commercialTier: "tierA" },
          { name: "Fairfax", distance_miles: 18, commercialWeight: 84, commercialTier: "tierB" }
        ]
      }
    ]
  },
  MN: {
    stateName: "Minnesota",
    commercialTier: "tier2",
    majorCities: [
      {
        name: "Minneapolis",
        type: "major_metro",
        metros: ["Minneapolis-Saint Paul Metropolitan Area"],
        nearbyHubs: [
          { name: "St. Paul", distance_miles: 10, commercialWeight: 88, commercialTier: "tierA" },
          { name: "Bloomington", distance_miles: 15, commercialWeight: 82, commercialTier: "tierB" },
          { name: "Edina", distance_miles: 12, commercialWeight: 81, commercialTier: "tierB" },
          { name: "Plymouth", distance_miles: 20, commercialWeight: 74, commercialTier: "tierB" }
        ]
      }
    ]
  },
  MO: {
    stateName: "Missouri",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "St. Louis",
        type: "major_metro",
        metros: ["St. Louis Metropolitan Area"],
        nearbyHubs: [
          { name: "Clayton", distance_miles: 15, commercialWeight: 85, commercialTier: "tierA" },
          { name: "Kirkwood", distance_miles: 20, commercialWeight: 78, commercialTier: "tierB" }
        ]
      },
      {
        name: "Kansas City",
        type: "secondary_hub",
        metros: ["Kansas City Metropolitan Area"],
        nearbyHubs: [
          { name: "Overland Park", distance_miles: 25, commercialWeight: 77, commercialTier: "tierB" }
        ]
      }
    ]
  },
  TN: {
    stateName: "Tennessee",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "Nashville",
        type: "secondary_hub",
        metros: ["Nashville Metropolitan Area"],
        nearbyHubs: [
          { name: "Brentwood", distance_miles: 20, commercialWeight: 74, commercialTier: "tierB" }
        ]
      },
      {
        name: "Memphis",
        type: "secondary_hub",
        metros: ["Memphis Metropolitan Area"],
        nearbyHubs: []
      }
    ]
  },
  LA: {
    stateName: "Louisiana",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "New Orleans",
        type: "secondary_hub",
        metros: ["New Orleans Metropolitan Area"],
        nearbyHubs: [
          { name: "Metairie", distance_miles: 10, commercialWeight: 70, commercialTier: "tierB" }
        ]
      }
    ]
  },
  NV: {
    stateName: "Nevada",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "Las Vegas",
        type: "secondary_hub",
        metros: ["Las Vegas Metropolitan Area"],
        nearbyHubs: [
          { name: "Henderson", distance_miles: 20, commercialWeight: 72, commercialTier: "tierB" }
        ]
      }
    ]
  },
  OR: {
    stateName: "Oregon",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "Portland",
        type: "secondary_hub",
        metros: ["Portland Metropolitan Area"],
        nearbyHubs: [
          { name: "Beaverton", distance_miles: 18, commercialWeight: 80, commercialTier: "tierB" },
          { name: "Lake Oswego", distance_miles: 22, commercialWeight: 76, commercialTier: "tierB" }
        ]
      }
    ]
  },
  UT: {
    stateName: "Utah",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "Salt Lake City",
        type: "secondary_hub",
        metros: ["Salt Lake City Metropolitan Area"],
        nearbyHubs: [
          { name: "Provo", distance_miles: 45, commercialWeight: 72, commercialTier: "tierB" },
          { name: "West Jordan", distance_miles: 20, commercialWeight: 68, commercialTier: "tierC" }
        ]
      }
    ]
  },
  CT: {
    stateName: "Connecticut",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "Stamford",
        type: "secondary_hub",
        metros: ["New York Metropolitan Area"],
        nearbyHubs: [
          { name: "Greenwich", distance_miles: 8, commercialWeight: 86, commercialTier: "tierA" },
          { name: "Darien", distance_miles: 10, commercialWeight: 80, commercialTier: "tierB" }
        ]
      },
      {
        name: "Hartford",
        type: "secondary_hub",
        metros: ["Hartford Metropolitan Area"],
        nearbyHubs: []
      }
    ]
  },
  NJ: {
    stateName: "New Jersey",
    commercialTier: "tier3",
    majorCities: [
      {
        name: "Newark",
        type: "secondary_hub",
        metros: ["New York Metropolitan Area"],
        nearbyHubs: [
          { name: "Jersey City", distance_miles: 8, commercialWeight: 93, commercialTier: "tierA" }
        ]
      },
      {
        name: "Princeton",
        type: "business_center",
        metros: ["Philadelphia Metropolitan Area"],
        nearbyHubs: []
      }
    ]
  }
};
