// REAL LEAD DISCOVERY SERVICE - CLEAN VERSION
// ============================================
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const adapter = new PrismaBetterSqlite3({
  url: process.env.DATABASE_URL ?? "file:./dev.db",
});
const prisma = new PrismaClient({ adapter });


import {
  extractEmailCandidates,
  selectBusinessEmailForWebsite,
  validateBusinessWebsiteForLead,
  validateBusinessWebsiteForDiscovery,
  validateLeadValidationGate,
} from "./lead-validation";
import { discoverContact } from "./contact/service";
import { addLog } from "../api/services/campaign.service";
import { eventStream } from "../api/services/event.stream";
import {
  buildSerpClusterKey,
  type CycleDiversityReport,
  CycleDiversityTracker,
  getQueryStructureFingerprint,
  getRootDomainFromHostname,
  STALL_OVERLAP_STREAK_THRESHOLD,
} from "./discovery-diversity";
import {
  expandCityToNearbyHubs,
  expandCityToMetro,
  expandCityToState,
  getAvailableExpansions,
  isLocationInUSDataset,
} from "./us-geo-expansion.service";

// ============================================
// LEAD PROVIDER INTERFACE
// ============================================

export interface LeadProvider {
  search(query: string, location?: string, abortSignal?: AbortSignal): Promise<BusinessListing[]>;
  name: string;
  requiresApiKey: boolean;
}

export interface BusinessListing {
  name: string;
  website: string;
  address: string;
  category: string;
  phone?: string;
  source: string;
  countryHint?: string;
  geoPenalty?: number;
  score?: number;
}

export interface DiscoveredLead {
  id: string;
  url: string;
  website: string;
  email?: string;
  companyName?: string;
  industry?: string;
  phone?: string;
  address?: string;
  category?: string;
}

export interface LeadTarget {
  country: string;
  city?: string;
  industries: string[];
  keywords?: string[];
  maxLeads?: number;
}

type SerpResult = {
  name: string;
  url: string;
  website: string;
  address: string;
  category: string;
  phone: string;
  sourceQuery?: string;
  sourceStrategy?: string;
};

type AnchorCandidate = {
  href: string;
  text: string;
  className: string;
  rel: string;
  ariaLabel: string;
};

export const MIN_CYCLE_DOMAINS = 2;
export const TARGET_CYCLE_DOMAINS = 8;
const MAX_DISCOVERY_EXPANSION_ROUNDS = 5;
const QUERY_REJECTION_THRESHOLD = 0.8;
const QUERY_EXHAUSTION_STREAK = 3;

// Yield Lock Hysteresis Configuration
const YIELD_LOCK_HYSTERESIS_STREAK = 3; // Require 3 consecutive low-yield cycles before activation
const YIELD_LOCK_RECOVERY_CYCLE = 1; // Relax after 1 successful cycle
const FORCED_EXPLORATION_INTERVAL = 4; // Force fresh exploration every 4 cycles

const HARD_REJECTION_DOMAIN_TOKENS = [
  "adventhealth",
  "harborfreight",
  "supermoney",
  "verywellhealth",
  "gauteng",
  "yelp",
  "opentable",
  "tripadvisor",
  "homedepot",
  "walmart",
  "amazon",
  "mayoclinic",
  "webmd",
  "nerdwallet",
  "yellowpages",
  "bankrate",
  "seattlemet",
  "restaurantji",
  "justdial",
  "sulekha",
  "loopnet",
  "bingj",
] as const;

function isCategoricallyRejectedDomain(hostname: string, targetCountry: string, text: string): boolean {
  const normalized = `${hostname} ${text}`.toLowerCase().replace(/[-_/]+/g, " ");
  const host = hostname.toLowerCase();

  // 1. FOREIGN TLD REJECTION — if target is US, reject non-US country TLDs
  const isTargetUS = /united states/i.test(targetCountry);
  if (isTargetUS) {
    const foreignTlds = [
      ".co.za", ".co.in", ".com.au", ".co.uk", ".co.nz", ".co.ke",
      ".com.pk", ".com.ng", ".com.gh", ".com.br", ".com.mx",
      ".in", ".pk", ".za", ".ng", ".ke", ".gh", ".au",
      ".ca", ".es", ".cat", ".se", ".de", ".fr", ".it",
      ".nl", ".pt", ".ru", ".cn", ".jp", ".kr", ".mx",
    ];
    if (foreignTlds.some(tld => host.endsWith(tld))) return true;
  }

  // 2. FOREIGN GEO WORDS IN HOSTNAME
  const foreignGeoTokens = [
    "johannesburg", "africa", "lagos", "nairobi", "mumbai",
    "delhi", "karachi", "rawalpindi", "lahore", "dubai",
    "london", "canada", "australia", "brasil", "mexico",
    "espana", "madrid", "paris", "berlin", "india",
    "pakistan", "nigeria", "ghana", "kenya", "southafrica",
    "britishcolumbia", "ontario", "quebec",
  ];
  if (foreignGeoTokens.some(token => host.includes(token))) return true;

  // 3. NON-BUSINESS CONTENT PATTERNS
  const nonBusiness = [
    // Sports
    /\b(fc|football.club|soccer.club|stadium|athletics|sports.club|realmadrid|marca|espn|nba|nfl|mlb)\b/,
    // Media / entertainment
    /\b(billboard|officialcharts|bbcearth|pbs\.org|discovery|nationalgeographic|history\.com)\b/,
    // Travel / maps
    /\b(tripadvisor|booking\.com|airbnb|expedia|mapcarta|komoot|peakvisor|summitpost|audleytravel|tourcounsel)\b/,
    // Encyclopedia / dictionary
    /\b(wikipedia|britannica|encyclopedia|dictionary|oxfordlearner|merriam|thecanadian)\b/,
    // Adult
    /\b(porn|xxx|xhamster|xnxx|xvideos|onlyfans|adult|sex|nude|nsfw)\b/,
    // Chat / random
    /\b(randomstranger|omegle|chatroulette|monkey\.app|monkeyapp)\b/,
    // Time / clock
    /\b(time\.is|worldclock|eaststandardtime|timeandcalendar|thetimenow)\b/,
    // Animal / nature
    /\b(a-z-animals|petfinder|animalplanet)\b/,
    // Global directories
    /\b(yellowpages|whitepages|yelp|opentable|justdial|sulekha|cybo|bdir|indiamart|biddaro|datagemba|squareyards|urbancompany|serviceonwheel|threebestrated|findglocal|infobelpro|buildzoom|africabizinfo|businesslist|ebizpk|olx)\b/,
  ];
  if (nonBusiness.some(pattern => pattern.test(normalized))) return true;

  // 4. DETECTED COUNTRY MISMATCH
  const detectedCountry = getCountryFromDomain(hostname);
  if (detectedCountry && !countriesMatch(targetCountry, detectedCountry)) {
    return true;
  }

  return false;
}



type ExpansionStrategy = "query_mutation" | "intent_shift";

const EXPANSION_STRATEGY_ORDER: readonly ExpansionStrategy[] = [
  "query_mutation",
  "intent_shift",
];

type LeadSearchContext = {
  city?: string;
  country?: string;
  industries?: string[];
  diversity?: CycleDiversityTracker;
  broadenGeography?: boolean;
};

type USCityRotationEntry = {
  city: string;
  state: string;
};

type FinalQueryCandidate = {
  query: string;
  intent: string;
  structure: string;
  city: string;
  state: string;
  fingerprint: string;
  mutationType: string;
  shape: string;
};

const US_CITY_ROTATION_BY_STATE: Record<string, readonly string[]> = {
  "New York": ["Buffalo", "Albany", "Syracuse", "Yonkers", "Rochester", "New Rochelle", "Mount Vernon", "Schenectady", "Utica", "White Plains", "Troy", "Niagara Falls", "Binghamton", "Freeport", "Valley Stream", "Long Beach", "Rome", "North Tonawanda", "Ithaca", "Elmira", "Poughkeepsie", "Watertown", "Jamestown", "Saratoga Springs", "Kingston", "Peekskill", "Middletown", "Newburgh", "Port Chester", "Huntington", "Babylon", "Islip", "Smithtown", "Brookhaven", "Cheektowaga", "Tonawanda", "Amherst", "Greece", "Irondequoit", "Oswego", "Auburn", "Geneva", "Batavia", "Lockport", "Dunkirk", "Cortland", "Oneonta", "Glens Falls", "Plattsburgh"],
  California: ["Los Angeles", "San Diego", "San Jose", "San Francisco", "Fresno", "Sacramento", "Long Beach", "Oakland", "Bakersfield", "Anaheim", "Santa Ana", "Riverside", "Stockton", "Irvine", "Chula Vista", "Fremont", "San Bernardino", "Modesto", "Fontana", "Moreno Valley", "Glendale", "Huntington Beach", "Santa Clarita", "Garden Grove", "Santa Rosa", "Oceanside", "Rancho Cucamonga", "Ontario", "Lancaster", "Elk Grove", "Corona", "Palmdale", "Salinas", "Pomona", "Torrance", "Escondido"],
  Texas: ["Houston", "San Antonio", "Dallas", "Austin", "Fort Worth", "El Paso", "Arlington", "Corpus Christi", "Plano", "Laredo", "Lubbock", "Garland", "Irving", "Amarillo", "Grand Prairie", "Brownsville", "Pasadena", "McKinney", "Mesquite", "McAllen", "Killeen", "Frisco", "Waco", "Carrollton", "Denton", "Midland", "Abilene", "Beaumont", "Round Rock", "Odessa", "Richardson", "Pearland", "College Station", "Lewisville", "Tyler", "League City"],
  Florida: ["Jacksonville", "Miami", "Tampa", "Orlando", "St. Petersburg", "Hialeah", "Tallahassee", "Fort Lauderdale", "Port St. Lucie", "Cape Coral", "Pembroke Pines", "Hollywood", "Miramar", "Gainesville", "Coral Springs", "Miami Gardens", "Clearwater", "Palm Bay", "Pompano Beach", "West Palm Beach", "Lakeland", "Davie", "Miami Beach", "Sunrise", "Plantation", "Boca Raton", "Deltona", "Largo", "Palm Coast", "Deerfield Beach", "Melbourne"],
  Illinois: ["Chicago", "Aurora", "Joliet", "Naperville", "Rockford", "Springfield", "Elgin", "Peoria", "Champaign", "Waukegan", "Cicero", "Bloomington", "Arlington Heights", "Evanston", "Decatur", "Schaumburg", "Bolingbrook", "Palatine", "Skokie", "Des Plaines", "Orland Park", "Tinley Park", "Oak Lawn", "Berwyn", "Mount Prospect", "Normal", "Wheaton", "Hoffman Estates"],
  Pennsylvania: ["Philadelphia", "Pittsburgh", "Allentown", "Erie", "Reading", "Scranton", "Bethlehem", "Lancaster", "Harrisburg", "Altoona", "York", "Wilkes-Barre", "Chester", "Williamsport", "Easton", "Lebanon", "Hazleton", "New Castle", "Johnstown", "McKeesport"],
  Ohio: ["Columbus", "Cleveland", "Cincinnati", "Toledo", "Akron", "Dayton", "Parma", "Canton", "Youngstown", "Lorain", "Hamilton", "Springfield", "Kettering", "Elyria", "Lakewood", "Cuyahoga Falls", "Middletown", "Euclid", "Newark", "Mansfield"],
  Georgia: ["Atlanta", "Augusta", "Columbus", "Macon", "Savannah", "Athens", "Sandy Springs", "Roswell", "Johns Creek", "Albany", "Warner Robins", "Alpharetta", "Marietta", "Smyrna", "Valdosta", "Stonecrest", "Brookhaven", "Dunwoody"],
  "North Carolina": ["Charlotte", "Raleigh", "Greensboro", "Durham", "Winston-Salem", "Fayetteville", "Cary", "Wilmington", "High Point", "Concord", "Greenville", "Asheville", "Gastonia", "Indian Trail", "Rocky Mount", "Huntersville", "Kannapolis", "Apex", "Chapel Hill", "Burlington"],
  Michigan: ["Detroit", "Grand Rapids", "Warren", "Sterling Heights", "Ann Arbor", "Lansing", "Flint", "Dearborn", "Livonia", "Westland", "Troy", "Farmington Hills", "Kalamazoo", "Wyoming", "Southfield", "Rochester Hills", "Taylor", "Pontiac", "St. Clair Shores", "Royal Oak"],
  Arizona: ["Phoenix", "Tucson", "Mesa", "Chandler", "Scottsdale", "Gilbert", "Tempe", "Peoria", "Surprise", "Glendale", "Goodyear", "Avondale", "Flagstaff", "Yuma", "Casas Adobes", "Catalina Foothills", "Maricopa", "Casa Grande", "Lake Havasu City", "Prescott"],
  "New Jersey": ["Newark", "Jersey City", "Paterson", "Elizabeth", "Edison", "Woodbridge", "Lakewood", "Toms River", "Hamilton", "Trenton", "Clifton", "Camden", "Brick", "Cherry Hill", "Passaic", "Middletown", "Union City", "Old Bridge", "Gloucester", "East Orange"],
  Washington: ["Seattle", "Spokane", "Tacoma", "Vancouver", "Bellevue", "Kent", "Everett", "Renton", "Spokane Valley", "Kirkland", "Bellingham", "Kennewick", "Yakima", "Federal Way", "Redmond", "Marysville", "South Hill", "Shoreline", "Richland", "Lakewood"],
  Virginia: ["Virginia Beach", "Norfolk", "Chesapeake", "Richmond", "Newport News", "Alexandria", "Hampton", "Roanoke", "Portsmouth", "Suffolk", "Lynchburg", "Harrisonburg", "Charlottesville", "Danville", "Manassas", "Petersburg", "Fredericksburg", "Winchester"],
  Massachusetts: ["Boston", "Worcester", "Springfield", "Lowell", "Cambridge", "New Bedford", "Brockton", "Quincy", "Lynn", "Fall River", "Newton", "Lawrence", "Somerville", "Framingham", "Haverhill", "Waltham", "Malden", "Brookline", "Plymouth", "Medford"],
  Tennessee: ["Memphis", "Nashville", "Knoxville", "Chattanooga", "Clarksville", "Murfreesboro", "Franklin", "Jackson", "Johnson City", "Bartlett", "Hendersonville", "Kingsport", "Collierville", "Smyrna", "Cleveland"],
  Indiana: ["Indianapolis", "Fort Wayne", "Evansville", "South Bend", "Carmel", "Fishers", "Bloomington", "Hammond", "Gary", "Lafayette", "Muncie", "Terre Haute", "Kokomo", "Anderson", "Noblesville"],
  Missouri: ["Kansas City", "St. Louis", "Springfield", "Columbia", "Independence", "Lee's Summit", "O'Fallon", "St. Joseph", "St. Charles", "Blue Springs", "Joplin", "Chesterfield", "Jefferson City", "Cape Girardeau", "Florissant"],
  Maryland: ["Baltimore", "Frederick", "Rockville", "Gaithersburg", "Bowie", "Hagerstown", "Annapolis", "College Park", "Salisbury", "Laurel", "Greenbelt", "Cumberland", "Westminster", "Hyattsville", "Takoma Park"],
  Colorado: ["Denver", "Colorado Springs", "Aurora", "Fort Collins", "Lakewood", "Thornton", "Arvada", "Westminster", "Pueblo", "Centennial", "Boulder", "Highlands Ranch", "Greeley", "Longmont", "Loveland"],
  Minnesota: ["Minneapolis", "St. Paul", "Rochester", "Duluth", "Bloomington", "Brooklyn Park", "Plymouth", "St. Cloud", "Eagan", "Woodbury", "Maple Grove", "Coon Rapids", "Burnsville", "Apple Valley", "Edina"],
  Wisconsin: ["Milwaukee", "Madison", "Green Bay", "Kenosha", "Racine", "Appleton", "Waukesha", "Oshkosh", "Eau Claire", "Janesville", "West Allis", "La Crosse", "Sheboygan", "Wauwatosa", "Fond du Lac"],
  "South Carolina": ["Columbia", "Charleston", "North Charleston", "Mount Pleasant", "Rock Hill", "Greenville", "Summerville", "Goose Creek", "Hilton Head", "Sumter", "Florence", "Spartanburg", "Myrtle Beach", "Aiken", "Anderson"],
  Alabama: ["Birmingham", "Montgomery", "Huntsville", "Mobile", "Tuscaloosa", "Hoover", "Dothan", "Auburn", "Decatur", "Madison", "Florence", "Gadsden", "Vestavia Hills", "Prattville", "Phenix City"],
  Louisiana: ["New Orleans", "Baton Rouge", "Shreveport", "Metairie", "Lafayette", "Lake Charles", "Kenner", "Bossier City", "Monroe", "Alexandria", "Prairieville", "Central", "Zachary", "New Iberia", "Slidell"],
  Kentucky: ["Louisville", "Lexington", "Bowling Green", "Owensboro", "Covington", "Hopkinsville", "Richmond", "Florence", "Georgetown", "Henderson", "Elizabethtown", "Nicholasville", "Jeffersontown"],
  Oregon: ["Portland", "Eugene", "Salem", "Gresham", "Hillsboro", "Beaverton", "Bend", "Medford", "Springfield", "Corvallis", "Albany", "Tigard", "Lake Oswego", "Keizer", "Grants Pass", "McMinnville", "Redmond"],
  Oklahoma: ["Oklahoma City", "Tulsa", "Norman", "Broken Arrow", "Lawton", "Edmond", "Moore", "Midwest City", "Enid", "Stillwater", "Muskogee", "Bartlesville", "Owasso", "Shawnee", "Yukon"],
  Connecticut: ["Bridgeport", "New Haven", "Hartford", "Stamford", "Waterbury", "Norwalk", "Danbury", "New Britain", "Meriden", "Bristol", "West Haven", "Milford", "Stratford", "East Hartford", "Middletown"],
  Iowa: ["Des Moines", "Cedar Rapids", "Davenport", "Sioux City", "Iowa City", "Waterloo", "Council Bluffs", "Ames", "West Des Moines", "Dubuque", "Ankeny", "Urbandale", "Cedar Falls", "Marion", "Bettendorf"],
  Kansas: ["Wichita", "Overland Park", "Kansas City", "Olathe", "Topeka", "Lawrence", "Shawnee", "Manhattan", "Lenexa", "Salina", "Hutchinson", "Leavenworth", "Leawood", "Garden City", "Emporia"],
  Utah: ["Salt Lake City", "West Valley City", "Provo", "West Jordan", "Orem", "Sandy", "Ogden", "St. George", "Layton", "South Jordan", "Taylorsville", "Logan", "Murray", "Draper", "Bountiful"],
  Nevada: ["Las Vegas", "Henderson", "Reno", "North Las Vegas", "Sparks", "Carson City", "Fernley", "Elko", "Mesquite", "Boulder City"],
  Arkansas: ["Little Rock", "Fort Smith", "Fayetteville", "Springdale", "Jonesboro", "North Little Rock", "Conway", "Rogers", "Bentonville", "Pine Bluff", "Hot Springs", "Benton", "Texarkana", "Sherwood"],
  Mississippi: ["Jackson", "Gulfport", "Southaven", "Hattiesburg", "Biloxi", "Meridian", "Tupelo", "Olive Branch", "Horn Lake", "Greenville", "Pearl", "Madison", "Clinton", "Ridgeland", "Brandon"],
  Nebraska: ["Omaha", "Lincoln", "Bellevue", "Grand Island", "Kearney", "Fremont", "Hastings", "Norfolk", "Columbus", "Papillion", "La Vista", "Scottsbluff", "North Platte", "Elkhorn", "Ralston"],
  "New Mexico": ["Albuquerque", "Las Cruces", "Rio Rancho", "Santa Fe", "Roswell", "Farmington", "Clovis", "Hobbs", "Alamogordo", "Carlsbad", "Gallup", "Taos", "Los Lunas", "Sunland Park", "Portales"],
  "West Virginia": ["Charleston", "Huntington", "Morgantown", "Parkersburg", "Wheeling", "Weirton", "Fairmont", "Martinsburg", "Beckley", "Clarksburg"],
  Idaho: ["Boise", "Nampa", "Meridian", "Idaho Falls", "Pocatello", "Caldwell", "Coeur d'Alene", "Twin Falls", "Lewiston", "Post Falls"],
  Hawaii: ["Honolulu", "East Honolulu", "Pearl City", "Hilo", "Kailua", "Waipahu", "Kaneohe", "Mililani Town", "Kahului", "Kihei"],
  Maine: ["Portland", "Lewiston", "Bangor", "South Portland", "Auburn", "Biddeford", "Sanford", "Saco", "Augusta", "Westbrook"],
  "New Hampshire": ["Manchester", "Nashua", "Concord", "Derry", "Dover", "Rochester", "Salem", "Merrimack", "Londonderry", "Hudson"],
  "Rhode Island": ["Providence", "Cranston", "Warwick", "Pawtucket", "East Providence", "Woonsocket", "Coventry", "Cumberland", "North Providence", "West Warwick"],
  Montana: ["Billings", "Missoula", "Great Falls", "Bozeman", "Butte", "Helena", "Kalispell", "Havre", "Anaconda", "Miles City"],
  Delaware: ["Wilmington", "Dover", "Newark", "Middletown", "Smyrna", "Milford", "Seaford", "Georgetown", "Elsmere", "New Castle"],
  "South Dakota": ["Sioux Falls", "Rapid City", "Aberdeen", "Brookings", "Watertown", "Mitchell", "Yankton", "Pierre", "Huron", "Vermillion"],
  "North Dakota": ["Fargo", "Bismarck", "Grand Forks", "Minot", "West Fargo", "Williston", "Dickinson", "Mandan", "Jamestown", "Wahpeton"],
  Alaska: ["Anchorage", "Fairbanks", "Juneau", "Sitka", "Ketchikan", "Wasilla", "Kenai", "Kodiak", "Bethel", "Palmer"],
  Wyoming: ["Cheyenne", "Casper", "Laramie", "Gillette", "Rock Springs", "Sheridan", "Green River", "Evanston", "Riverton", "Jackson"],
  Vermont: ["Burlington", "South Burlington", "Rutland", "Barre", "Montpelier", "Winooski", "St. Albans", "Newport", "Vergennes"],
};

const US_CITY_ROTATION: USCityRotationEntry[] = Object.entries(US_CITY_ROTATION_BY_STATE).flatMap(
  ([state, cities]) => cities.map((city) => ({ city, state })),
);

const US_STATE_NAMES = new Set(Object.keys(US_CITY_ROTATION_BY_STATE).map((state) => normalizeQueryToken(state)));

const INDUSTRY_INTENT_LIBRARY: Record<string, readonly string[]> = {
  plumbing: ["emergency plumber", "24 hour plumber", "drain cleaning", "water heater installation", "pipe repair", "leak detection", "sewer repair", "bathroom plumbing", "kitchen plumbing", "plumbing inspection", "water line repair", "toilet repair", "faucet installation", "sump pump", "backflow prevention"],
  roofing: ["roof repair", "roof replacement", "roof inspection", "emergency roofing", "storm damage roof", "flat roof", "commercial roofing", "residential roofing", "gutter installation", "shingle replacement", "roof leak repair", "metal roofing", "roof contractor", "skylight installation", "roof maintenance"],
  "real estate": ["real estate agent", "homes for sale", "property management", "real estate broker", "commercial real estate", "rental properties", "home buying", "home selling", "real estate investment", "luxury real estate", "foreclosure properties", "new construction", "relocation specialist", "first time home buyer", "real estate listing"],
  "general contractor": ["home renovation", "kitchen remodel", "bathroom remodel", "basement finishing", "home addition", "deck building", "commercial construction", "interior remodel", "exterior renovation", "permit contractor", "licensed contractor", "insured contractor", "home improvement", "structural repair", "custom build"],
  hvac: ["ac repair", "heating repair", "furnace installation", "air conditioning service", "hvac maintenance", "duct cleaning", "heat pump installation", "emergency hvac", "commercial hvac", "thermostat installation", "air quality", "ventilation service", "boiler repair", "mini split installation", "hvac inspection"],
  electrician: ["electrical repair", "panel upgrade", "wiring installation", "emergency electrician", "commercial electrician", "residential electrician", "outlet installation", "lighting installation", "generator installation", "electrical inspection", "EV charger installation", "ceiling fan installation", "circuit breaker repair", "smart home wiring", "solar panel wiring"],
};

const UNIVERSAL_INTENT_MODIFIERS = [
  "emergency",
  "24 hour",
  "local",
  "licensed",
  "insured",
  "affordable",
  "professional",
  "certified",
  "commercial",
  "residential",
  "nearby",
  "same day",
  "free estimate",
  "top rated",
  "best",
];

const QUERY_STRUCTURE_TEMPLATES = [
  "{intent} in {city} {state} United States",
  "{intent} near {city} {state}",
  "best {intent} {city} {state} United States",
  "top rated {intent} {city} United States",
  "affordable {intent} {city} {state}",
  "licensed {intent} contractor {city} United States",
  "certified {intent} service {city} {state}",
  "{intent} company {city} United States",
  "{intent} professionals {city} {state} United States",
  "24 hour {intent} {city} United States",
  "emergency {intent} {city} {state}",
  "local {intent} business {city} United States",
  "insured {intent} {city} {state} United States",
  "commercial {intent} services {city} United States",
  "residential {intent} {city} {state} United States",
  "free estimate {intent} {city} United States",
  "{intent} specialists {city} {state}",
  "same day {intent} {city} United States",
];

const NON_US_QUERY_GEO_TERMS = [
  "UAE",
  "Dubai",
  "Abu Dhabi",
  "London",
  "UK",
  "Canada",
  "Toronto",
  "Australia",
  "Sydney",
  "Germany",
  "Berlin",
  "France",
  "Paris",
  "India",
  "Mumbai",
  "China",
  "Beijing",
  "Europe",
  "Africa",
  "Asia",
  "Middle East",
  "Latin America",
  "Caribbean",
  "Global",
  "Worldwide",
];

function normalizeQueryToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function compactQueryToken(value: string): string {
  return normalizeQueryToken(value).replace(/\s+/g, "");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const INDUSTRY_SYNONYMS: Record<string, readonly string[]> = {
  construction: [
    "building contractor",
    "general contractor",
    "construction company",
    "commercial builder",
  ],
  "real estate": [
    "property management company",
    "real estate brokerage",
    "realty firm",
    "commercial real estate",
  ],
  manufacturing: [
    "industrial manufacturer",
    "production company",
    "factory company",
  ],
  saas: ["software company", "b2b saas", "cloud software company"],
  plumbing: ["plumbing contractor", "plumbing services company"],
  restaurant: ["restaurant group", "dining company official website"],
  dentist: ["dental clinic", "dental practice company"],
};

const CROSS_INDUSTRY_RELATED: Record<string, readonly string[]> = {
  construction: ["roofing contractor", "HVAC company", "electrical contractor"],
  "real estate": ["property management", "home inspection company", "mortgage broker"],
  manufacturing: ["logistics company", "industrial supply company"],
  saas: ["technology consulting company", "IT services company"],
  plumbing: ["home services company", "contractor company"],
};

const SERP_NOISE_HOST_SUFFIXES = [
  "bing.com",
  "google.com",
  "duckduckgo.com",
  "brave.com",
  "yahoo.com",
  "yelp.com",
  "tripadvisor.com",
  "yellowpages.com",
  "angi.com",
  "houzz.com",
  "facebook.com",
  "linkedin.com",
  "instagram.com",
  "wikipedia.org",
  "reddit.com",
  "microsoft.com",
  "schemas.live.com",
  "live.com",
];

const SERP_NOISE_PATH_MARKERS = [
  "/ck/a",
  "/search",
  "/images/search",
  "/videos/search",
  "/maps",
  "/shop/",
  "/news/search",
];

const SERP_ASSET_EXTENSIONS = [
  ".css",
  ".js",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".woff",
  ".woff2",
];

const NON_BUSINESS_PATTERNS = [
  "wikipedia",
  "dictionary",
  "news",
  "blog",
  "youtube",
  "reddit",
  "medium",
  "yelp",
  "tripadvisor",
  "yellowpages",
  "facebook",
  "instagram",
  "linkedin",
];

function isClearlyNonBusinessDomain(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return NON_BUSINESS_PATTERNS.some(p => h.includes(p));
}

// ============================================
// OPEN WEB LEAD PROVIDER - CLEAN VERSION
// ============================================

export class OpenWebLeadProvider implements LeadProvider {
  name = "Open Web";
  requiresApiKey = false;
  
  private seenDomains = new Set<string>();
  private static providerHealth = new Map<
    string,
    { failures: number; lastFailure: number; blockedUntil: number; lastSuccess: number }
  >();
  private static queryShapeHealth = new Map<
    string,
    { consecutiveRejectCycles: number; exhausted: boolean }
  >();
  private static acceptedDomains = new Set<string>();
  private static usCityRotationIndex = -1;
  private static lastUSCityKey = "";
  private static lastUSCity: USCityRotationEntry | null = null;
  private static queryStructureDeck: string[] = [];
  private static recentQueryFingerprints: string[] = [];

  private getProviderHealth(provider: string) {
    return OpenWebLeadProvider.providerHealth.get(provider) ?? {
      failures: 0,
      lastFailure: 0,
      blockedUntil: 0,
      lastSuccess: 0,
    };
  }

  private recordProviderSuccess(provider: string) {
    const existing = this.getProviderHealth(provider);
    OpenWebLeadProvider.providerHealth.set(provider, {
      ...existing,
      failures: 0,
      lastSuccess: Date.now(),
      blockedUntil: 0,
    });
  }

  private recordProviderFailure(provider: string, reason: string, cooldownMs: number = 0) {
    const existing = this.getProviderHealth(provider);
    const failures = existing.failures + 1;
    let blockedUntil = existing.blockedUntil;

    if (cooldownMs > 0) {
      blockedUntil = Date.now() + cooldownMs;
    } else if (failures >= 2) {
      blockedUntil = Date.now() + 120_000;
    }

    OpenWebLeadProvider.providerHealth.set(provider, {
      failures,
      lastFailure: Date.now(),
      lastSuccess: existing.lastSuccess,
      blockedUntil,
    });

    eventStream.emit(
      "PROVIDER_HEALTH",
      `🔄 Provider ${provider} health ${failures} failures${blockedUntil ? ", cooling down" : ""}`,
      {
        provider,
        failures,
        blockedUntil,
        reason,
      },
    );
  }

  private static queryCache = new Map<string, SerpResult[]>();
  private static cacheUsageDisabled = false; // Memory isolation flag

  private cacheQueryResults(query: string, results: SerpResult[]) {
    // Memory Isolation Rule: Only cache after successful discovery, not before
    if (OpenWebLeadProvider.cacheUsageDisabled) {
      return;
    }
    const key = query.trim().toLowerCase();
    if (!key || results.length === 0) return;
    OpenWebLeadProvider.queryCache.set(key, results);
  }

  private getCachedQueryResults(query: string): SerpResult[] | undefined {
    // Memory Isolation Rule: Do not use cached results during discovery phase
    if (OpenWebLeadProvider.cacheUsageDisabled) {
      return undefined;
    }
    const key = query.trim().toLowerCase();
    return OpenWebLeadProvider.queryCache.get(key);
  }

  private disableCacheUsage() {
    OpenWebLeadProvider.cacheUsageDisabled = true;
    console.log("[MEMORY ISOLATION] Cache usage disabled during discovery phase");
  }

  private enableCacheUsage() {
    OpenWebLeadProvider.cacheUsageDisabled = false;
    console.log("[MEMORY ISOLATION] Cache usage enabled after discovery");
  }

  static resetProviderHealth() {
    OpenWebLeadProvider.providerHealth.clear();
    OpenWebLeadProvider.queryCache.clear();
    OpenWebLeadProvider.acceptedDomains.clear();
  }

  public isHardRejectedDomain(value: string | null | undefined): boolean {
    if (!value) return false;

    let hostname = value.trim().toLowerCase();
    try {
      hostname = new URL(hostname.startsWith("http") ? hostname : `https://${hostname}`).hostname;
    } catch {
      hostname = hostname.replace(/^www\./, "").split("/")[0] ?? hostname;
    }

    const normalizedHostname = hostname.replace(/^www\./, "");
    return HARD_REJECTION_DOMAIN_TOKENS.some((token) =>
      normalizedHostname.includes(token),
    );
  }

  public hasSeenDomainAcrossCycles(hostname: string): boolean {
  const root = getRootDomainFromHostname(hostname);
  return OpenWebLeadProvider.acceptedDomains.has(root);
}

public recordDomainAcrossCycles(hostname: string): void {
  const root = getRootDomainFromHostname(hostname);
  OpenWebLeadProvider.acceptedDomains.add(root);
  prisma.seenDomain.upsert({
    where: { domain: root },
    update: {},
    create: { domain: root, status: "discovered" },
  }).catch(() => {});
}




  private isQueryShapeExhausted(query: string): boolean {
    const shape = getQueryStructureFingerprint(query);
    return OpenWebLeadProvider.queryShapeHealth.get(shape)?.exhausted === true;
  }

  private recordQueryShapeOutcome(query: string, discoveredCount: number, acceptedCount: number): void {
    const shape = getQueryStructureFingerprint(query);
    const rejectionRate =
      discoveredCount === 0 ? 1 : (discoveredCount - acceptedCount) / discoveredCount;
    const current = OpenWebLeadProvider.queryShapeHealth.get(shape) ?? {
      consecutiveRejectCycles: 0,
      exhausted: false,
    };

    if (rejectionRate > QUERY_REJECTION_THRESHOLD) {
      current.consecutiveRejectCycles += 1;
    } else {
      current.consecutiveRejectCycles = 0;
    }

    if (current.consecutiveRejectCycles >= QUERY_EXHAUSTION_STREAK) {
      current.exhausted = true;
      console.log(
        `[QUERY HEALTH] Exhausted query shape ${shape} after ${current.consecutiveRejectCycles} high-rejection cycles`,
      );
    }

    OpenWebLeadProvider.queryShapeHealth.set(shape, current);
  }

  private isProviderBlocked(provider: string) {
    const health = this.getProviderHealth(provider);
    return health.blockedUntil > Date.now();
  }

  private getPreferredProviders(): string[] {
    const providers = ["bing", "brave", "duckduckgo"];
    return providers
      .slice()
      .sort((a, b) => {
        const aHealth = this.getProviderHealth(a);
        const bHealth = this.getProviderHealth(b);
        const aBlocked = aHealth.blockedUntil > Date.now();
        const bBlocked = bHealth.blockedUntil > Date.now();

        if (aBlocked !== bBlocked) {
          return aBlocked ? 1 : -1;
        }

        return (bHealth.lastSuccess || 0) - (aHealth.lastSuccess || 0);
      });
  }

  async search(
    query: string,
    location?: string,
    abortSignal?: AbortSignal,
    context: LeadSearchContext = {},
  ): Promise<BusinessListing[]> {
    console.log(`[SEARCH] Starting search: "${query}" in "${location || "anywhere"}"`);

    if (abortSignal?.aborted) {
      console.log(`[SEARCH] Aborted before search`);
      return [];
    }

    const diversity = context.diversity ?? new CycleDiversityTracker();
    const searchContext: LeadSearchContext = {
      city: context.city,
      country: context.country ?? location,
      industries: context.industries,
      diversity,
    };

    const usedQueries = new Set<string>();
    const rawResults: SerpResult[] = [];
    const targetCountry = searchContext.country ?? "US";

    const runQueryBatch = async (queries: readonly string[], reason: string) => {
      for (const searchQuery of queries) {
        if (abortSignal?.aborted) return;
        if (rawResults.length >= 150) return;

        const normalizedQuery = searchQuery.trim().toLowerCase();
        if (!normalizedQuery || usedQueries.has(normalizedQuery)) continue;

        if (this.isQueryShapeExhausted(searchQuery)) {
          console.log(`[QUERY HEALTH] Skipping exhausted query shape — ${getQueryStructureFingerprint(searchQuery)}`);
          continue;
        }

        if (diversity.shouldSkipQuery(searchQuery)) {
          console.log(
            `[DIVERSITY] Skipping repeated query shape — escalating (${getQueryStructureFingerprint(searchQuery)})`,
          );
          continue;
        }

        usedQueries.add(normalizedQuery);
        diversity.recordQueryAttempt(searchQuery);

        try {
          const parsed = await this.searchWeb(searchQuery, abortSignal);
          const filtered = this.filterAndDeduplicateSerpResults(parsed).map((row) => ({
            ...row,
            sourceQuery: searchQuery,
            sourceStrategy: reason,
          }));
          this.recordQueryShapeOutcome(searchQuery, parsed.length, filtered.length);
          if (filtered.length === 0 && parsed.length > 0) {
            console.log(`[SERP FILTER] Rejection signal → new query (${reason})`);
          }
          rawResults.push(...filtered);
          if (filtered.length > 0) {
            console.log(`[SEARCH] [${reason}] "${searchQuery}" → +${filtered.length} domain(s)`);
          }
          await new Promise((resolve) => setTimeout(resolve, 700));
        } catch (error: any) {
          console.log(`[SEARCH] Search failed for "${searchQuery}": ${error.message}`);
        }
      }
    };

    const accumulatedLeads = new Map<string, BusinessListing>();
    const cycleHistory: Array<{
      cycle: number;
      queryUsed: string;
      mutationType: string;
      serpFingerprintHash: string;
      yieldCount: number;
      cycleState: string;
      transitionReason: string;
      geoLevel: string;
    }> = [];
    const recentQueryShapeHistory: string[][] = [];
    const recentFingerprints: string[] = [];
    let cycleIndex = 1;
    let lowYieldStreak = 0;
    let consecutiveZeroYieldCycles = 0;
    let currentState: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE" = "NORMAL";
    let currentGeoLevel: "city" | "metro" | "state" | "national" = "city";
    let sameStateCycleCount = 0;
    let transitionReason = "initial";
    const targetLeads = (searchContext as any).targetLeads ?? 200;
    const maxCycles = (searchContext as any).maxCycles ?? 10;
    const maxQueriesPerCycle = 5;

    // Discovery source tracking for anti-stagnation
    let liveSearchResults = 0;
    let fallbackResults = 0;
    let consecutiveZeroLiveSearchCycles = 0;
    let liveSearchFailedAttempts = 0;
    let fallbackDominanceScore = 0; // Tracks fallback dominance over cycles
    let consecutiveFallbackDominanceCycles = 0;

    // Memory Isolation Rule: Disable cache during discovery phase
    this.disableCacheUsage();
    console.log("[DISCOVERY] Memory isolation active - cache disabled during discovery");

    while (!abortSignal?.aborted && cycleIndex <= maxCycles && accumulatedLeads.size < targetLeads) {
      const actualLocation = this.formatCampaignGeo(location, searchContext);
      const expansions = getAvailableExpansions(location || actualLocation || "");
      const recentShapes = new Set(recentQueryShapeHistory.flat());
      const geoLevel = this.resolveGeoLevelForDiscoveryState(
        currentState,
        currentGeoLevel,
        expansions,
        actualLocation,
        searchContext.country,
      );

      const cycleMeta = this.buildDiscoveryCycleQueries(
        query,
        location,
        searchContext,
        currentState,
        geoLevel,
        recentShapes,
        maxQueriesPerCycle,
      );

      if (cycleMeta.queries.length === 0) {
        console.log(`[SEARCH] No query shapes available for cycle ${cycleIndex}, ending discovery`);
        break;
      }

      const requiredMutationTypes = this.getRequiredMutationTypesForState(currentState);
      if (requiredMutationTypes.length > 0 && !requiredMutationTypes.includes(cycleMeta.mutationType)) {
        const forced = this.forceStateEscalationForMissingMutation(currentState);
        console.log(
          `[STATE] cycle_id=${cycleIndex} state=${currentState} mutation_type=${cycleMeta.mutationType} requires=${requiredMutationTypes.join(",")} — forcing state change ${forced.nextState}`,
        );
        currentState = forced.nextState;
        transitionReason = forced.reason;
        sameStateCycleCount = 0;
        continue;
      }

      console.log(
        `[DISCOVERY CYCLE] cycle_id=${cycleIndex} cycle_state=${currentState} transition_reason=${transitionReason} geo_level=${geoLevel} mutation_type=${cycleMeta.mutationType} queries=${cycleMeta.queries.length}`,
      );

      // Discovery Priority Enforcement: Live search must execute before fallback
      // Only allow fallback after 2 failed live discovery attempts within the same cycle window
      let shouldUseFallback = false;
      if (liveSearchFailedAttempts >= 2 && currentState !== "NORMAL") {
        shouldUseFallback = true;
        console.log(
          `[DISCOVERY PRIORITY] Live search failed ${liveSearchFailedAttempts} times — allowing fallback execution`,
        );
      } else {
        console.log(
          `[DISCOVERY PRIORITY] Live search execution required (attempts=${liveSearchFailedAttempts}) — fallback blocked`,
        );
      }

      await runQueryBatch(cycleMeta.queries, `cycle_${cycleIndex}`);
      const cycleRaw = rawResults.filter((r) => r.sourceStrategy === `cycle_${cycleIndex}`);
      const cycleDomains = Array.from(
        new Set(
          cycleRaw
            .map((r) => this.extractDomain(r.website || r.url || ""))
            .filter((domain): domain is string => Boolean(domain)),
        ),
      );
      const serpFingerprint = cycleDomains.sort().join("|");
      const fingerprintOverlap = recentFingerprints.reduce((maxOverlap, previous) => {
        const overlap = this.calculateFingerprintOverlap(previous, serpFingerprint);
        return Math.max(maxOverlap, overlap);
      }, 0);
      const repeatSerp = fingerprintOverlap > 0.7;
      if (repeatSerp) {
        console.log(
          `[SERP] REPEAT_SERP detected cycle=${cycleIndex} overlap=${Math.round(
            fingerprintOverlap * 100,
          )}% query_count=${cycleMeta.queries.length}`,
        );
      }

      recentFingerprints.push(serpFingerprint);
      if (recentFingerprints.length > 10) recentFingerprints.shift();

      const finalLeadsCycle = this.processRawResults(cycleRaw, query, location, diversity, targetCountry);
      let newAdded = 0;
      let cycleLiveSearchResults = 0;
      let cycleFallbackResults = 0;

      for (const lead of finalLeadsCycle) {
        const domain = this.extractDomain(lead.website || "") || null;
        if (!domain) continue;
        const normalizedDomain = getRootDomainFromHostname(domain.replace(/^www\./i, ""));
        if (!accumulatedLeads.has(normalizedDomain)) {
          accumulatedLeads.set(normalizedDomain, lead);
          newAdded += 1;
          
          // Track discovery source (live search vs fallback)
          if (cycleMeta.mutationType === "direct" || cycleMeta.mutationType === "commercial" || cycleMeta.mutationType === "intent") {
            cycleLiveSearchResults += 1;
            liveSearchResults += 1;
          } else {
            cycleFallbackResults += 1;
            fallbackResults += 1;
          }
        }
      }

      // Anti-Stagnation Rule: Track consecutive zero live search cycles
      if (cycleLiveSearchResults === 0) {
        consecutiveZeroLiveSearchCycles += 1;
        liveSearchFailedAttempts += 1;
      } else {
        consecutiveZeroLiveSearchCycles = 0;
        liveSearchFailedAttempts = 0;
      }

      if (finalLeadsCycle.length === 0) {
        consecutiveZeroYieldCycles += 1;
      } else {
        consecutiveZeroYieldCycles = 0;
      }

      if (finalLeadsCycle.length <= 1) {
        lowYieldStreak += 1;
      } else {
        lowYieldStreak = 0;
      }

      recentQueryShapeHistory.push(cycleMeta.queryShapes);
      if (recentQueryShapeHistory.length > 10) recentQueryShapeHistory.shift();

      // Anti-Stagnation Rule: Disable fallback dominance if live search 0% for 3 consecutive cycles
      if (consecutiveZeroLiveSearchCycles >= 3) {
        console.log(
          `[ANTI-STAGNATION] Live search 0% for ${consecutiveZeroLiveSearchCycles} cycles — forcing exploration mode, disabling fallback dominance`,
        );
        if (currentState === "RECOVERY_MODE" || currentState === "ESCALATED") {
          currentState = "NORMAL";
          transitionReason = "anti_stagnation_force_exploration";
          sameStateCycleCount = 0;
          consecutiveZeroLiveSearchCycles = 0;
        }
      }

      // Forced Exploration Rule: Every 4 cycles, force fresh exploration injection
      const shouldForceExploration = cycleIndex % FORCED_EXPLORATION_INTERVAL === 0;
      if (shouldForceExploration && currentState !== "RECOVERY_MODE") {
        console.log(
          `[FORCED EXPLORATION] cycle_id=${cycleIndex} — forcing fresh exploration injection`,
        );
        // Force state escalation to trigger fresh exploration
        if (currentState === "NORMAL") {
          currentState = "ELEVATED";
          transitionReason = "forced_exploration";
          sameStateCycleCount = 0;
        } else if (currentState === "ELEVATED") {
          currentState = "ESCALATED";
          transitionReason = "forced_exploration";
          sameStateCycleCount = 0;
        }
      }

      const nextState = this.determineNextDiscoveryState(
        currentState,
        lowYieldStreak,
        consecutiveZeroYieldCycles,
        repeatSerp,
        finalLeadsCycle.length,
        sameStateCycleCount,
      );

      cycleHistory.push({
        cycle: cycleIndex,
        queryUsed: cycleMeta.queries.join(" | "),
        mutationType: cycleMeta.mutationType,
        serpFingerprintHash: this.hashFingerprint(serpFingerprint),
        yieldCount: finalLeadsCycle.length,
        cycleState: currentState,
        transitionReason: nextState.reason,
        geoLevel,
      });

      console.log(
        `[CYCLE] cycle_id=${cycleIndex} cycle_state=${currentState} transition_reason=${nextState.reason} geo_level=${geoLevel} query_used=${cycleMeta.queryUsed} mutation_type=${cycleMeta.mutationType} serp_fingerprint_hash=${this.hashFingerprint(
          serpFingerprint,
        )} yield_count=${finalLeadsCycle.length} live_search=${cycleLiveSearchResults} fallback=${cycleFallbackResults}`,
      );
      addLog({
        type: cycleLiveSearchResults > 0 ? "DISCOVERY_LIVE_SUCCESS" : "DISCOVERY_LIVE_EMPTY",
        payload: {
          message: `[CYCLE] cycle_id=${cycleIndex} cycle_state=${currentState} transition_reason=${nextState.reason} geo_level=${geoLevel} query_used=${cycleMeta.queryUsed} mutation_type=${cycleMeta.mutationType} serp_fingerprint_hash=${this.hashFingerprint(
            serpFingerprint,
          )} yield_count=${finalLeadsCycle.length} live_search=${cycleLiveSearchResults} fallback=${cycleFallbackResults}`,
          source: cycleLiveSearchResults > 0 ? "LIVE_SERP" : cycleFallbackResults > 0 ? "FALLBACK_CACHE" : "UNKNOWN",
        },
      });

      diversity.recordStrategy(`cycle_${cycleIndex}`);

      if (nextState.nextState !== currentState) {
        currentState = nextState.nextState;
        sameStateCycleCount = 1;
      } else {
        sameStateCycleCount += 1;
      }

      currentGeoLevel = geoLevel;
      transitionReason = nextState.reason;

      // STATE OVERRIDE RULE (CRITICAL): Force correct state based on live results
      let finalStateOverride: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE" = currentState;
      let finalStateReason = transitionReason;
      let discoverySource: string = "UNKNOWN";

      // Calculate fallback dominance percentage
      const totalResults = cycleLiveSearchResults + cycleFallbackResults;
      const fallbackPercent = totalResults > 0 ? (cycleFallbackResults / totalResults) * 100 : 0;

      if (fallbackPercent > 0) {
        consecutiveFallbackDominanceCycles += 1;
      } else {
        consecutiveFallbackDominanceCycles = 0;
      }

      // STATE OVERRIDE RULE: If live results > 0, force LIVE_DISCOVERY_ACTIVE (NORMAL)
      if (cycleLiveSearchResults > 0) {
        console.log(
          `[STATE OVERRIDE] cycle_id=${cycleIndex} live_results=${cycleLiveSearchResults} > 0 → forcing LIVE_DISCOVERY_ACTIVE`,
        );
        addLog({
          type: "DISCOVERY_MODE_UPDATE",
          payload: {
            message: `[STATE OVERRIDE] cycle_id=${cycleIndex} live_results=${cycleLiveSearchResults} > 0 → forcing LIVE_DISCOVERY_ACTIVE`,
            mode: "LIVE",
            source: "LIVE_SERP",
          },
        });
        finalStateOverride = "NORMAL";
        finalStateReason = "live_discovery_active";
        liveSearchFailedAttempts = 0;
        consecutiveZeroLiveSearchCycles = 0;
        
        // SOURCE AUTHORITY RULE: LIVE_SERP when live search produced results
        discoverySource = cycleFallbackResults > 0 ? "MIXED" : "LIVE_SERP";
        
        // Yield Lock Stabilization: Immediately decrease yield lock on successful live cycle
        lowYieldStreak = 0;
      } 
      // STATE OVERRIDE RULE: Fallback only dominant when 2+ consecutive cycles with live_results = 0
      else if (cycleFallbackResults > 0 && consecutiveZeroLiveSearchCycles >= 2) {
        console.log(
          `[STATE OVERRIDE] cycle_id=${cycleIndex} fallback_dominant with ${consecutiveZeroLiveSearchCycles} consecutive zero live cycles → forcing DEGRADED`,
        );
        addLog({
          type: "DISCOVERY_MODE_UPDATE",
          payload: {
            message: `[STATE OVERRIDE] cycle_id=${cycleIndex} fallback_dominant with ${consecutiveZeroLiveSearchCycles} consecutive zero live cycles → forcing DEGRADED`,
            mode: "DEGRADED",
            source: "FALLBACK_CACHE",
          },
        });
        finalStateOverride = "ESCALATED";
        finalStateReason = "fallback_dominant";
        
        // SOURCE AUTHORITY RULE: FALLBACK_CACHE when fallback used exclusively
        discoverySource = "FALLBACK_CACHE";
      }
      // STATE OVERRIDE RULE: 2+ consecutive live failures → FALLBACK_LOCKED
      else if (consecutiveZeroLiveSearchCycles >= 2) {
        console.log(
          `[STATE OVERRIDE] cycle_id=${cycleIndex} ${consecutiveZeroLiveSearchCycles} consecutive live failures → forcing RECOVERY_MODE`,
        );
        addLog({
          type: "DISCOVERY_MODE_UPDATE",
          payload: {
            message: `[STATE OVERRIDE] cycle_id=${cycleIndex} ${consecutiveZeroLiveSearchCycles} consecutive live failures → forcing RECOVERY_MODE`,
            mode: "FALLBACK",
            source: cycleFallbackResults > 0 ? "FALLBACK_CACHE" : "UNKNOWN",
          },
        });
        finalStateOverride = "RECOVERY_MODE";
        finalStateReason = "fallback_locked";
        
        // SOURCE AUTHORITY RULE: Recovery mode sources
        discoverySource = cycleFallbackResults > 0 ? "FALLBACK_CACHE" : "UNKNOWN";
      }
      // Default state assignment
      else {
        discoverySource = cycleLiveSearchResults > 0 ? "LIVE_SERP" : cycleFallbackResults > 0 ? "FALLBACK_CACHE" : "UNKNOWN";
      }

      // RECOVERY CONDITION: If live results > 0 after fallback, transition to RECOVERY for 1 cycle then LIVE_DISCOVERY_ACTIVE
      if (cycleLiveSearchResults > 0 && (currentState === "ESCALATED" || currentState === "RECOVERY_MODE")) {
        console.log(
          `[RECOVERY CONDITION] cycle_id=${cycleIndex} live_results=${cycleLiveSearchResults} after degraded/fallback state → transition to RECOVERY then LIVE_DISCOVERY_ACTIVE`,
        );
        addLog({
          type: "DISCOVERY_MODE_UPDATE",
          payload: {
            message: `[RECOVERY CONDITION] cycle_id=${cycleIndex} live_results=${cycleLiveSearchResults} after degraded/fallback state → transition to RECOVERY then LIVE_DISCOVERY_ACTIVE`,
            mode: currentState === "RECOVERY_MODE" ? "LIVE" : "RECOVERY",
            source: "LIVE_SERP",
          },
        });
        if (currentState === "RECOVERY_MODE") {
          // Recovery complete, return to LIVE_DISCOVERY_ACTIVE
          finalStateOverride = "NORMAL";
          finalStateReason = "recovery_complete";
        } else {
          // Enter recovery mode for 1 cycle
          finalStateOverride = "RECOVERY_MODE";
          finalStateReason = "recovery_trigger";
        }
      }

      // ANTI-STAGNATION RULE: Force exploration if fallback dominance > 80% over 5 cycles
      if (consecutiveFallbackDominanceCycles >= 5 && fallbackPercent > 80) {
        console.log(
          `[ANTI-STAGNATION] cycle_id=${cycleIndex} fallback_dominance=${fallbackPercent.toFixed(1)}% over 5 cycles → forcing fresh exploration`,
        );
        // Force state escalation to trigger fresh exploration
        finalStateOverride = "ELEVATED";
        finalStateReason = "anti_stagnation_force_exploration";
        consecutiveFallbackDominanceCycles = 0;
        
        // Reset fingerprint memory for discovery queries only (not global memory)
        recentFingerprints.length = 0;
        recentQueryShapeHistory.length = 0;
      }

      // Apply state override
      if (finalStateOverride !== currentState) {
        console.log(
          `[STATE CORRECTION] cycle_id=${cycleIndex} ${currentState} → ${finalStateOverride} (${finalStateReason})`,
        );
        currentState = finalStateOverride;
        transitionReason = finalStateReason;
        sameStateCycleCount = 0;
      }

      // SOURCE AUTHORITY RULE: Ensure discovery source is never "Unknown" unless truly no results
      if (totalResults === 0) {
        discoverySource = "UNKNOWN";
      }

      console.log(
        `[CYCLE COMPLETE] cycle_id=${cycleIndex} final_state=${currentState} discovery_source=${discoverySource} live_search=${cycleLiveSearchResults} fallback=${cycleFallbackResults} fallback_percent=${fallbackPercent.toFixed(1)}%`,
      );
      addLog({
        type: "DISCOVERY_SOURCE_UPDATE",
        payload: {
          message: `[CYCLE COMPLETE] cycle_id=${cycleIndex} final_state=${currentState} discovery_source=${discoverySource} live_search=${cycleLiveSearchResults} fallback=${cycleFallbackResults} fallback_percent=${fallbackPercent.toFixed(1)}%`,
          source: discoverySource,
        },
      });

      cycleIndex += 1;
    }

    const finalLeads = Array.from(accumulatedLeads.values());

    // Memory Isolation Rule: Re-enable cache after discovery phase
    this.enableCacheUsage();

    // STATE MACHINE CORRECTION SUMMARY
    const totalDiscovered = liveSearchResults + fallbackResults;
    const liveSearchPercent = totalDiscovered > 0 ? (liveSearchResults / totalDiscovered * 100) : 0;
    const fallbackPercent = totalDiscovered > 0 ? (fallbackResults / totalDiscovered * 100) : 0;

    // Determine final discovery mode based on state machine
    const finalDiscoveryMode = currentState === "NORMAL" ? "LIVE_DISCOVERY_ACTIVE" 
                           : currentState === "ESCALATED" ? "DEGRADED"
                           : currentState === "RECOVERY_MODE" ? "RECOVERY"
                           : "UNKNOWN";

    console.log(
      `[DISCOVERY SUMMARY] total_leads=${finalLeads.length} final_state=${finalDiscoveryMode} live_search=${liveSearchResults} fallback=${fallbackResults} live_search_percent=${liveSearchPercent.toFixed(1)}% fallback_percent=${fallbackPercent.toFixed(1)}% consecutive_zero_live=${consecutiveZeroLiveSearchCycles}`,
    );
    addLog({
      type: liveSearchResults > 0 ? "DISCOVERY_LIVE_SUCCESS" : "DISCOVERY_LIVE_EMPTY",
      payload: {
        message: `[DISCOVERY SUMMARY] total_leads=${finalLeads.length} final_state=${finalDiscoveryMode} live_search=${liveSearchResults} fallback=${fallbackResults} live_search_percent=${liveSearchPercent.toFixed(1)}% fallback_percent=${fallbackPercent.toFixed(1)}% consecutive_zero_live=${consecutiveZeroLiveSearchCycles}`,
        mode: finalDiscoveryMode,
        source: liveSearchResults > 0 ? "LIVE_SERP" : fallbackResults > 0 ? "FALLBACK_CACHE" : "UNKNOWN",
      },
    });

    // SOURCE AUTHORITY: Ensure final summary includes proper source attribution
    const finalSourceAttribution = liveSearchPercent > 0 ? "LIVE_SERP" : fallbackPercent > 0 ? "FALLBACK_CACHE" : "UNKNOWN";
    console.log(
      `[SOURCE ATTRIBUTION] final_source=${finalSourceAttribution} total_discovered=${totalDiscovered} state_persistent=${finalDiscoveryMode}`,
    );
    addLog({
      type: "DISCOVERY_SOURCE_UPDATE",
      payload: {
        message: `[SOURCE ATTRIBUTION] final_source=${finalSourceAttribution} total_discovered=${totalDiscovered} state_persistent=${finalDiscoveryMode}`,
        source: finalSourceAttribution,
      },
    });

    // Attach cycle metadata to returned array (runtime-only, TypeScript-safe via cast)
    (finalLeads as any)._multiCycleMeta = {
      totalUniqueLeads: finalLeads.length,
      cycleHistory,
      targetLeads,
      maxCycles,
      liveSearchResults,
      fallbackResults,
      liveSearchPercent: totalDiscovered > 0 ? (liveSearchResults / totalDiscovered * 100) : 0,
      finalDiscoveryMode: currentState === "NORMAL" ? "LIVE_DISCOVERY_ACTIVE" 
                         : currentState === "ESCALATED" ? "DEGRADED" 
                         : currentState === "RECOVERY_MODE" ? "RECOVERY"
                         : "UNKNOWN",
      consecutiveZeroLiveSearchCycles,
      fallbackDominanceScore: totalDiscovered > 0 ? (fallbackResults / totalDiscovered) : 0,
    };

    console.log(`[MULTI-CYCLE] Harvest complete: totalUniqueLeads=${finalLeads.length}, cycles=${cycleHistory.length}`);

    // STAGE B: Strict validation (send mode) after enrichment
    const stageBResults = await Promise.all(finalLeads.map(async (lead) => {
      const contactDiscovery = await discoverContact(lead.website).catch(() => null);
      const localSmbValidation = await this.validateLocalSmbSignals(
        lead,
        query,
        location,
        targetCountry,
        contactDiscovery,
      );
      const gate = validateLeadValidationGate({
        websiteUrl: lead.website,
        name: lead.name,
        industry: query,
        email: contactDiscovery?.email,
        phone: lead.phone,
        contactPageUrl: contactDiscovery?.contactPageUrl,
        gateMode: "send",
        requireContact: true,
      });
      return {
        lead,
        valid: gate.valid && localSmbValidation.valid,
        reason: gate.valid ? localSmbValidation.reason : gate.reason,
      };
    }));

    const validated = stageBResults.filter((r) => r.valid).map((r) => r.lead);
    const rejectedReasons: Record<string, number> = {};
    stageBResults.forEach((r) => {
      if (!r.valid) rejectedReasons[r.reason] = (rejectedReasons[r.reason] ?? 0) + 1;
    });

    console.log(
      `[STAGE B] Stage A candidates: ${finalLeads.length}, Stage B validated: ${validated.length}`,
    );
    if (Object.keys(rejectedReasons).length > 0) {
      const breakdown = Object.entries(rejectedReasons)
        .map(([k, v]) => `${k}(${v})`)
        .join(", ");
      console.log(`[STAGE B] Rejection breakdown: ${breakdown}`);
    }

    // Strict mode: if no fully validated leads exist, do not broaden with unrelated recovery.
    if (validated.length === 0) {
      console.log(`[RECOVERY] No fully validated local SMB leads available after strict gate — terminating cycle`);
      return [];
    }

    return validated.slice(0, TARGET_CYCLE_DOMAINS);
  }

  /** Run additional SERP queries only (used by global yield lock pass). */
  async searchWithQueriesOnly(
    query: string,
    location: string | undefined,
    queries: readonly string[],
    abortSignal?: AbortSignal,
    diversity?: CycleDiversityTracker,
    context: LeadSearchContext = {},
    strategy = "global_pass",
  ): Promise<BusinessListing[]> {
    if (abortSignal?.aborted) return [];

    const usedQueries = new Set<string>();
    const rawResults: SerpResult[] = [];

    for (const searchQuery of queries) {
      if (abortSignal?.aborted) break;
      const normalizedQuery = searchQuery.trim().toLowerCase();
      if (!normalizedQuery || usedQueries.has(normalizedQuery)) continue;

      if (this.isQueryShapeExhausted(searchQuery)) {
        console.log(`[QUERY HEALTH] Skipping exhausted query shape — ${getQueryStructureFingerprint(searchQuery)}`);
        continue;
      }

      if (diversity?.shouldSkipQuery(searchQuery)) continue;

      usedQueries.add(normalizedQuery);
      diversity?.recordQueryAttempt(searchQuery);

      try {
        const parsed = await this.searchWeb(searchQuery, abortSignal);
        const filtered = this.filterAndDeduplicateSerpResults(parsed).map((row) => ({
          ...row,
          sourceQuery: searchQuery,
          sourceStrategy: strategy,
        }));
        this.recordQueryShapeOutcome(searchQuery, parsed.length, filtered.length);
        rawResults.push(...filtered);
        await new Promise((resolve) => setTimeout(resolve, 700));
      } catch {
        // rejection signal — continue with next query
      }
    }

    diversity?.recordStrategy(strategy);
    const targetCountry = context.country ?? "US";

    try {
      return this.processRawResults(rawResults, query, location, diversity, targetCountry);
    } catch (error: any) {
      console.log(
        `[SEARCH] searchWithQueriesOnly failed for strategy=${strategy} query="${query}" location="${location ?? "anywhere"}": ${error?.message || error}`,
      );
      return [];
    }
  }

  getQueriesForStrategy(
    strategy: ExpansionStrategy,
    query: string,
    location: string | undefined,
    context: LeadSearchContext,
    round: number,
  ): string[] {
    const base = query.trim();
    const geo = this.formatCampaignGeo(location, context);
    const activeCity = this.resolveActiveUSCity(location, context, false);
    const finalizeStrategyQueries = (rawQueries: readonly string[]) => {
      const intents = this.getIndustryIntentPhrases(base);
      const usedStructures = new Set<string>();

      return [...new Set(rawQueries.map((rawQuery) => rawQuery.trim()).filter(Boolean))]
        .map((rawQuery, index) => {
          const originalStructure = `strategy_${strategy}_${index + 1}`;
          const originalGate = this.enforceUSQueryGate(rawQuery, base, activeCity, base, originalStructure);

          if (
            originalGate.structure === originalStructure &&
            this.queryPassesUSGate(originalGate.query, originalGate.intent, activeCity)
          ) {
            addLog(`[US-GATE] Strategy query validated: ${originalGate.query}`);
            return originalGate.query;
          }

          const randomIntent = intents[Math.floor(Math.random() * Math.max(intents.length, 1))] ?? base;
          const randomStructure =
            this.drawQueryStructure(usedStructures) ??
            this.drawQueryStructure(new Set<string>()) ??
            "{intent} in {city} {state} United States";
          usedStructures.add(randomStructure);
          const rebuiltQuery = this.buildStructuredQuery(randomIntent, randomStructure, activeCity);
          addLog(`[US-GATE] Strategy query failed validation - rebuilt: ${rebuiltQuery}`);

          const rebuiltGate = this.enforceUSQueryGate(
            rebuiltQuery,
            base,
            activeCity,
            randomIntent,
            randomStructure,
          );

          if (!this.queryPassesUSGate(rebuiltGate.query, rebuiltGate.intent, activeCity)) {
            addLog(`[US-GATE] Strategy query failed validation after rebuild - dropped: ${rebuiltGate.query}`);
            return "";
          }

          addLog(`[US-GATE] Strategy query validated: ${rebuiltGate.query}`);
          return rebuiltGate.query;
        })
        .filter(Boolean);
    };

    switch (strategy) {
      case "query_mutation":
        return finalizeStrategyQueries(this.evolveSearchQueries(query, location, round, context));

      case "intent_shift":
        const prefixes = this.getIndustryPrefixes(base);
        const subtypes = this.getIndustrySubtypes(base);
       return finalizeStrategyQueries([
  `${base} in ${geo}`.trim(),
  `${base} near ${geo}`.trim(),
  `${base} company ${geo}`.trim(),
  `${base} business ${geo}`.trim(),
  `${base} services ${geo}`.trim(),
  `${base} contractor ${geo}`.trim(),
  `${base} local business ${geo}`.trim(),
  `${base} small business ${geo}`.trim(),

  ...prefixes.map(
    (prefix) => `${prefix} ${base} company ${geo}`.trim(),
  ),

  ...subtypes.map(
    (subtype) => `${subtype} services ${geo}`.trim(),
  ),
].filter(Boolean));

      default:
        return [];
    }
  }

  private processRawResults(
    rawResults: SerpResult[],
    query: string,
    location: string | undefined,
    diversity: CycleDiversityTracker | undefined,
    targetCountry: string = "US",
    options: { allowDirectoryFallback?: boolean; allowPartialBusinessFallback?: boolean } = {},
  ): BusinessListing[] {
    const discoveryCount = rawResults.length;
    const extractedLeads = this.extractEntities(rawResults, query, location, diversity, targetCountry, options);
    const geoAdjustedLeads = this.applyGeoPenalties(extractedLeads, targetCountry);
    const scoredLeads = this.scoreLeads(geoAdjustedLeads, targetCountry);
    const finalLeads = this.pickFinalLeads(scoredLeads);

    console.log(
      `[PIPELINE SUMMARY] discovered=${discoveryCount}, after_geo=${geoAdjustedLeads.length}, after_scoring=${scoredLeads.length}, final_output=${finalLeads.length}`,
    );

    return finalLeads;
  }

  private applyGeoPenalties(
    leads: BusinessListing[],
    targetCountry: string,
  ): BusinessListing[] {
    return leads.map((lead) => {
      const match = lead.countryHint ? countriesMatch(targetCountry, lead.countryHint) : true;
      const isForeign = !match && !!lead.countryHint;
      const geoPenalty = isForeign ? -40 : 0;
      if (isForeign) {
        console.log(
          `[GEO] Applying geo_penalty=${geoPenalty} for ${lead.website} (detected=${lead.countryHint || "unknown"}, target=${targetCountry})`,
        );
      }
      return { ...lead, geoPenalty, countryHint: lead.countryHint };
    });
  }

  private pickFinalLeads(scoredLeads: BusinessListing[]): BusinessListing[] {
    if (scoredLeads.length === 0) {
      console.log(`[FILTER] No leads to pick - returning empty set`);
      return [];
    }

    // DISCOVERY MODE: Lower thresholds to ensure sufficient yield
    // Sort by score descending
    const sorted = [...scoredLeads].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    // Try score > 30 first (best quality)
    let finalLeads = sorted.filter((lead) => (lead.score ?? 0) > 30);
    if (finalLeads.length >= 3) {
      console.log(`[FILTER] Selected ${finalLeads.length} leads (score > 30)`);
      return finalLeads;
    }

    // Fallback: score > 15 (broader net)
    finalLeads = sorted.filter((lead) => (lead.score ?? 0) > 15);
    if (finalLeads.length >= 3) {
      console.log(`[FILTER] Relaxed to ${finalLeads.length} leads (score > 15)`);
      return finalLeads;
    }

    // Last resort: accept enough candidates to keep lead flow alive
    if (sorted.length >= 5) {
      console.log(
        `[FILTER] Accepting top 5 of ${sorted.length} Stage A validated lead(s) (fallback minimum)`,
      );
      return sorted.slice(0, 5);
    }

    if (sorted.length > 0) {
      console.log(
        `[FILTER] Accepting all ${sorted.length} Stage A validated lead(s) (yield lock active)`,
      );
      return sorted;
    }

    console.log(`[FILTER] Final leads: 0 (no candidates passed any threshold)`);
    return [];
  }

  private extractEntities(
    rawResults: SerpResult[],
    query: string,
    location: string | undefined,
    diversity: CycleDiversityTracker | undefined,
    targetCountry: string,
    options: { allowDirectoryFallback?: boolean; allowPartialBusinessFallback?: boolean } = {},
  ): BusinessListing[] {
    const extracted: BusinessListing[] = [];
    const seenDomains = new Set<string>();
    const rejectionReasons: Record<string, number> = {};
    let degradedAcceptCount = 0;
    let strictAcceptCount = 0;

    for (const item of rawResults) {
      const itemStart = Date.now();
      try {
        const rawWebsite = item.website || item.url;
        const rawName = item.name || this.hostnameLabel(rawWebsite);
        const rootWebsite = this.normalizeToBusinessRoot(rawWebsite);

        if (!rootWebsite) {
          rejectionReasons["invalid_url"] = (rejectionReasons["invalid_url"] ?? 0) + 1;
          continue;
        }

        const rawHostname = new URL(rootWebsite).hostname.toLowerCase().replace(/^www\./, "");
        if (isCategoricallyRejectedDomain(rawHostname, targetCountry, [rawName, item.category, item.url, item.address].filter(Boolean).join(" "))) {
          rejectionReasons["entry_domain_rejected"] = (rejectionReasons["entry_domain_rejected"] ?? 0) + 1;
          continue;
        }

        if (this.isHardRejectedDomain(rootWebsite)) {
          rejectionReasons["hard_domain_blocklist"] = (rejectionReasons["hard_domain_blocklist"] ?? 0) + 1;
          continue;
        }

        if (this.isNonCommercialDomain(rootWebsite)) {
          rejectionReasons["non_commercial_domain"] = (rejectionReasons["non_commercial_domain"] ?? 0) + 1;
          continue;
        }

        const isDirectory =
          this.isDirectorySource(rootWebsite) || this.isStrictDirectorySource(rootWebsite);

        let stageBValidation = null as ReturnType<typeof validateLeadValidationGate> | null;
        if (isDirectory && options.allowDirectoryFallback) {
          stageBValidation = {
            valid: true,
            reason: "directory_listing_fallback",
            normalizedUrl: rootWebsite,
            hostname: new URL(rootWebsite).hostname,
          } as any;
        } else {
         stageBValidation = validateLeadValidationGate({
  websiteUrl: rootWebsite,
  name: rawName,
  industry: query,
  gateMode: "discovery",
  requireContact: false,
}); 
        }

        const finalUrl = stageBValidation?.normalizedUrl ?? rootWebsite;
        const domain = stageBValidation?.hostname ?? this.extractDomain(finalUrl);
        const stageBValid = Boolean(stageBValidation?.valid && finalUrl && domain);
        const stageBReason = stageBValidation?.reason ?? "stageB_failed";

        const allowDegradedAcceptance = !stageBValid &&
          this.canAcceptDegradedLead(rawWebsite, rawName, item, query, isDirectory, stageBValidation, options);

        if (!stageBValid && !allowDegradedAcceptance) {
          rejectionReasons[stageBReason] = (rejectionReasons[stageBReason] ?? 0) + 1;
          continue;
        }

        if (!domain) {
          rejectionReasons["invalid_domain"] = (rejectionReasons["invalid_domain"] ?? 0) + 1;
          continue;
        }

        const intentText = [rawName, item.category, item.url, item.address].filter(Boolean).join(" ");
        const intentMatch = this.hasTargetIndustrySignal(intentText, query);
        if (!intentMatch) {
          rejectionReasons["industry_intent"] = (rejectionReasons["industry_intent"] ?? 0) + 1;
          console.log(
            `[EXTRACTION] intent mismatch: ${finalUrl} (${stageBReason})`,
          );
        }

        const locationMatch = this.matchesNewYorkLocation(
          item,
          finalUrl,
          rawName,
          item.address,
          location,
          targetCountry,
        );
        if (!locationMatch) {
          rejectionReasons["location_signal"] = (rejectionReasons["location_signal"] ?? 0) + 1;
          console.log(
            `[EXTRACTION] location mismatch: ${finalUrl} (${stageBReason})`,
          );
        }

        const rootDomain = getRootDomainFromHostname(domain);
        const strategy = item.sourceStrategy ?? "unknown";
        const serpCluster = buildSerpClusterKey(
          strategy,
          item.sourceQuery ?? query,
        );
        const detectedCountry = getCountryFromDomain(domain);

        if (detectedCountry) {
          console.log(
            `[GEO] extracted lead.country=${detectedCountry} domain=${domain} target=${targetCountry}`,
          );
        } else {
          console.log(`[GEO] extracted lead.country=unknown domain=${domain}`);
        }

        if (
          diversity &&
          !diversity.canAcceptDomain({
            hostname: domain,
            rootDomain,
            industry: query,
            serpCluster,
            strategy,
          })
        ) {
          rejectionReasons["diversity_filter"] = (rejectionReasons["diversity_filter"] ?? 0) + 1;
          continue;
        }

        if (seenDomains.has(domain)) {
          rejectionReasons["duplicate_domain"] = (rejectionReasons["duplicate_domain"] ?? 0) + 1;
          continue;
        }

        seenDomains.add(domain);
        diversity?.acceptDomain({
          hostname: domain,
          rootDomain,
          industry: query,
          serpCluster,
          strategy,
        });

        const lead: BusinessListing = {
          name: this.cleanBusinessName(rawName, domain),
          website: finalUrl,
          address: item.address || location || "Unknown",
          category: this.categorizeBusiness(query, item.name || ""),
          phone: item.phone || undefined,
          source: this.name,
          countryHint: detectedCountry ?? undefined,
        };

       
if (!stageBValid) {
  console.log(
    `[DISCOVERY] RAW_LEAD_ACCEPTED: ${finalUrl} (${stageBReason})`,
  );

  (lead as any).rawLead = true;
  (lead as any).validationStatus = "pending";

  degradedAcceptCount += 1;
} else {
  strictAcceptCount += 1;
  (lead as any).validationStatus = "validated";
}

extracted.push(lead);

      } catch (error: any) {
        rejectionReasons["extraction_error"] = (rejectionReasons["extraction_error"] ?? 0) + 1;
        console.log(`[EXTRACTION] item failure: ${error?.message || error}`);
      }
    }

    const totalRejected = Object.values(rejectionReasons).reduce((a, b) => a + b, 0);
    const durationMs = 0; // no aggregate timing tracked here
    if (totalRejected > 0) {
      const rejectionBreakdown = Object.entries(rejectionReasons)
        .map(([reason, count]) => `${reason}(${count})`)
        .join(", ");
      console.log(
        `[EXTRACTION] ${extracted.length} accepted (${strictAcceptCount} strict, ${degradedAcceptCount} degraded), ${totalRejected} rejected [${rejectionBreakdown}]`,
      );
    } else if (extracted.length > 0) {
      console.log(
        `[EXTRACTION] ${extracted.length} accepted (${strictAcceptCount} strict, ${degradedAcceptCount} degraded), 0 rejected`,
      );
    }

    return extracted;
  }

  private canAcceptDegradedLead(
    rootWebsite: string,
    rawName: string,
    item: SerpResult,
    query: string,
    isDirectory: boolean,
    stageBValidation: ReturnType<typeof validateLeadValidationGate> | null,
    options: { allowDirectoryFallback?: boolean; allowPartialBusinessFallback?: boolean },
  ): boolean {
    if (options.allowDirectoryFallback) {
      return true;
    }

    if (isDirectory) {
      return false;
    }

    if (this.isNonCommercialDomain(rootWebsite)) {
      return false;
    }

    const businessIntent = this.hasCommercialBusinessIntent(rawName, item.category, query);
    if (!businessIntent) {
      return false;
    }

    const stageBReason = stageBValidation?.reason?.toLowerCase() ?? "";
    const contactFailure = [
      "contact",
      "email",
      "business email",
      "contact page",
      "direct business contact capability",
    ].some((signal) => stageBReason.includes(signal));

    const nonCommercialFailure = [
      "directory",
      "aggregator",
      "listing platform",
      "non-business",
      "utility host",
      "recognizable real commercial entity",
      "product or service offering",
      "news",
      "article",
      "dictionary",
      "encyclopedia",
      "knowledge-base",
      "government",
      "marketplace",
    ].some((signal) => stageBReason.includes(signal));

    if (nonCommercialFailure) {
      return false;
    }

    if (contactFailure) {
      return true;
    }

    return false;
  }

  private async validateLocalSmbSignals(
    lead: BusinessListing,
    query: string,
    location: string | undefined,
    targetCountry: string,
    contactDiscovery: Awaited<ReturnType<typeof discoverContact>> | null,
  ): Promise<{ valid: boolean; reason: string }> {
    if (this.isHardRejectedDomain(lead.website)) {
      return { valid: false, reason: "Hard rejected domain" };
    }

    const localPages = await this.fetchLocalSignalPages(
      lead.website,
      contactDiscovery?.contactPageUrl,
    );
    const localText = [
      lead.name,
      lead.address,
      lead.category,
      lead.phone,
      ...localPages.map((page) => page.text),
    ].filter(Boolean).join(" ").toLowerCase();
    const hasLocation = this.hasTargetLocationSignal(localText, location, targetCountry);
    const hasIndustry = this.hasTargetIndustrySignal(localText, query);
    const hasConfirmedEmail = Boolean(contactDiscovery?.email);
    const hasPhone = hasConfirmedEmail || Boolean(lead.phone?.trim()) || this.hasLocalPhoneSignal(localText, targetCountry);
    const hasContactPage = Boolean(contactDiscovery?.contactPageFound || contactDiscovery?.contactPageUrl) ||
      localPages.some((page) => page.url.toLowerCase().includes("contact"));
    const hasAboutPage = localPages.some((page) => page.url.toLowerCase().includes("about"));

    if (!hasLocation) {
      return { valid: false, reason: "Missing target local signal" };
    }

    if (!hasIndustry) {
      return { valid: false, reason: "Missing target industry signal" };
    }

    if (!hasPhone) {
      return { valid: false, reason: "Missing local phone signal" };
    }

    if (!hasContactPage) {
      return { valid: false, reason: "Missing contact page signal" };
    }

    if (!hasAboutPage) {
      return { valid: false, reason: "Missing about page signal" };
    }

    return { valid: true, reason: "Strong local SMB signals found" };
  }

  private async fetchLocalSignalPages(
    website: string,
    contactPageUrl?: string | null,
  ): Promise<Array<{ url: string; text: string }>> {
    const pages: Array<{ url: string; text: string }> = [];

    try {
      const origin = new URL(website).origin;
      const pageUrls = [
        website,
        contactPageUrl,
        `${origin}/contact`,
        `${origin}/contact-us`,
        `${origin}/about`,
        `${origin}/about-us`,
        `${origin}/locations`,
      ].filter((url): url is string => Boolean(url));

      for (const pageUrl of [...new Set(pageUrls)]) {
        try {
          const response = await fetch(pageUrl, {
            headers: this.getRotatedHeaders(),
            signal: AbortSignal.timeout(6_000),
          });

          if (!response.ok) {
            continue;
          }

          const html = await response.text();
          pages.push({
            url: pageUrl,
            text: this.stripHtml(html).slice(0, 50_000),
          });
        } catch {
          continue;
        }
      }
    } catch {
      return pages;
    }

    return pages;
  }

  private hasTargetLocationSignal(text: string, location: string | undefined, targetCountry: string): boolean {
    const tokens = this.getLocationTokens(location, targetCountry);
    return tokens.some((token) => new RegExp(`\\b${this.escapeRegExp(token)}\\b`, "i").test(text));
  }

  private getLocationTokens(location: string | undefined, targetCountry: string): string[] {
    const normalizedLocation = (location ?? "").toLowerCase().replace(/[,]+/g, " ").trim();
    const countryAliases = COUNTRY_NAME_ALIASES[normalizeCountryToken(targetCountry)] ?? [targetCountry.toLowerCase()];
    const cityPart = countryAliases.reduce(
      (value, alias) => value.replace(new RegExp(`\\b${this.escapeRegExp(alias)}\\b`, "gi"), " "),
      normalizedLocation,
    ).replace(/\s+/g, " ").trim();
    const tokens = cityPart.split(/\s+/).filter((token) => token.length > 2);
    const multiWordInitials = cityPart
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => word[0])
      .join("");

    if (cityPart) {
      tokens.push(cityPart);
    }

    if (multiWordInitials.length >= 2) {
      tokens.push(multiWordInitials);
    }

    if (tokens.length === 0) {
      tokens.push(...countryAliases);
    }

    return [...new Set(tokens.filter(Boolean))];
  }

  private hasTargetIndustrySignal(text: string, industry: string): boolean {
    const signals = this.getIndustrySignals(industry);
    const domainPattern = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.[a-z.]{2,}\b/gi;
    const domainText = (text.match(domainPattern) ?? [])
      .map((domain) => domain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(".")[0].replace(/-/g, " "))
      .join(" ");
    const candidateWords = text.toLowerCase().replace(domainPattern, " ").match(/\b[a-z]{4,}\b/g) ?? [];
    return signals.some((signal) => new RegExp(`\\b${this.escapeRegExp(signal)}\\b`, "i").test(text)) ||
      signals.some((signal) => signal.length > 3 && domainText.includes(signal.toLowerCase())) ||
      candidateWords.some((word) => /(?:erie|eria|ery|house|works|shop|clinic|studio)$/.test(word) && domainText.includes(word));
  }

  private getIndustrySignals(industry: string): string[] {
    const normalized = industry.toLowerCase();

    if (/\b(restaurant|cafe|dining|food)\b/.test(normalized)) {
      return ["restaurant", "cafe", "dining", "food", "menu", "kitchen", "bistro", "pizzeria"];
    }

    if (/\b(hvac|electrical|electrician|roofing|roofer)\b/.test(normalized)) {
      return [normalized, "licensed", "repair", "service", "contractor"];
    }

    if (/\b(law|legal|attorney)\b/.test(normalized)) {
      return ["law", "legal", "attorney", "practice", "office"];
    }

    return [normalized, ...this.getIndustrySubtypes(industry).map((subtype) => subtype.toLowerCase())];
  }

  private hasLocalPhoneSignal(text: string, targetCountry: string): boolean {
    if (countriesMatch(targetCountry, "United States")) {
      return /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/.test(text);
    }

    return /\+?\d[\d\s().-]{7,}\d/.test(text);
  }

  private escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  private hasCommercialBusinessIntent(name: string, category: string, query: string): boolean {
    const normalized = [name, category, query].filter(Boolean).join(" ").toLowerCase();
    if (this.hasBusinessSignals(name, category)) {
      return true;
    }
    return this.getIndustrySignals(query).some((signal) => normalized.includes(signal)) ||
      /\b(repair|service|contractor|company|business|inc|llc|corp|ltd|enterprise|restaurant|cafe|office|practice)\b/.test(
        normalized,
      );
  }

  private isClearlyNonBusinessDomain(hostname: string): boolean {
  const h = hostname.toLowerCase();

  const NON_BUSINESS_PATTERNS = [
    "wikipedia",
    "dictionary",
    "news",
    "blog",
    "youtube",
    "reddit",
    "medium",
    "facebook",
    "instagram",
    "linkedin",
    "yelp",
    "tripadvisor",
    "yellowpages",
    "apkpure",
    "appstore"
  ];

  return NON_BUSINESS_PATTERNS.some(p => h.includes(p));
}

  private isNonCommercialDomain(url: string): boolean {
    try {
      const hostname = new URL(url).hostname.toLowerCase();
      const nonCommercial = [
        ".gov",
        ".mil",
        "wikipedia.org",
        "wiktionary.org",
        "dictionary.com",
        "merriam-webster.com",
        "britannica.com",
        "imdb.com",
        "rottentomatoes.com",
        "cnn.com",
        "bbc.com",
        "nytimes.com",
        "amazon.com",
        "ebay.com",
        "etsy.com",
        "walmart.com",
        "target.com",
        "tripadvisor.com",
        "trustpilot.com",
      ];
      return nonCommercial.some((domain) => hostname.includes(domain));
    } catch {
      return false;
    }
  }

  private cleanBusinessName(name: string, hostname: string): string {
    const trimmed = name.trim();
    if (!trimmed || trimmed.includes("http") || trimmed.includes("›")) {
      return hostname.replace(/^www\./, "").split(".")[0] || "Business";
    }
    return trimmed;
  }

  private normalizeToBusinessRoot(value: string | null | undefined): string | null {
  if (!value) return null;

  const normalized = this.normalizeSerpUrl(value);
  if (!normalized || this.isSerpNoiseUrl(normalized)) return null;

  try {
   const parsed = new URL(normalized);
const hostname = parsed.hostname.toLowerCase();

if (this.isClearlyNonBusinessDomain(hostname)) {
  return null;
}
    // 🧠 NEW: semantic non-business gate (CRITICAL FIX)
    const isNonBusiness =
      hostname.includes("wikipedia") ||
      hostname.includes("dictionary") ||
      hostname.includes("news") ||
      hostname.includes("blog") ||
      hostname.includes("youtube") ||
      hostname.includes("reddit") ||
      hostname.includes("medium") ||
      hostname.includes("facebook") ||
      hostname.includes("linkedin");

    if (isNonBusiness) return null;

    return `${parsed.protocol}//${parsed.hostname}/`;
  } catch {
    return null;
  }
}



  private isSerpNoiseUrl(value: string): boolean {
    try {
      const parsed = new URL(value);
      const hostname = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();
      const fullPath = `${hostname}${pathname}`;

      if (this.isSearchInfrastructureHost(hostname)) return true;

      if (SERP_NOISE_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))) {
        return true;
      }

      if (SERP_NOISE_PATH_MARKERS.some((marker) => fullPath.includes(marker))) {
        return true;
      }

      if (SERP_ASSET_EXTENSIONS.some((ext) => pathname.endsWith(ext))) {
        return true;
      }

      const segments = pathname.split("/").filter(Boolean);
      if (segments.length > 2) {
        return true;
      }

      return false;
    } catch {
      return true;
    }
  }
  
  private scoreLeads(leads: BusinessListing[], targetCountry: string): BusinessListing[] {
    const scored = leads.map(lead => {
      let score = 50; // Base score for passing Stage A validation
      
      // Quality boosters
      if (lead.website && lead.website.length > 0) {
        score += 15; // Not double-counting since we already validated URL
      }
      
      if (lead.name && lead.name.length > 2) {
        score += 15; // Named entity is better than hostname only
      }
      
      // Category signals
      if (lead.category && lead.category !== 'business' && lead.category.length > 0) {
        score += 10; // Specific category better than generic
      }
      
      // Business signal detection
      if (this.hasBusinessSignals(lead.name, lead.category)) {
        score += 15;
      }

      // Contact availability (when known)
      if (lead.phone && lead.phone.length > 0) {
        score += 10;
      }

      // Quality penalties (strict for directories only)
      if (this.isStrictDirectorySource(lead.website)) {
        score -= 40; // Allow through but deprioritize
      }

      if (typeof lead.geoPenalty === "number") {
        score += lead.geoPenalty;
      }

      // Cap score at 100
      score = Math.min(100, Math.max(0, score));
      
      return { ...lead, score };
    });
    
    // Log scoring breakdown
    const tiers = {
      excellent: scored.filter(l => l.score > 70).length,
      good: scored.filter(l => l.score > 50 && l.score <= 70).length,
      fair: scored.filter(l => l.score > 30 && l.score <= 50).length,
      low: scored.filter(l => l.score <= 30).length,
    };
    
    console.log(
      `[SCORING] Excellent (>70): ${tiers.excellent}, Good (50-70): ${tiers.good}, Fair (30-50): ${tiers.fair}, Low (≤30): ${tiers.low} | target=${targetCountry}`,
    );
    
    return scored;
  }

  private isStrictDirectorySource(url: string): boolean {
    try {
      const domain = new URL(url).hostname.toLowerCase();
      const strictDirectories = [
        'yellowpages.com',
        'yelp.com',
        'angi.com',
        'angieslist.com',
        'homeadvisor.com',
        'realtor.com',
        'zillow.com',
        'thumbtack.com',
        'houzz.com',
        'trustpilot.com',
        'superpages.com',
        'whitepages.com',
      ];
      return strictDirectories.some(d => domain.includes(d));
    } catch {
      return false;
    }
  }
  
  private extractNameFromSnippet(snippet: string): string {
    if (!snippet) return 'Unknown Business';
    const words = snippet.split(' ').slice(0, 3);
    return words.join(' ') || 'Unknown Business';
  }
  
  private extractPhoneFromSnippet(snippet: string): string | undefined {
    if (!snippet) return undefined;
    const phoneMatch = snippet.match(/(\+?1?[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})/);
    return phoneMatch ? phoneMatch[1] : undefined;
  }
  
  private isDirectorySource(url: string): boolean {
    const domain = new URL(url).hostname.toLowerCase();
    const directoryDomains = [
      'yelp.com',
      'yellowpages.com',
      'angieslist.com',
      'houzz.com',
      'thumbtack.com',
      'trulia.com',
      'zillow.com',
      'superpages.com',
      'whitepages.com',
      'trustpilot.com',
      'angie.com',
      'homeadvisor.com',
      'bloomberg.com',
    ];
    return directoryDomains.some(d => domain.includes(d));
  }

  private matchesNewYorkLocation(
    item: SerpResult,
    url: string,
    name: string,
    address?: string,
    location?: string,
    targetCountry = "US",
  ): boolean {
    try {
      const hostname = new URL(url).hostname.toLowerCase();
      if (!validateLocationMatch(hostname, targetCountry)) {
        return false;
      }
    } catch {
      return false;
    }

    const localText = [name, item.category, item.url, address]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (this.hasTargetLocationSignal(localText, location, targetCountry)) {
      return true;
    }

    // Do not reject purely because geo metadata is absent.
    return !address || !address.trim();
  }

  private hasBusinessSignals(name: string, category: string): boolean {
    const businessKeywords = ['inc', 'llc', 'company', 'services', 'business', 'corp', 'group', 'ltd', 'enterprise'];
    const nameLower = name.toLowerCase();
    const categoryLower = category.toLowerCase();
    return businessKeywords.some(kw => nameLower.includes(kw) || categoryLower.includes(kw));
  }

  private getIndustryPrefixes(industry: string): string[] {
  const normalized = industry.toLowerCase();

  if (/\b(plumbing|plumber|hvac|electrical|electrician|roofing|roofer)\b/.test(normalized)) {
    return [
      "licensed",
      "insured",
      "contractor",
      "repair",
    ];
  }

  if (/\b(restaurant|cafe|dining|food)\b/.test(normalized)) {
    return [
      "restaurant",
      "kitchen",
      "bar and grill",
      "family restaurant",
    ];
  }

  if (/\b(law|legal|attorney)\b/.test(normalized)) {
    return [
      "law firm",
      "legal office",
      "attorney office",
      "legal services",
    ];
  }

  return [
    "company",
    "services",
    "contractor",
    "business",
  ];
}

  private getIndustrySubtypes(industry: string): string[] {
    const normalized = industry.toLowerCase();
    const configuredSynonyms = Object.entries(INDUSTRY_SYNONYMS)
      .find(([key]) => normalized.includes(key) || key.includes(normalized))?.[1] ?? [];
    let subtypes: string[];

    if (/\b(restaurant|cafe|dining|food)\b/.test(normalized)) {
      subtypes = ["cafe", "bistro", "pizzeria", "seafood restaurant"];
    } else if (configuredSynonyms.length > 0) {
      subtypes = [...configuredSynonyms];
    } else {
      subtypes = [industry];
    }

    while (subtypes.length < 4) {
      subtypes.push(industry);
    }

    return subtypes.slice(0, 4);
  }

  private formatCampaignGeo(location?: string, context: LeadSearchContext = {}): string {
  const city = context.city?.trim();
  const country = context.country?.trim();

  const parts: string[] = [];

  if (city) parts.push(city);
  if (country) parts.push(country);

  const structuredGeo = parts.length > 0 ? parts.join(", ") : "";

  if (structuredGeo) return structuredGeo;

  if (location && location !== "global") return location.trim();

  return "";
}

private buildSearchQueries(
  query: string,
  location?: string,
  context: LeadSearchContext = {},
): string[] {

  const base = query.trim();
  const geo = this.formatCampaignGeo(location, context);
  const geoClause = geo ? `in ${geo}` : "";

  const queries = [
    `"${base} ${geoClause}"`,
    `"${base} near ${geo || "me"}"`,
    `"best ${base} ${geoClause}"`,
    `"local ${base} ${geoClause}"`,
    `"${base} company ${geoClause}"`,
    `"${base} services ${geoClause}"`,
    `"${base} contractor ${geoClause}"`,
    `"affordable ${base} ${geoClause}"`,
    `"${base} specialist ${geoClause}"`,
    `"top ${base} ${geoClause}"`,
    `"${base} expert ${geoClause}"`,
    `"${base} professional ${geoClause}"`,
    `"${base} business ${geoClause}"`,
    `"${base} office ${geoClause}"`,
    `"${base} firm ${geoClause}"`,
  ];

  return [...new Set(queries)].map(q => q.trim()).filter(Boolean);
}

private findExactUSCity(city?: string): USCityRotationEntry | null {
  const normalizedCity = normalizeQueryToken(city ?? "");
  if (!normalizedCity || US_STATE_NAMES.has(normalizedCity)) return null;
  return US_CITY_ROTATION.find((entry) => normalizeQueryToken(entry.city) === normalizedCity) ?? null;
}

private advanceUSCityRotation(): USCityRotationEntry {
  if (US_CITY_ROTATION.length === 0) {
    return { city: "New York", state: "New York" };
  }

  for (let attempts = 0; attempts < US_CITY_ROTATION.length; attempts += 1) {
    OpenWebLeadProvider.usCityRotationIndex =
      (OpenWebLeadProvider.usCityRotationIndex + 1) % US_CITY_ROTATION.length;
    const candidate = US_CITY_ROTATION[OpenWebLeadProvider.usCityRotationIndex];
    const key = `${normalizeQueryToken(candidate.city)}|${normalizeQueryToken(candidate.state)}`;
    if (key !== OpenWebLeadProvider.lastUSCityKey || US_CITY_ROTATION.length === 1) {
      OpenWebLeadProvider.lastUSCityKey = key;
      OpenWebLeadProvider.lastUSCity = candidate;
      return candidate;
    }
  }

  const fallback = US_CITY_ROTATION[0];
  OpenWebLeadProvider.lastUSCityKey = `${normalizeQueryToken(fallback.city)}|${normalizeQueryToken(fallback.state)}`;
  OpenWebLeadProvider.lastUSCity = fallback;
  return fallback;
}

private resolveActiveUSCity(
  location?: string,
  context: LeadSearchContext = {},
  advance: boolean = true,
): USCityRotationEntry {
  const exactCity = this.findExactUSCity(context.city);
  if (exactCity) {
    return exactCity;
  }

  if (!advance && OpenWebLeadProvider.lastUSCity) {
    return OpenWebLeadProvider.lastUSCity;
  }

  const locationCity = location?.split(/[,\-]/)[0]?.trim();
  const exactLocationCity = this.findExactUSCity(locationCity);
  if (exactLocationCity && !US_STATE_NAMES.has(normalizeQueryToken(locationCity ?? ""))) {
    return exactLocationCity;
  }

  return this.advanceUSCityRotation();
}

private logActiveUSCity(activeCity: USCityRotationEntry): void {
  addLog(`[GEO] Active city: ${activeCity.city}, ${activeCity.state}, United States`);
}

private getIndustryIntentPhrases(industry: string): string[] {
  const base = industry.trim() || "business";
  const normalized = normalizeQueryToken(base);
  const compact = compactQueryToken(base);
  const directKey = Object.keys(INDUSTRY_INTENT_LIBRARY).find((key) => {
    const normalizedKey = normalizeQueryToken(key);
    const compactKey = compactQueryToken(key);
    return normalized === normalizedKey || normalized.includes(normalizedKey) || compact.includes(compactKey);
  });

  if (directKey) {
    return [...INDUSTRY_INTENT_LIBRARY[directKey]];
  }

  if (compact.includes("roof")) return [...INDUSTRY_INTENT_LIBRARY.roofing];
  if (compact.includes("plumb")) return [...INDUSTRY_INTENT_LIBRARY.plumbing];
  if (compact.includes("realestate") || normalized.includes("property")) return [...INDUSTRY_INTENT_LIBRARY["real estate"]];
  if (compact.includes("contractor") || compact.includes("construction")) return [...INDUSTRY_INTENT_LIBRARY["general contractor"]];
  if (compact.includes("hvac") || compact.includes("heating") || compact.includes("cooling")) return [...INDUSTRY_INTENT_LIBRARY.hvac];
  if (compact.includes("electric")) return [...INDUSTRY_INTENT_LIBRARY.electrician];

  return [base, ...UNIVERSAL_INTENT_MODIFIERS.map((modifier) => `${modifier} ${base}`)];
}

private shuffleQueryStructureDeck(): string[] {
  const shuffled = [...QUERY_STRUCTURE_TEMPLATES];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

private drawQueryStructure(usedStructures: Set<string>): string | null {
  const maxAttempts = QUERY_STRUCTURE_TEMPLATES.length * 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (OpenWebLeadProvider.queryStructureDeck.length === 0) {
      OpenWebLeadProvider.queryStructureDeck = this.shuffleQueryStructureDeck();
    }
    const structure = OpenWebLeadProvider.queryStructureDeck.shift();
    if (structure && !usedStructures.has(structure)) {
      return structure;
    }
  }

  return QUERY_STRUCTURE_TEMPLATES.find((structure) => !usedStructures.has(structure)) ?? null;
}

private buildStructuredQuery(intent: string, structure: string, activeCity: USCityRotationEntry): string {
  const query = structure
    .replace(/\{intent\}/g, intent)
    .replace(/\{city\}/g, activeCity.city)
    .replace(/\{state\}/g, activeCity.state);
  return `"${this.normalizeQuerySpacing(query)}"`;
}

private normalizeQuerySpacing(query: string): string {
  return query.replace(/\s+/g, " ").replace(/\s+"/g, "\"").replace(/"\s+/g, "\"").trim();
}

private queryHasUSAnchor(query: string): boolean {
  return /\bunited states\b/i.test(query);
}

private appendUnitedStates(query: string): string {
  const normalized = this.normalizeQuerySpacing(query);
  if (normalized.endsWith("\"")) {
    return `${normalized.slice(0, -1)} United States"`;
  }
  return `${normalized} United States`;
}

private scrubNonUSGeoTerms(query: string, activeCity: USCityRotationEntry): string {
  let scrubbed = query;
  for (const term of NON_US_QUERY_GEO_TERMS) {
    const pattern = escapeRegExp(term).replace(/\s+/g, "\\s+");
    const regex = new RegExp(`\\b${pattern}\\b`, "gi");
    scrubbed = scrubbed.replace(regex, `${activeCity.city} ${activeCity.state}`);
  }
  return this.normalizeQuerySpacing(scrubbed);
}

private queryPassesUSGate(query: string, intent: string, activeCity: USCityRotationEntry): boolean {
  const normalizedQuery = normalizeQueryToken(query);
  const compactQuery = compactQueryToken(query);
  const normalizedIntent = normalizeQueryToken(intent);
  const compactIntent = compactQueryToken(intent);
  const cityToken = normalizeQueryToken(activeCity.city);

  const hasUnitedStates = normalizedQuery.includes("united states");
  const hasActiveCity = normalizedQuery.includes(cityToken);
  const hasIntent =
    (compactIntent.length > 0 && compactQuery.includes(compactIntent)) ||
    normalizedIntent.split(/\s+/).some((term) => term.length > 2 && normalizedQuery.includes(term));

  return hasUnitedStates && hasActiveCity && hasIntent;
}

private enforceUSQueryGate(
  rawQuery: string,
  baseIndustry: string,
  activeCity: USCityRotationEntry,
  intent: string,
  structure: string,
): { query: string; intent: string; structure: string; mutationType: string } {
  let query = this.scrubNonUSGeoTerms(rawQuery, activeCity);
  if (!this.queryHasUSAnchor(query)) {
    query = this.appendUnitedStates(query);
  }

  if (this.queryPassesUSGate(query, intent, activeCity)) {
    return {
      query,
      intent,
      structure,
      mutationType: this.resolveMutationTypeFromStructure(structure, intent),
    };
  }

  const fallbackIntent = this.getIndustryIntentPhrases(baseIndustry)[0] ?? baseIndustry.trim();
  const fallbackStructure = QUERY_STRUCTURE_TEMPLATES[Math.floor(Math.random() * QUERY_STRUCTURE_TEMPLATES.length)];
  const rebuiltQuery = this.buildStructuredQuery(fallbackIntent, fallbackStructure, activeCity);
  const enforcedRebuild = this.queryHasUSAnchor(rebuiltQuery)
    ? rebuiltQuery
    : this.appendUnitedStates(rebuiltQuery);

  addLog(`[US-GATE] Query failed validation — rebuilt: ${enforcedRebuild}`);
  return {
    query: enforcedRebuild,
    intent: fallbackIntent,
    structure: fallbackStructure,
    mutationType: this.resolveMutationTypeFromStructure(fallbackStructure, fallbackIntent),
  };
}

private resolveMutationTypeFromStructure(structure: string, intent: string): string {
  const text = `${structure} ${intent}`.toLowerCase();
  if (text.includes("emergency") || text.includes("24 hour")) return "emergency";
  if (text.includes("licensed") || text.includes("certified") || text.includes("insured")) return "intent";
  if (text.includes("commercial")) return "commercial";
  if (text.includes("{city}") || text.includes("{state}")) return "geo";
  return "direct";
}

private recordFinalQueryDispatch(candidate: FinalQueryCandidate): void {
  OpenWebLeadProvider.recentQueryFingerprints.push(candidate.fingerprint);
  if (OpenWebLeadProvider.recentQueryFingerprints.length > 10) {
    OpenWebLeadProvider.recentQueryFingerprints.shift();
  }

  addLog(`[US-GATE] Query validated and dispatched: ${candidate.query}`);
  addLog(
    `[QUERY] Dispatching: ${candidate.query} | intent=${candidate.intent} | structure=${candidate.structure} | city=${candidate.city} | fingerprint=${candidate.fingerprint}`,
  );
}

private buildUniqueFinalQuery(
  baseIndustry: string,
  activeCity: USCityRotationEntry,
  usedStructures: Set<string>,
  usedShapes: Set<string>,
  preferredRawQuery?: string,
  preferredIntent?: string,
  preferredStructure?: string,
): FinalQueryCandidate | null {
  const intents = this.getIndustryIntentPhrases(baseIndustry);
  let workingCity = activeCity;
  let intentOffset = Math.floor(Math.random() * Math.max(intents.length, 1));

  const tryBuild = (
    attempt: number,
    rawQuery?: string,
    rawIntent?: string,
    rawStructure?: string,
  ): FinalQueryCandidate | null => {
    const intent = rawIntent ?? intents[(intentOffset + attempt) % intents.length] ?? baseIndustry.trim();
    const structure = rawStructure ?? this.drawQueryStructure(usedStructures);
    if (!structure) return null;

    const queryBeforeGate = rawQuery ?? this.buildStructuredQuery(intent, structure, workingCity);
    const gated = this.enforceUSQueryGate(queryBeforeGate, baseIndustry, workingCity, intent, structure);
    const shape = getQueryStructureFingerprint(gated.query);
    if (usedShapes.has(shape)) return null;

    const fingerprint = this.hashFingerprint(gated.query);
    if (OpenWebLeadProvider.recentQueryFingerprints.includes(fingerprint)) {
      addLog(`[QUERY] Fingerprint collision blocked: ${fingerprint} — regenerating with new intent and structure`);
      return null;
    }

    return {
      query: gated.query,
      intent: gated.intent,
      structure: gated.structure,
      city: `${workingCity.city}, ${workingCity.state}`,
      state: workingCity.state,
      fingerprint,
      mutationType: gated.mutationType,
      shape,
    };
  };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = tryBuild(
      attempt,
      attempt === 0 ? preferredRawQuery : undefined,
      attempt === 0 ? preferredIntent : undefined,
      attempt === 0 ? preferredStructure : undefined,
    );
    if (result) return result;
  }

  workingCity = this.advanceUSCityRotation();
  this.logActiveUSCity(workingCity);
  intentOffset = Math.floor(Math.random() * Math.max(intents.length, 1));
  return tryBuild(0);
}

private finalizeQueryBatchForDispatch(
  baseIndustry: string,
  activeCity: USCityRotationEntry,
  rawQueries: readonly string[],
  maxQueries: number,
  structureLabel: string,
): FinalQueryCandidate[] {
  const selected: FinalQueryCandidate[] = [];
  const usedStructures = new Set<string>();
  const usedShapes = new Set<string>();
  const intents = this.getIndustryIntentPhrases(baseIndustry);

  for (let index = 0; index < rawQueries.length && selected.length < maxQueries; index += 1) {
    const preferredIntent = intents[index % intents.length] ?? baseIndustry.trim();
    const preferredStructure = `${structureLabel}_${index + 1}`;
    const candidate = this.buildUniqueFinalQuery(
      baseIndustry,
      activeCity,
      usedStructures,
      usedShapes,
      rawQueries[index],
      preferredIntent,
      preferredStructure,
    );
    if (!candidate) continue;
    selected.push(candidate);
    usedStructures.add(candidate.structure);
    usedShapes.add(candidate.shape);
    this.recordFinalQueryDispatch(candidate);
  }

  return selected;
}

private buildDiscoveryCycleQueries(
  query: string,
  location: string | undefined,
  context: LeadSearchContext,
  state: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE",
  geoLevel: "city" | "metro" | "state" | "national",
  recentShapes: Set<string>,
  maxQueries: number,
): { queries: string[]; mutationType: string; queryUsed: string; queryShapes: string[] } {
  let activeCity = this.resolveActiveUSCity(location, context, true);
  this.logActiveUSCity(activeCity);

  const baseIndustry = query.trim() || "business";
  const intents = this.getIndustryIntentPhrases(baseIndustry);
  const targetCount = Math.max(0, maxQueries);
  const mutationPriority = this.getRequiredMutationTypesForState(state);

  const buildBatchForCity = (cycleCity: USCityRotationEntry): FinalQueryCandidate[] => {
    const selected: FinalQueryCandidate[] = [];
    const localFingerprints = new Set<string>();
    const usedStructures = new Set<string>();
    const usedIntents = new Set<string>();
    const usedShapeSet = new Set(recentShapes);
    const intentOffset = Math.floor(Math.random() * Math.max(intents.length, 1));
    let intentCursor = 0;

    const nextIntent = (): string | null => {
      for (let checked = 0; checked < intents.length; checked += 1) {
        const intent = intents[(intentOffset + intentCursor + checked) % intents.length] ?? baseIndustry;
        if (!usedIntents.has(intent)) {
          intentCursor += checked + 1;
          return intent;
        }
      }

      return null;
    };

    const buildCandidate = (): FinalQueryCandidate | null => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const intent = nextIntent();
        const structure = this.drawQueryStructure(usedStructures);
        if (!intent || !structure) return null;

        usedIntents.add(intent);
        usedStructures.add(structure);

        const rawQuery = this.buildStructuredQuery(intent, structure, cycleCity);
        const rawFingerprint = this.hashFingerprint(rawQuery);
        if (
          OpenWebLeadProvider.recentQueryFingerprints.includes(rawFingerprint) ||
          localFingerprints.has(rawFingerprint)
        ) {
          addLog(`[QUERY] Fingerprint collision blocked: ${rawFingerprint} - regenerating with new intent and structure`);
          continue;
        }

        const gated = this.enforceUSQueryGate(rawQuery, baseIndustry, cycleCity, intent, structure);
        if (gated.structure !== structure) {
          if (usedStructures.has(gated.structure)) {
            addLog(`[QUERY] Structure collision blocked after US rebuild: ${gated.structure}`);
            continue;
          }
          usedStructures.add(gated.structure);
        }

        if (!this.queryPassesUSGate(gated.query, gated.intent, cycleCity)) {
          addLog(`[US-GATE] Query failed validation after rebuild - retrying: ${gated.query}`);
          continue;
        }

        const fingerprint = this.hashFingerprint(gated.query);
        if (
          OpenWebLeadProvider.recentQueryFingerprints.includes(fingerprint) ||
          localFingerprints.has(fingerprint)
        ) {
          addLog(`[QUERY] Fingerprint collision blocked: ${fingerprint} - regenerating with new intent and structure`);
          continue;
        }

        const shape = getQueryStructureFingerprint(gated.query);
        if (usedShapeSet.has(shape)) {
          addLog(`[QUERY] Query shape collision blocked: ${shape} - regenerating with new intent and structure`);
          continue;
        }

        return {
          query: gated.query,
          intent: gated.intent,
          structure: gated.structure,
          city: `${cycleCity.city}, ${cycleCity.state}`,
          state: cycleCity.state,
          fingerprint,
          mutationType: gated.mutationType,
          shape,
        };
      }

      return null;
    };

    while (selected.length < targetCount) {
      const candidate = buildCandidate();
      if (!candidate) break;
      selected.push(candidate);
      localFingerprints.add(candidate.fingerprint);
      usedShapeSet.add(candidate.shape);
    }

    return selected;
  };

  let selectedCandidates = buildBatchForCity(activeCity);
  if (targetCount > 0 && selectedCandidates.length < targetCount) {
    addLog(
      `[QUERY] Unique fingerprint generation exhausted after 5 attempts - advancing city rotation once from ${activeCity.city}, ${activeCity.state}`,
    );
    activeCity = this.advanceUSCityRotation();
    this.logActiveUSCity(activeCity);
    selectedCandidates = buildBatchForCity(activeCity);
  }

  for (const candidate of selectedCandidates) {
    this.recordFinalQueryDispatch(candidate);
  }

  const selected = selectedCandidates.slice(0, targetCount).map((candidate) => candidate.query);
  const selectedShapes = selectedCandidates.slice(0, targetCount).map((candidate) => candidate.shape);
  const prioritizedCandidate = selectedCandidates.find((candidate) =>
    mutationPriority.includes(candidate.mutationType),
  );
  const mutationType = prioritizedCandidate?.mutationType ?? selectedCandidates[0]?.mutationType ?? "direct";
  const queryUsed = selected.join(" | ");
  void geoLevel;

  return {
    queries: selected,
    mutationType,
    queryUsed,
    queryShapes: selectedShapes,
  };
}

private hashFingerprint(value: string): string {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

private calculateFingerprintOverlap(a: string, b: string): number {
  if (!a || !b) return 0;
  const setA = new Set(a.split("|").filter(Boolean));
  const setB = new Set(b.split("|").filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  const intersection = Array.from(setA).filter((value) => setB.has(value)).length;
  return intersection / Math.min(setA.size, setB.size);
}

private resolveGeoForLevel(
  level: "city" | "metro" | "state" | "national",
  expansions: any,
  actualLocation: string,
  country?: string,
  location?: string,
): string {
  if (level === "city") {
    return expansions.level1_city || actualLocation || country || location || "";
  }

  if (level === "metro") {
    return expansions.level3_metro || expansions.level4_state || actualLocation || country || location || "";
  }

  if (level === "state") {
    return expansions.level4_state || country || actualLocation || location || "";
  }

  return country || "United States";
}

private resolveGeoLevelForDiscoveryState(
  currentState: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE",
  currentGeoLevel: "city" | "metro" | "state" | "national",
  expansions: any,
  actualLocation: string,
  country?: string,
): "city" | "metro" | "state" | "national" {
  const hasMetro = Boolean(expansions.level3_metro);
  const hasState = Boolean(expansions.level4_state);

  if (currentState === "NORMAL") {
    return "city";
  }

  if (currentState === "ELEVATED") {
    return hasMetro ? "metro" : hasState ? "state" : "city";
  }

  if (currentState === "ESCALATED") {
    if (currentGeoLevel === "city" && hasMetro) return "metro";
    if ((currentGeoLevel === "city" || currentGeoLevel === "metro") && hasState) return "state";
    return "national";
  }

  if (currentState === "RECOVERY_MODE") {
    if (currentGeoLevel === "state") return "national";
    return hasState ? "state" : "national";
  }

  return currentGeoLevel;
}

private getRequiredMutationTypesForState(
  state: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE",
): string[] {
  if (state === "ELEVATED") return ["intent", "commercial", "emergency", "direct"];
  if (state === "ESCALATED") return ["commercial", "emergency", "intent", "geo", "direct"];
  if (state === "RECOVERY_MODE") return ["commercial", "emergency", "intent", "recovery"];
  return ["direct", "commercial", "intent", "emergency"]; 
}

private forceStateEscalationForMissingMutation(
  state: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE",
): { nextState: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE"; reason: string } {
  if (state === "NORMAL") return { nextState: "ELEVATED", reason: "missing_required_mutation" };
  if (state === "ELEVATED") return { nextState: "ESCALATED", reason: "missing_required_mutation" };
  if (state === "ESCALATED") return { nextState: "RECOVERY_MODE", reason: "missing_required_mutation" };
  return { nextState: "RECOVERY_MODE", reason: "missing_required_mutation" };
}

private determineNextDiscoveryState(
  currentState: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE",
  lowYieldStreak: number,
  consecutiveZeroYieldCycles: number,
  repeatSerp: boolean,
  yieldCount: number,
  sameStateCycleCount: number,
): { nextState: "NORMAL" | "ELEVATED" | "ESCALATED" | "RECOVERY_MODE"; reason: string } {
  // Recovery Mode Logic with Hysteresis
  if (currentState === "RECOVERY_MODE") {
    // Relax back to NORMAL after single successful cycle (hysteresis)
    if (yieldCount >= YIELD_LOCK_RECOVERY_CYCLE) {
      return { nextState: "NORMAL", reason: "recovery_success" };
    }
    if (consecutiveZeroYieldCycles >= 3) {
      return { nextState: "RECOVERY_MODE", reason: "recovery_zero_yield_hold" };
    }
    if (repeatSerp) {
      return { nextState: "RECOVERY_MODE", reason: "recovery_repeat_serp" };
    }
    if (sameStateCycleCount >= 2) {
      return { nextState: "RECOVERY_MODE", reason: "recovery_rotate_queries" };
    }
    return { nextState: "RECOVERY_MODE", reason: "recovery_continue" };
  }

  // Yield Lock Hysteresis: Require multiple consecutive low-yield cycles before activation
  if (consecutiveZeroYieldCycles >= 3) {
    return { nextState: "RECOVERY_MODE", reason: "yield_lock_0_3" };
  }

  if (yieldCount === 0) {
    if (currentState === "NORMAL") {
      // Require consecutive zero yields before escalating
      if (consecutiveZeroYieldCycles >= 2) {
        return { nextState: "ELEVATED", reason: "zero_yield_escalate" };
      }
      return { nextState: "NORMAL", reason: "zero_yield_hold" };
    }
    if (currentState === "ELEVATED") {
      if (consecutiveZeroYieldCycles >= 2) {
        return { nextState: "ESCALATED", reason: "zero_yield_escalate" };
      }
      return { nextState: "ELEVATED", reason: "zero_yield_hold" };
    }
    return { nextState: "RECOVERY_MODE", reason: "zero_yield_recovery" };
  }

  if (repeatSerp && currentState !== "ESCALATED") {
    return { nextState: "ESCALATED", reason: "repeat_serp" };
  }

  // Yield Lock Hysteresis: Require consecutive low-yield streak before escalation
  if (currentState === "NORMAL" && lowYieldStreak >= YIELD_LOCK_HYSTERESIS_STREAK) {
    return { nextState: "ELEVATED", reason: "low_yield_streak" };
  }

  if ((currentState === "NORMAL" || currentState === "ELEVATED") && lowYieldStreak >= YIELD_LOCK_HYSTERESIS_STREAK + 1) {
    return { nextState: "ESCALATED", reason: "low_yield_streak" };
  }

  if (currentState === "ELEVATED" && sameStateCycleCount >= 3) {
    return { nextState: "ESCALATED", reason: "stagnation_escalate" };
  }

  if (currentState === "ESCALATED" && sameStateCycleCount >= 3) {
    return { nextState: "RECOVERY_MODE", reason: "stagnation_recovery" };
  }

  return { nextState: currentState, reason: "hold_state" };
}

private buildUSGeoExpandedQueries(
  query: string,
  location?: string,
  context: LeadSearchContext = {},
): string[] {
  const base = query.trim();
  const isUS = /united states/i.test(context.country ?? "");
  
  if (!isUS || !context.city) {
    return [];
  }

  const cityLocation = `${context.city}, ${context.country}`;
  const expansion = expandCityToNearbyHubs(cityLocation, 4);
  
  if (!expansion || expansion.nearbyHubs.length === 0) {
    return [];
  }

  const expandedQueries: string[] = [];
  
  for (const hub of expansion.nearbyHubs) {
    const hubGeoClause = `in ${hub}, ${expansion.stateCode}`;
    expandedQueries.push(
      `"${base} ${hubGeoClause}"`,
      `"local ${base} ${hubGeoClause}"`
    );
  }

  // Log tier breakdown for monitoring commercial quality
  const tierInfo = expansion.tierBreakdown 
    ? `[tierA:${expansion.tierBreakdown.tierA.length} tierB:${expansion.tierBreakdown.tierB.length} tierC:${expansion.tierBreakdown.tierC.length}]`
    : "[no tier info]";
  
  console.log(
    `[GEO_EXPANSION] ${expansion.primaryCity}: +${expansion.hubsAdded} hubs ${tierInfo} | Queries: ${expandedQueries.length}`
  );
  
  return [...new Set(expandedQueries)].map(q => q.trim()).filter(Boolean);
}

/**
 * Build a deterministic rotated set of cycle queries for multi-cycle harvesting
 * - `cycleIndex` controls rotation offset
 * - returns up to `maxQueries` queries
 */
private buildRotatedCycleQueries(
  query: string,
  location?: string,
  context: LeadSearchContext = {},
  cycleIndex: number = 1,
  maxQueries: number = 5,
): string[] {
  const base = query.trim();
  const cityOnly = (context.city || (location || "")).toString().split(",")[0].trim();

  const templates = [
    `${base} ${cityOnly}`,
    `best ${base} company ${cityOnly}`,
    `${base} services ${cityOnly}`,
    `${base} contractor ${cityOnly}`,
    `top ${base} ${cityOnly}`,
    `${base} near ${cityOnly}`,
    `affordable ${base} ${cityOnly}`,
    `${base} firm ${cityOnly}`,
  ];

  if (!cityOnly) {
    // fallback: return first N templates without city
    return templates.slice(0, maxQueries).map(t => `"${t.replace(/\s+/, ' ')}"`);
  }

  const out: string[] = [];
  const offset = (cycleIndex - 1) % templates.length;
  for (let i = 0; i < Math.min(maxQueries, templates.length); i++) {
    const idx = (offset + i) % templates.length;
    out.push(`"${templates[idx]}"`);
  }

  return out.map(q => q.trim()).filter(Boolean);
}

private evolveSearchQueries(
  query: string,
  location: string | undefined,
  round: number,
  context: LeadSearchContext = {},
): string[] {

  const base = query.trim();
  const geo = this.formatCampaignGeo(location, context);
  const geoClause = geo ? `in ${geo}` : "";

  const prefixes = this.getIndustryPrefixes(base);
  const subtypes = this.getIndustrySubtypes(base);

  const prefixOffset = (round - 1) % prefixes.length;
  const subtypeOffset = (round - 1) % subtypes.length;

  const rotatedPrefixes = [...prefixes.slice(prefixOffset), ...prefixes.slice(0, prefixOffset)];
  const rotatedSubtypes = [...subtypes.slice(subtypeOffset), ...subtypes.slice(0, subtypeOffset)];

  const mutationSets: string[][] = [
    [
      `${rotatedPrefixes[0]} ${base} ${geoClause}`.trim(),
      `${rotatedPrefixes[1]} ${base} ${geoClause}`.trim(),
      `${rotatedSubtypes[0]} ${geoClause}`.trim(),
    ],
    [
      `${rotatedPrefixes[2]} ${base} ${geoClause}`.trim(),
      `${rotatedPrefixes[3]} ${base} ${geoClause}`.trim(),
      `${rotatedSubtypes[1]} ${geoClause}`.trim(),
    ],
    [
      `${base} ${geoClause}`.trim(),
      geo ? `local ${base} ${geo}` : `local ${base}`,
      geo ? `"${base} in ${geo}" -inurl:(yelp opentable tripadvisor directory aggregator)` : `"${base}"`,
    ],
    [
      `${rotatedSubtypes[2]} ${geoClause}`.trim(),
      `${rotatedSubtypes[3]} ${geoClause}`.trim(),
      `${rotatedPrefixes[0]} ${rotatedSubtypes[0]} ${geoClause}`.trim(),
    ],
    [
      `${rotatedPrefixes[1]} ${rotatedSubtypes[1]} ${geoClause}`.trim(),
      `${rotatedPrefixes[2]} ${rotatedSubtypes[2]} ${geoClause}`.trim(),
      `${rotatedPrefixes[3]} ${base} ${geoClause}`.trim(),
    ],
  ];

  return [...new Set(mutationSets[(round - 1) % mutationSets.length].filter(Boolean))];
}


  private async searchWeb(query: string, abortSignal?: AbortSignal): Promise<any[]> {
    console.log(`[OPEN WEB] Performing real web search for: "${query}"`);

    const providers = this.getPreferredProviders();
    let lastError: string | null = null;
    let triedProviders = 0;
    let noResultProviders = 0;
    let sawProviderError = false;

    for (const provider of providers) {
      if (abortSignal?.aborted) break;
      if (this.isProviderBlocked(provider)) {
        console.log(`[OPEN WEB] Skipping blocked provider: ${provider}`);
        continue;
      }

      triedProviders += 1;
      try {
        const results = await this.searchWithProvider(provider, query, abortSignal);
        if (results.length > 0) {
          this.recordProviderSuccess(provider);
          console.log(`[OPEN WEB] ✅ ${provider.toUpperCase()} success with ${results.length} results`);
          return results;
        }

        noResultProviders += 1;
        lastError = `No results from ${provider}`;
        console.log(`[OPEN WEB] ⚠️ ${provider.toUpperCase()} returned no results (degraded success)`);
        addLog({
          type: "DISCOVERY_LIVE_EMPTY",
          payload: {
            message: `[OPEN WEB] ⚠️ ${provider.toUpperCase()} returned no results (degraded success)`,
            provider,
          },
        });
      } catch (error: any) {
        sawProviderError = true;
        lastError = error.message || "Unknown error";
        console.log(`[OPEN WEB] ❌ ${provider.toUpperCase()} failed: ${lastError}`);
        addLog({
          type: "DISCOVERY_PROVIDER_FAILURE",
          payload: {
            message: `[OPEN WEB] ❌ ${provider.toUpperCase()} failed: ${lastError}`,
            provider,
          },
        });
      }
    }

    if (triedProviders === 0) {
      console.log(`[OPEN WEB] ❌ No available providers for "${query}" (all blocked or skipped)`);
      addLog({
        type: "DISCOVERY_PROVIDER_FAILURE",
        payload: {
          message: `[OPEN WEB] ❌ No available providers for "${query}" (all blocked or skipped)`,
        },
      });
      return [];
    }

    if (triedProviders > 0 && triedProviders === noResultProviders && !sawProviderError) {
      console.log(`[OPEN WEB] ⚠️ ALL_PROVIDERS_NO_RESULTS: ${triedProviders} providers returned zero results, continuing degraded pipeline`);
      addLog({
        type: "DISCOVERY_PROVIDER_FAILURE",
        payload: {
          message: `[OPEN WEB] ⚠️ ALL_PROVIDERS_NO_RESULTS: ${triedProviders} providers returned zero results, continuing degraded pipeline`,
        },
      });
      return [];
    }

    if (sawProviderError) {
      const backoff = 3000 + Math.floor(Math.random() * 7000);
      console.log(`[OPEN WEB] ❌ ALL_PROVIDERS_FAILED: backing off ${backoff}ms before degraded fallback`);
      addLog({
        type: "DISCOVERY_PROVIDER_FAILURE",
        payload: {
          message: `[OPEN WEB] ❌ ALL_PROVIDERS_FAILED: backing off ${backoff}ms before degraded fallback`,
        },
      });
      await new Promise((resolve) => setTimeout(resolve, backoff));

      const cached = this.getCachedQueryResults(query);
      if (cached && cached.length > 0) {
        console.log(`[OPEN WEB] ✅ Using cached fallback results for "${query}" (${cached.length} entries)`);
        addLog({
          type: "DISCOVERY_FALLBACK_USED",
          payload: {
            message: `[OPEN WEB] ✅ Using cached fallback results for "${query}" (${cached.length} entries)`,
            source: "FALLBACK_CACHE",
          },
        });
        return cached;
      }

      return [];
    }

    console.log(`[OPEN WEB] ❌ No search results available for "${query}"`);
    addLog({
      type: "DISCOVERY_LIVE_EMPTY",
      payload: {
        message: `[OPEN WEB] ❌ No search results available for "${query}"`,
      },
    });
    return [];

  }

  private async searchWithRetry(query: string, maxRetries: number = 3, abortSignal?: AbortSignal): Promise<any[]> {
    const providers = this.getPreferredProviders();
    let lastError: any = null;

    const candidateProviders = providers.filter((provider) => !this.isProviderBlocked(provider));
    const limitedProviders = candidateProviders;

    for (let attempt = 0; attempt < limitedProviders.length; attempt++) {
      if (abortSignal?.aborted) {
        console.log(`[ANTI-BLOCKING] Aborted during retry`);
        break;
      }

      const currentProvider = limitedProviders[attempt];
      try {
        console.log(`[ANTI-BLOCKING] Attempt ${attempt + 1}/${limitedProviders.length} with ${currentProvider}`);

        const jitter = Math.random() * 300;
        await new Promise((resolve) => setTimeout(resolve, jitter));

        const results = await this.searchWithProvider(currentProvider, query, abortSignal);

        if (Array.isArray(results) && results.length > 0) {
          this.recordProviderSuccess(currentProvider);
          console.log(`[ANTI-BLOCKING] ✅ SUCCESS: ${currentProvider} returned ${results.length} results`);
          return results;
        }

        this.recordProviderFailure(currentProvider, "no-results");
        lastError = `No results from ${currentProvider}`;
        console.log(`[ANTI-BLOCKING] ⚠️ NO_RESULTS: ${currentProvider}, trying next provider`);
        addLog({
          type: "DISCOVERY_LIVE_EMPTY",
          payload: {
            message: `[ANTI-BLOCKING] ⚠️ NO_RESULTS: ${currentProvider}, trying next provider`,
            provider: currentProvider,
          },
        });
      } catch (error: any) {
        this.recordProviderFailure(currentProvider, error.message || "retry-error");
        lastError = error;
        console.log(`[ANTI-BLOCKING] ❌ ERROR: ${currentProvider} - ${error.message}`);
        addLog({
          type: "DISCOVERY_PROVIDER_FAILURE",
          payload: {
            message: `[ANTI-BLOCKING] ❌ ERROR: ${currentProvider} - ${error.message}`,
            provider: currentProvider,
          },
        });

        const backoff = Math.min(3000, Math.pow(2, attempt) * 250);
        console.log(`[ANTI-BLOCKING] Waiting ${backoff}ms before retry...`);
        await new Promise((resolve) => setTimeout(resolve, backoff));
      }
    }

    console.log(`[ANTI-BLOCKING] ❌ ALL_RETRIES_EXHAUSTED: ${lastError}`);
    addLog({
      type: "DISCOVERY_PROVIDER_FAILURE",
      payload: {
        message: `[ANTI-BLOCKING] ❌ ALL_RETRIES_EXHAUSTED: ${lastError}`,
      },
    });
    return [];
  }

  public async searchWithProvider(provider: string, query: string, abortSignal?: AbortSignal): Promise<any[]> {
    const lockedQuery = query.trim().replace(/\s+/g, ' ');
    const serpResult = await this.fetchAndAnalyzeSERP(provider, lockedQuery, abortSignal);

    if (serpResult.pageType === 'BLOCK_PAGE') {
  console.log(`[SERP] ${provider} blocked`);
  addLog({
    type: "DISCOVERY_PROVIDER_FAILURE",
    payload: {
      message: `[SERP] ${provider} blocked`,
      provider,
    },
  });
  return [];
}

    if (serpResult.pageType === 'EMPTY') {
      console.log(`[SERP] ${provider} returned empty results`);
      addLog({
        type: "DISCOVERY_LIVE_EMPTY",
        payload: {
          message: `[SERP] ${provider} returned empty results`,
          provider,
        },
      });
      return [];
    }

    const results = await this.parseWithMultiStrategy(serpResult.html, provider, lockedQuery);
    console.log(`[SERP] ${provider} parsed ${results.length} results using multi-strategy`);

    return results;
  }

  private async fetchAndAnalyzeSERP(provider: string, query: string, abortSignal?: AbortSignal): Promise<{html: string, pageType: string}> {
    const headers = this.getRotatedHeaders();

    try {
      let searchUrl: string;

      const qParam = query.replace(/\bnear me\b/gi, '').trim();
      switch (provider) {
        case 'duckduckgo':
          // Force US locale for DuckDuckGo (kl=us-en)
          searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(qParam)}&kl=us-en`;
          break;
        case 'bing':
          // Force US market and country for Bing
          searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(qParam)}&form=QBLH&cc=US&setmkt=en-US`;
          break;
        case 'brave':
          // Force US region for Brave search
          searchUrl = `https://search.brave.com/search?q=${encodeURIComponent(qParam)}&source=web&gl=US`;
          break;
        default:
          searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(qParam)}&kl=us-en`;
          break;
      }

      // Create abort controller with 15-second timeout if not provided
      let signal = abortSignal;
      let timeoutHandle: NodeJS.Timeout | undefined;
      
      if (!abortSignal) {
        const controller = new AbortController();
        signal = controller.signal;
        timeoutHandle = setTimeout(() => controller.abort(), 15000);
      }

      const response = await fetch(searchUrl, {
        headers,
        signal
      });

      // Clear timeout if it was created
      if (timeoutHandle) clearTimeout(timeoutHandle);

      if (!response.ok) {
        const statusReason = `HTTP ${response.status}: ${response.statusText}`;
        const cooldownMs = response.status === 429
          ? 60_000 + Math.floor(Math.random() * 60_000)
          : 0;

        this.recordProviderFailure(provider, statusReason, cooldownMs);

        if (response.status === 429) {
          console.log(`[SERP] ${provider} rate limited, cooling down for ${Math.round(cooldownMs / 1000)}s`);
          addLog({
            type: "DISCOVERY_PROVIDER_FAILURE",
            payload: {
              message: `[SERP] ${provider} rate limited, cooling down for ${Math.round(cooldownMs / 1000)}s`,
              provider,
            },
          });
        }

        throw new Error(statusReason);
      }

      const html = await response.text();
      const pageType = this.analyzeSERPPage(html);

      if (pageType === 'BLOCK_PAGE' || pageType === 'JS_SHELL') {
        this.recordProviderFailure(provider, `blocked:${pageType}`);
      } else {
        this.recordProviderSuccess(provider);
      }

      return { html, pageType };

    } catch (error: any) {
      if (!abortSignal?.aborted) {
        this.recordProviderFailure(provider, error.message || 'fetch-error');
      }
      console.log(`[SERP] ${provider} fetch error: ${error.message}`);
      addLog({
        type: "DISCOVERY_PROVIDER_FAILURE",
        payload: {
          message: `[SERP] ${provider} fetch error: ${error.message}`,
          provider,
        },
      });
      return { html: '', pageType: 'ERROR' };
    }
  }

  private getRotatedHeaders(): Record<string, string> {
    const userAgents = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ];
    
    const selectedAgent = userAgents[Math.floor(Math.random() * userAgents.length)];
    
    return {
      'User-Agent': selectedAgent,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
      'Accept-Encoding': 'gzip, deflate, br',
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
      'DNT': '1',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1'
    };
  }

  private analyzeSERPPage(html: string): string {
   if (
  html.includes('captcha') ||
  html.includes('verify you are human') ||
  html.includes('access denied')
)
    
   if (html.length < 200) {
  return 'EMPTY';
}
    
    if (html.includes('<a href') || html.includes('<h2>') || html.includes('<title>')) {
      return 'VALID_SERP';
    }
    
    return 'EMPTY';
  }

  private async parseWithMultiStrategy(html: string, provider: string, query: string): Promise<SerpResult[]> {
    const results: SerpResult[] = [];
    
    const jsonLdResults = this.extractJSONLD(html);
    if (jsonLdResults.length > 0) {
      console.log(`[SERP] JSON-LD strategy found ${jsonLdResults.length} results`);
      results.push(...jsonLdResults);
    }
    
    const serpResults = this.extractSERPSpecific(html, provider);
    if (serpResults.length > 0) {
      console.log(`[SERP] ${provider}-specific strategy found ${serpResults.length} results`);
      results.push(...serpResults);
    }
    
    const genericResults = this.extractGenericLinks(html);
    if (genericResults.length > 0) {
      console.log(`[SERP] Generic link strategy found ${genericResults.length} results`);
      results.push(...genericResults);
    }
    
    const regexResults = this.extractWithRegex(html);
    if (regexResults.length > 0) {
      console.log(`[SERP] Regex fallback found ${regexResults.length} results`);
      results.push(...regexResults);
    }
    
    const filteredResults = this.filterAndDeduplicateSerpResults(results);
    console.log(
      `[SERP] Candidate filtering kept ${filteredResults.length}/${results.length} external business URLs`,
    );

    return filteredResults;
  }

  private extractJSONLD(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const jsonLdMatches = html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>(.*?)<\/script>/gis,
    );
    
    for (const jsonLdMatch of jsonLdMatches) {
      try {
        const jsonLd = JSON.parse(jsonLdMatch[1]);
        const entities = Array.isArray(jsonLd)
          ? jsonLd
          : Array.isArray(jsonLd.mainEntityOfPage)
            ? jsonLd.mainEntityOfPage
            : Array.isArray(jsonLd.itemListElement)
              ? jsonLd.itemListElement
              : [];

        if (entities.length > 0) {
          for (const rawEntity of entities) {
            const entity = rawEntity.item || rawEntity;
            if (entity.name && entity.url) {
              results.push({
                name: entity.name,
                url: entity.url,
                website: entity.url,
                address: '',
                category: '',
                phone: ''
              });
            }
          }
        }
      } catch (error: any) {
        console.log(`[SERP] JSON-LD parse error: ${error.message}`);
      }
    }
    
    return results;
  }

  private extractSERPSpecific(html: string, provider: string): SerpResult[] {
    const results: SerpResult[] = [];
    
    if (provider === 'duckduckgo') {
      const duckResults = this.extractDuckDuckGoResults(html);
      if (duckResults.length > 0) {
        console.log(`[SERP] DuckDuckGo-specific parsing found ${duckResults.length} results`);
        results.push(...duckResults);
      }
    } else if (provider === 'bing') {
      const bingResults = this.extractBingResults(html);
      if (bingResults.length > 0) {
        console.log(`[SERP] Bing-specific parsing found ${bingResults.length} results`);
        results.push(...bingResults);
      }
    } else if (provider === 'brave') {
      const braveResults = this.extractBraveResults(html);
      if (braveResults.length > 0) {
        console.log(`[SERP] Brave-specific parsing found ${braveResults.length} results`);
        results.push(...braveResults);
      }
    }
    
    return results;
  }

  private extractDuckDuckGoResults(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const anchors = this.extractAnchors(html);
    
    for (const anchor of anchors) {
      const isResultAnchor =
        /\bresult__a\b|\bresult-link\b|\bresult__title\b/i.test(anchor.className) ||
        /\buddg=/.test(anchor.href);

      if (!isResultAnchor) {
        continue;
      }

      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractBingResults(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const resultBlocks = html.matchAll(
      /<li\b[^>]*class=["'][^"']*\bb_algo\b[^"']*["'][^>]*>[\s\S]*?<\/li>/gi,
    );

    for (const blockMatch of resultBlocks) {
      const anchor = this.extractAnchors(blockMatch[0])[0];
      if (!anchor) {
        continue;
      }

      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractBraveResults(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const anchors = this.extractAnchors(html);
    
    for (const anchor of anchors) {
      const isResultAnchor =
        /\bresult\b|\bsnippet-title\b|\bweb-result\b/i.test(anchor.className) ||
        anchor.href.includes("/a/redirect?");

      if (!isResultAnchor) {
        continue;
      }

      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractGenericLinks(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const anchors = this.extractAnchors(html);
    
    for (const anchor of anchors) {
      const url = this.normalizeSerpUrl(anchor.href);
      const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);

      if (url && name) {
        results.push({
          name,
          url,
          website: url,
          address: '',
          category: '',
          phone: ''
        });
      }
    }
    
    return results;
  }

  private extractWithRegex(html: string): SerpResult[] {
    const results: SerpResult[] = [];
    const decodedHtml = this.decodeHtml(html);
    const urlRegex = /https?:\/\/[^\s"')<>]+/g;
    const matches = decodedHtml.matchAll(urlRegex);
    
    if (matches) {
    for (const match of matches) {
  const url = this.normalizeSerpUrl(match[0]);
  if (!url) continue;

 const hostname = new URL(url).hostname.toLowerCase();

// 🚫 HARD GUARD: block obvious non-business sources early
if (
  hostname.includes("wikipedia") ||
  hostname.includes("dictionary") ||
  hostname.includes("youtube") ||
  hostname.includes("reddit") ||
  hostname.includes("facebook") ||
  hostname.includes("linkedin")
) {
  continue;
}

// 🚫 Block search engines themselves
if (
  hostname.includes("duckduckgo.com") ||
  hostname.includes("bing.com") ||
  hostname.includes("search.brave.com")
) {
  continue;
}

  results.push({
    name: this.hostnameLabel(url),
    url,
    website: url,
    address: "",
    category: "",
    phone: "",
  });
} 
    }
    
    return results;
  }

  private filterAndDeduplicateSerpResults(results: SerpResult[]): SerpResult[] {
  const filtered: SerpResult[] = [];
  const seenDomains = new Set<string>();
  let rejected = 0;
  let stageACount = 0;
  let stageBRejected = 0;

  for (const result of results) {
    const rootWebsite = this.normalizeToBusinessRoot(
      result.website || result.url,
    );

    if (!rootWebsite) {
      rejected += 1;
      continue;
    }

    const hostname = rootWebsite.toLowerCase();

    // 🧠 semantic business intent gate (CRITICAL)
    if (isClearlyNonBusinessDomain(hostname)) {
  rejected += 1;
  continue;
}


    if (this.isHardRejectedDomain(rootWebsite)) {
      rejected += 1;
      continue;
    }

    // STAGE A: validation
    const stageAValidation = validateBusinessWebsiteForDiscovery(rootWebsite, {
      name: result.name,
    });

    if (!stageAValidation.valid || !stageAValidation.normalizedUrl) {
      rejected += 1;
      continue;
    }

    stageACount += 1;

    const domainKey =
      stageAValidation.rootDomain || stageAValidation.hostname;

    if (!domainKey || seenDomains.has(domainKey)) {
      continue;
    }

    seenDomains.add(domainKey);

    // STAGE B validation (soft)
    const stageBValidation = validateBusinessWebsiteForLead(rootWebsite, {
      name: result.name,
    });

   if (!stageBValidation.valid) {
  stageBRejected += 1;

  (result as any).validationStatus = "pending";
} else {
  (result as any).validationStatus = "validated";
}

    filtered.push({
      ...result,
      name:
        result.name ||
        this.hostnameLabel(stageAValidation.normalizedUrl),
      url: stageAValidation.normalizedUrl,
      website: stageAValidation.normalizedUrl,
      sourceQuery: result.sourceQuery,
      sourceStrategy: result.sourceStrategy,
    });
  }

  console.log(
    `[SERP FILTER] Parsed ${results.length} → Stage A ${stageACount} → Final ${filtered.length} (Stage B rejected: ${stageBRejected})`,
  );

  return filtered;
}



  private extractAnchors(html: string): AnchorCandidate[] {
    const anchors: AnchorCandidate[] = [];
    const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

    for (const match of html.matchAll(anchorRegex)) {
      const attributes = match[1] ?? "";
      const href = this.getHtmlAttribute(attributes, "href");
      if (!href) {
        continue;
      }

      anchors.push({
        href,
        text: this.stripHtml(match[2] ?? ""),
        className: this.getHtmlAttribute(attributes, "class"),
        rel: this.getHtmlAttribute(attributes, "rel"),
        ariaLabel: this.getHtmlAttribute(attributes, "aria-label"),
      });
    }

    return anchors;
  }

  private getHtmlAttribute(attributes: string, name: string): string {
    const pattern = new RegExp(
      `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      "i",
    );
    const match = attributes.match(pattern);

    return this.decodeHtml(match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
  }

  private normalizeSerpUrl(value: string): string | null {
    const decodedValue = this.safeDecodeURIComponent(this.decodeHtml(value))
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!decodedValue || decodedValue.startsWith("#") || decodedValue.startsWith("mailto:")) {
      return null;
    }

    try {
      const parsed = new URL(decodedValue, "https://search.local");
      const redirectTarget = this.extractRedirectTarget(parsed);
      let candidate = redirectTarget
        ? this.safeDecodeURIComponent(redirectTarget)
        : decodedValue;

      if (candidate.startsWith("//")) {
        candidate = `https:${candidate}`;
      }

      if (!/^https?:\/\//i.test(candidate)) {
        return null;
      }

      const url = new URL(candidate);
if (this.isClearlyNonBusinessDomain(url.hostname)) {
  return null;
}

      const nestedRedirectTarget = this.extractRedirectTarget(url);
      if (this.isSearchInfrastructureHost(url.hostname) && nestedRedirectTarget) {
        return this.normalizeSerpUrl(nestedRedirectTarget);
      }

      if (this.isSerpNoiseUrl(url.toString())) {
        return null;
      }

      if (this.isHardRejectedDomain(url.hostname)) {
        return null;
      }

      url.hash = "";
      return url.toString();
    } catch {
      return null;
    }
  }

  private extractRedirectTarget(url: URL): string | null {
    const directParams = ["uddg", "url", "q", "r", "target", "to"];

    for (const param of directParams) {
      const value = url.searchParams.get(param);
      if (value && /^https?:\/\//i.test(this.safeDecodeURIComponent(value))) {
        return value;
      }
    }

    const bingEncodedUrl = url.searchParams.get("u");
    if (bingEncodedUrl) {
      const decoded = this.decodeBingUrlParam(bingEncodedUrl);
      if (decoded) {
        return decoded;
      }

      if (/^https?:\/\//i.test(this.safeDecodeURIComponent(bingEncodedUrl))) {
        return bingEncodedUrl;
      }
    }

    return null;
  }

  private decodeBingUrlParam(value: string): string | null {
    const decodedValue = this.safeDecodeURIComponent(value);
    const base64UrlValue = decodedValue.startsWith("a1")
      ? decodedValue.slice(2)
      : decodedValue;

    try {
      const decoded = Buffer.from(base64UrlValue, "base64url").toString("utf8");
      return /^https?:\/\//i.test(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  private isSearchInfrastructureHost(hostname: string): boolean {
    const normalizedHostname = hostname.replace(/^www\./, "").toLowerCase();
    const blockedHosts = [
      "duckduckgo.com",
      "bing.com",
      "google.com",
      "brave.com",
      "search.brave.com",
      "yahoo.com",
    ];

    return blockedHosts.some(
      (host) => normalizedHostname === host || normalizedHostname.endsWith(`.${host}`),
    );
  }

  private hostnameLabel(url: string | null): string {
    if (!url) {
      return "Unknown Business";
    }

    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "Unknown Business";
    }
  }

  private stripHtml(value: string): string {
    return this.decodeHtml(value)
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private decodeHtml(value: string): string {
    return value
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, "\"")
      .replace(/&#39;/g, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&nbsp;/gi, " ");
  }

  private safeDecodeURIComponent(value: string): string {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  public extractDomain(url: string): string | null {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  public isBusinessWebsite(url: string, name: string): boolean {
    const validation = validateBusinessWebsiteForLead(url, { name });

    if (!validation.valid) {
      console.log(
        `[BUSINESS FILTER] ❌ REJECTED: ${url} - ${validation.reason}`,
      );
      return false;
    }

    console.log(
      `[BUSINESS FILTER] ✅ ACCEPTED: ${validation.hostname} - ${validation.reason}`,
    );
    return true;
  }

  public categorizeBusiness(query: string, businessName: string): string {
    const queryLower = query.toLowerCase();
    const nameLower = businessName.toLowerCase();
    
    if (queryLower.includes('plumbing') || nameLower.includes('plumbing')) return 'plumbing';
    if (queryLower.includes('dentist') || nameLower.includes('dental')) return 'dentist';
    if (queryLower.includes('restaurant') || nameLower.includes('restaurant') || nameLower.includes('food')) return 'restaurant';
    if (queryLower.includes('electrician') || nameLower.includes('electrical')) return 'electrician';
    if (queryLower.includes('landscaping') || nameLower.includes('landscape')) return 'landscaping';
    if (queryLower.includes('cleaning') || nameLower.includes('clean')) return 'cleaning';
    if (queryLower.includes('hvac') || nameLower.includes('heating')) return 'hvac';
    if (queryLower.includes('roofing') || nameLower.includes('roof')) return 'roofing';
    if (queryLower.includes('painting') || nameLower.includes('paint')) return 'painting';
    if (queryLower.includes('carpentry') || nameLower.includes('carpenter')) return 'carpentry';
    if (queryLower.includes('flooring') || nameLower.includes('floor')) return 'flooring';
    
    return 'business';
  }

  public async extractContactEmailEnhanced(website: string): Promise<string | null> {
    console.log(`[EMAIL SCAN] Starting enhanced email extraction for ${website}`);

    const websiteValidation = validateBusinessWebsiteForLead(website);
    if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
      console.log(`[EMAIL SCAN] ❌ Invalid website: ${websiteValidation.reason}`);
      return null;
    }

    const homepageEmails = await this.extractContactEmails(websiteValidation.normalizedUrl);
    const homepageSelection = selectBusinessEmailForWebsite(
      homepageEmails,
      websiteValidation.normalizedUrl,
    );

    if (homepageSelection.email) {
      console.log(
        `[EMAIL VALIDATED] ✅ ACCEPTED: ${homepageSelection.email} - Domain-matched business email`,
      );
      return homepageSelection.email;
    }

    homepageSelection.rejected.forEach((rejection) => {
      console.log(`[EMAIL FILTER] ❌ REJECTED: ${rejection.email} - ${rejection.reason}`);
    });
    
    const contactPages = [
      '/contact',
      '/contact-us',
      '/about',
      '/about-us',
      '/team',
      '/staff',
      '/services',
      '/reach-us',
      '/get-in-touch'
    ];
    
    const baseUrl = new URL(websiteValidation.normalizedUrl).origin;
    
    for (const page of contactPages) {
      try {
        const contactUrl = baseUrl + page;
        console.log(`[EMAIL SCAN] Checking ${contactUrl}`);
        
        const contactEmails = await this.extractContactEmails(contactUrl);
        const contactSelection = selectBusinessEmailForWebsite(
          contactEmails,
          websiteValidation.normalizedUrl,
        );

        if (contactSelection.email) {
          console.log(`[EMAIL FOUND] ${contactSelection.email} on ${page}`);
          return contactSelection.email;
        }

        contactSelection.rejected.forEach((rejection) => {
          console.log(`[EMAIL FILTER] ❌ REJECTED: ${rejection.email} - ${rejection.reason}`);
        });
        
        await new Promise(resolve => setTimeout(resolve, 500));
        
      } catch (error: any) {
        console.log(`[EMAIL SCAN] Failed to check ${page}: ${error.message}`);
      }
    }
    
    console.log(`[EMAIL SCAN] No email found after scanning ${contactPages.length + 1} pages`);
    return null;
  }

  private async extractContactEmails(url: string): Promise<string[]> {
    try {
      const response = await fetch(url, {
        headers: this.getRotatedHeaders(),
        signal: AbortSignal.timeout(10000)
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const html = await response.text();
      return extractEmailCandidates(html);
    } catch (error: any) {
      console.log(`[EMAIL EXTRACTION] Error: ${error.message}`);
      return [];
    }
  }
}

// ============================================
// LOCATION VALIDATION HELPERS
// ============================================

const COUNTRY_TLD_MAP: Record<string, string[]> = {
  "United States": ["com", "net", "org", "gov", "edu", "us"],
  "United Kingdom": ["co.uk", "org.uk", "gov.uk", "ac.uk", "uk"],
  "Canada": ["ca", "com.ca"],
  "Australia": ["com.au", "org.au", "net.au", "gov.au", "au"],
  "Germany": ["de", "com.de"],
  "France": ["fr", "com.fr"],
  "Japan": ["jp", "co.jp"],
  "China": ["cn", "com.cn", "zh"],
  "South Africa": ["co.za", "org.za", "gov.za", "za"],
  "India": ["in", "co.in", "com.in"],
  "Mexico": ["mx", "com.mx"],
  "Brazil": ["br", "com.br"],
  "Singapore": ["sg", "com.sg"],
  "Hong Kong": ["hk", "com.hk"],
  "New Zealand": ["nz", "co.nz"],
};

function getCountryFromDomain(hostname: string): string | null {
  const parts = hostname.toLowerCase().split(".");
  if (parts.length < 2) return null;

  const potentialTLD = parts.slice(-2).join(".");
  const tld = parts[parts.length - 1];

  for (const [country, tlds] of Object.entries(COUNTRY_TLD_MAP)) {
    if (tlds.includes(potentialTLD) || tlds.includes(tld)) {
      return country;
    }
  }

  return null;
}

const COUNTRY_NAME_ALIASES: Record<string, readonly string[]> = {
  "united states": ["united states", "us", "usa", "united states of america"],
  canada: ["canada", "ca"],
  "united kingdom": ["united kingdom", "uk", "great britain", "britain", "england"],
  australia: ["australia", "au"],
  germany: ["germany", "de"],
  france: ["france", "fr"],
  india: ["india", "in"],
  mexico: ["mexico", "mx"],
  brazil: ["brazil", "br"],
  "south africa": ["south africa", "za"],
  "new zealand": ["new zealand", "nz"],
  singapore: ["singapore", "sg"],
  "hong kong": ["hong kong", "hk"],
  japan: ["japan", "jp"],
  china: ["china", "cn"],
};

function normalizeCountryToken(value: string): string {
  return value.trim().toLowerCase();
}

function countriesMatch(targetCountry: string, detectedCountry: string): boolean {
  const target = normalizeCountryToken(targetCountry);
  const detected = normalizeCountryToken(detectedCountry);
  if (target === detected || target.includes(detected) || detected.includes(target)) {
    return true;
  }

  for (const aliases of Object.values(COUNTRY_NAME_ALIASES)) {
    const targetInGroup = aliases.some((alias) => target.includes(alias) || alias.includes(target));
    const detectedInGroup = aliases.some(
      (alias) => detected.includes(alias) || alias.includes(detected),
    );
    if (targetInGroup && detectedInGroup) {
      return true;
    }
  }

  return false;
}

function validateLocationMatch(hostname: string, targetCountry: string): boolean {
  const detectedCountry = getCountryFromDomain(hostname);
  if (!detectedCountry) {
    return true;
  }

  if (countriesMatch(targetCountry, detectedCountry)) {
    return true;
  }

  console.log(
    `[DISCOVERY] Location mismatch: ${hostname} (${detectedCountry}) vs target (${targetCountry})`,
  );
  return false;
}

// ============================================

export async function discoverRealLeads(target: LeadTarget, abortSignal?: AbortSignal): Promise<DiscoveredLead[]> {

  // Load seen domains from database into memory
try {
  const savedDomains = await prisma.seenDomain.findMany({ select: { domain: true } });
  for (const { domain } of savedDomains) {
    OpenWebLeadProvider["acceptedDomains"].add(domain);
  }
} catch {}


  const country = typeof target.country === "string" ? target.country.trim() : "";
  const city = typeof target.city === "string" ? target.city.trim() : undefined;
  const industries = Array.isArray(target.industries)
    ? target.industries.map((industry) => industry.trim()).filter(Boolean)
    : [];

  console.log(`[DISCOVERY] ===== LEAD DISCOVERY STARTED =====`);
  console.log(`[TARGET] country=${country || "not selected"}`);
  if (city) {
    console.log(`[TARGET] city=${city}`);
  }
  console.log(`[TARGET] industries=${industries.join(', ') || "not selected"}`);

  if (abortSignal?.aborted) {
    console.log(`[DISCOVERY] Aborted before start`);
    return [];
  }

  const targetCountry = country || "US";
  if (industries.length === 0) {
    console.log(`[DISCOVERY] Missing industries; returning zero leads`);
    return [];
  }

  const { targetingConfig } = await import("../config/targeting.config.js");
  const disabledCountries = targetingConfig.disabledCountries ?? [];
  const isDisabledCountry = disabledCountries.some(
    (disabled) => normalizeCountryToken(disabled) === normalizeCountryToken(targetCountry),
  );

  if (isDisabledCountry) {
    console.log(`[DISCOVERY] Country '${targetCountry}' is disabled in configuration`);
    return [];
  }

  console.log(`[DISCOVERY] Active target country: ${targetCountry}`);
  
  const provider = new OpenWebLeadProvider();
  console.log(`[DISCOVERY] Using provider: ${provider.name}`);

  const diversity = new CycleDiversityTracker();
  const leads: DiscoveredLead[] = [];
  const seenDomains = new Set<string>();

  const ingestListings = (
    industry: string,
    listings: BusinessListing[],
    strategy: string,
    sourceQuery?: string,
  ) => {
    for (const listing of listings) {
      let rawHostname = "";
      try {
        rawHostname = new URL(listing.website.startsWith("http") ? listing.website : `https://${listing.website}`).hostname.toLowerCase().replace(/^www\./, "");
      } catch {}
      if (rawHostname && isCategoricallyRejectedDomain(rawHostname, targetCountry, [listing.name, listing.website, listing.category, listing.address].filter(Boolean).join(" "))) {
        continue;
      }

      const validation = validateBusinessWebsiteForLead(listing.website, {
        name: listing.name,
        industry,
      });

      if (!validation.valid || !validation.normalizedUrl || !validation.hostname) {
        continue;
      }

      // Soft geo handling: preserve leads even when country appears mismatched.
      // Geo relevance will be applied later as a score penalty, not a hard rejection.
      const domain = validation.hostname;
      if (provider.isHardRejectedDomain(domain)) continue;
      if (provider.hasSeenDomainAcrossCycles(domain)) continue;
      if (seenDomains.has(domain)) continue;

      const rootDomain = getRootDomainFromHostname(domain);
      const serpCluster = buildSerpClusterKey(strategy, sourceQuery ?? industry);

      if (
        !diversity.canAcceptDomain({
          hostname: domain,
          rootDomain,
          industry,
          serpCluster,
          strategy,
        })
      ) {
        continue;
      }

      if (!provider.isBusinessWebsite(validation.normalizedUrl, listing.name)) {
        continue;
      }

      seenDomains.add(domain);
      provider.recordDomainAcrossCycles(domain);
      diversity.acceptDomain({
        hostname: domain,
        rootDomain,
        industry,
        serpCluster,
        strategy,
      });
      diversity.recordStrategy(strategy);

      leads.push({
        id: `${listing.name}-${Date.now()}`,
        url: validation.normalizedUrl,
        website: validation.normalizedUrl,
        companyName: listing.name,
        industry,
        address: listing.address || `${city || "Unknown"}, ${country}`,
        category: listing.category,
        phone: listing.phone,
      });
      console.log(`[DISCOVERY] ✓ ${listing.name} - ${validation.normalizedUrl}`);
    }
  };

  const searchContext: LeadSearchContext = {
    city,
    country,
    industries,
    diversity,
  };
  const locationLabel = city ? `${city} ${country}` : country;

  for (const industry of industries) {
    if (abortSignal?.aborted) {
      console.log(`[DISCOVERY] Aborted during industry processing`);
      break;
    }
    if (leads.length >= TARGET_CYCLE_DOMAINS) break;

    console.log(`[DISCOVERY] Searching for industry: ${industry}`);

    try {
      const industryListings = await provider.search(
        industry,
        locationLabel,
        abortSignal,
        searchContext,
      );
      ingestListings(industry, industryListings, "initial", industry);
      await new Promise((resolve) => setTimeout(resolve, 400));
    } catch (error: any) {
      console.log(`[DISCOVERY] ERROR searching for ${industry}: ${error.message}`);
    }
  }

  let globalStrategyPass = 0;
  while (
    leads.length < MIN_CYCLE_DOMAINS &&
    globalStrategyPass < EXPANSION_STRATEGY_ORDER.length &&
    !abortSignal?.aborted
  ) {
    globalStrategyPass += 1;
    const strategy = EXPANSION_STRATEGY_ORDER[globalStrategyPass - 1];
    console.log(
      `[YIELD LOCK] Global pass ${globalStrategyPass}/5 (${strategy}): ${leads.length}/${MIN_CYCLE_DOMAINS} domains`,
    );

    for (const industry of industries) {
      if (leads.length >= MIN_CYCLE_DOMAINS) break;
      if (abortSignal?.aborted) break;

      const extraQueries = provider.getQueriesForStrategy(
        strategy,
        industry,
        locationLabel,
        searchContext,
        globalStrategyPass,
      );

      const extraListings = await provider.searchWithQueriesOnly(
        industry,
        locationLabel,
        extraQueries,
        abortSignal,
        diversity,
        searchContext,
        strategy,
      );
      ingestListings(industry, extraListings, strategy, extraQueries[0]);
    }

    if (leads.length >= 5 && leads.length < MIN_CYCLE_DOMAINS) {
      console.log(
        `[YIELD LOCK] Soft pass unlocked with ${leads.length} valid domains — stopping further expansion to avoid rediscovery loops`,
      );
      break;
    }
  }

  let diversityReport = diversity.validate(MIN_CYCLE_DOMAINS, industries);
  let diversityRecovery = 0;

  if (!diversityReport.valid) {
    console.log(
      `[DIVERSITY LOCK] Invalid diversity report, but no cross-industry recovery is allowed: ${diversityReport.reasons.join(", ")}`,
    );
  }

  const limit =
    target.maxLeads !== undefined
      ? Math.min(TARGET_CYCLE_DOMAINS, Math.max(MIN_CYCLE_DOMAINS, target.maxLeads))
      : TARGET_CYCLE_DOMAINS;
  const capped = leads.slice(0, limit);

  if (capped.length < MIN_CYCLE_DOMAINS || !diversityReport.valid) {
    console.log(
      `[DIVERSITY LOCK] DISCOVERY CYCLE INVALID — domains=${capped.length}/${MIN_CYCLE_DOMAINS}, diversity=${diversityReport.valid ? "ok" : diversityReport.reasons.join(",")}`,
    );
  } else {
    console.log(
      `[DIVERSITY LOCK] CYCLE VALID — ${capped.length} domains, ${diversityReport.strategyCount} strategies, ${diversityReport.industryCount} industries`,
    );
  }

  return capped;
}

export function resetOpenWebProviderState(): void {
  OpenWebLeadProvider.resetProviderHealth();
}

export function isDiscoveryCycleValid(
  leadCount: number,
  report: CycleDiversityReport,
): boolean {
  return leadCount >= MIN_CYCLE_DOMAINS && report.valid;
}

// ============================================
// GOOGLE LEAD PROVIDER
// ============================================

class GoogleLeadProvider implements LeadProvider {
  name = "Google";
  requiresApiKey = true;

  async search(query: string, location?: string, abortSignal?: AbortSignal): Promise<BusinessListing[]> {
    console.log(`[GOOGLE] Searching: "${query}" in "${location || 'anywhere'}"`);

    // Google Places API implementation would go here
    return [];
  }
}

// ============================================
// PROVIDER SELECTION
// ============================================

function getLeadProvider(): LeadProvider {
  const providerMode = process.env.LEAD_PROVIDER_MODE || 'openweb';
  
  switch (providerMode.toLowerCase()) {
    case 'google':
    case 'google-places':
      return new GoogleLeadProvider();
    case 'openweb':
    case 'open-web':
    default:
      return new OpenWebLeadProvider();
  }
}
