/**
 * Places to eat around the user, and which of them the app has a menu for.
 * Everything here is plain arithmetic and string matching; the lookup itself
 * is in lib/nearby/lookup.ts.
 */

export interface Place {
  id: string;
  name: string;
  brand: string | null;
  /** OpenStreetMap's cuisine tag, e.g. "mexican" or "pizza;italian". */
  cuisine: string | null;
  lat: number;
  lon: number;
}

export interface Point {
  lat: number;
  lon: number;
}

const EARTH_RADIUS_METERS = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Straight-line distance, which is what "near" means before anyone has picked a way to get there. */
export function distanceMeters(a: Point, b: Point): number {
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The position that leaves the phone: rounded to two decimals, a square about a kilometre across. */
export function roughPoint(point: Point): Point {
  return { lat: Math.round(point.lat * 100) / 100, lon: Math.round(point.lon * 100) / 100 };
}

/** "0.4 mi", "1.2 km", or "300 ft" / "250 m" when it is just down the street. */
export function formatDistance(meters: number, imperial: boolean): string {
  if (imperial) {
    const miles = meters / 1609.344;
    if (miles < 0.1) return `${Math.max(50, Math.round((meters * 3.28084) / 50) * 50)} ft`;
    return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
  }
  if (meters < 950) return `${Math.max(50, Math.round(meters / 50) * 50)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** Letters and digits only, lower case, accents dropped: "Chick-fil-A" and "chick fil a" become the same thing. */
export function plainName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');
}

/** Other things a chain is called on a map, beyond its own name. */
const MAP_NAMES: Record<string, string[]> = {
  'Chipotle Mexican Grill': ['chipotle'],
  'Panera Bread': ['panera'],
  'Sonic Drive-In': ['sonic'],
  "Dunkin'": ['dunkindonuts'],
  Jamba: ['jambajuice'],
  '7 Brew': ['7brewcoffee', 'sevenbrew'],
  "Domino's": ['dominospizza'],
  "Papa John's": ['papajohnspizza'],
  'Little Caesars': ['littlecaesarspizza'],
  "Raising Cane's": ['raisingcaneschickenfingers'],
  Popeyes: ['popeyeslouisianakitchen'],
  "Auntie Anne's": ['auntieannespretzels'],
  "Applebee's": ['applebeesgrillandbar', 'applebeesneighborhoodgrillandbar', 'applebeesgrillbar'],
  "Jersey Mike's": ['jerseymikessubs'],
  'Dairy Queen': ['dq', 'dairyqueengrillandchill', 'dqgrillandchill'],
  KFC: ['kentuckyfriedchicken'],
  Starbucks: ['starbuckscoffee', 'starbucksreserve'],
  '7-Eleven': ['seveneleven'],
  'Pizza Hut': ['pizzahutexpress'],
  'Burger King': ['bk'],
};

/** Short names match only exactly; longer ones may be the start of what the map says ("Starbucks Reserve Roastery"). */
const PREFIX_MIN = 6;

/**
 * Which chain in the app, if any, a place on the map is. The map's brand tag
 * is trusted first, then the name on the sign.
 */
export function matchChain(place: Pick<Place, 'name' | 'brand'>, chains: readonly string[]): string | null {
  const labels = [place.brand, place.name].filter((label): label is string => Boolean(label)).map(plainName);
  for (const label of labels) {
    for (const chain of chains) {
      const keys = [plainName(chain), ...(MAP_NAMES[chain] ?? [])];
      if (keys.some((key) => label === key || (key.length >= PREFIX_MIN && label.startsWith(key)))) return chain;
    }
  }
  return null;
}

export interface NearbyChain {
  chain: string;
  /** The closest of that chain's locations. */
  place: Place;
  meters: number;
  /** How many of them are around. */
  count: number;
}

export interface NearbyOther {
  place: Place;
  meters: number;
}

export interface Nearby {
  chains: NearbyChain[];
  others: NearbyOther[];
}

/** Farther than this is not "near me" for a meal. */
export const NEAR_METERS = 5000;

/**
 * Sorts what the map returned into chains the app has menus for (nearest
 * location of each, nearest chain first) and everything else worth a mention.
 */
export function sortNearby(places: readonly Place[], here: Point, chains: readonly string[], maxOthers = 10): Nearby {
  const byChain = new Map<string, NearbyChain>();
  const others: NearbyOther[] = [];
  const seenOthers = new Set<string>();
  for (const place of places) {
    const meters = distanceMeters(here, place);
    if (meters > NEAR_METERS) continue;
    const chain = matchChain(place, chains);
    if (chain) {
      const known = byChain.get(chain);
      if (!known) byChain.set(chain, { chain, place, meters, count: 1 });
      else {
        known.count += 1;
        if (meters < known.meters) {
          known.place = place;
          known.meters = meters;
        }
      }
      continue;
    }
    // Convenience stores without a menu in the app are not somewhere to send anyone for a meal.
    const key = plainName(place.name);
    if (!key || seenOthers.has(key)) continue;
    seenOthers.add(key);
    others.push({ place, meters });
  }
  return {
    chains: [...byChain.values()].sort((a, b) => a.meters - b.meters),
    others: others.sort((a, b) => a.meters - b.meters).slice(0, maxOthers),
  };
}

/** What to look for on a menu the app does not have, by the kind of place. General pointers, not numbers. */
const CUISINE_TIPS: readonly [RegExp, string][] = [
  [/mexican|tex|burrito|taco/, 'A bowl or salad with grilled chicken or steak and beans; ask for double meat.'],
  [/chicken|wings/, 'Grilled or roasted chicken over fried; tenders or wings with a side that is not fries.'],
  [/burger/, 'A double patty, or a grilled chicken sandwich; skip the second bun if you like.'],
  [/pizza/, 'Thin crust with chicken or extra meat, and a side salad with chicken if they have one.'],
  [/sandwich|sub|deli|bagel/, 'Turkey, chicken or roast beef, double meat, on whatever bread you like.'],
  [/sushi|japanese|poke/, 'Sashimi or a poke bowl with extra fish; edamame on the side.'],
  [/chinese|asian|thai|vietnamese|noodle/, 'A chicken, beef or shrimp stir-fry with vegetables; steamed rice on the side.'],
  [/indian|pakistani|nepal/, 'Tandoori chicken or a chicken or lentil curry.'],
  [/mediterranean|greek|kebab|turkish|lebanese|middle_eastern|falafel/, 'A chicken or beef kebab plate, or a grilled meat bowl with hummus.'],
  [/steak|barbecue|bbq|grill/, 'Any grilled or smoked meat plate with a vegetable side.'],
  [/seafood|fish/, 'Grilled or blackened fish or shrimp rather than battered.'],
  [/korean/, 'Grilled beef or chicken (bulgogi, galbi) with rice and vegetables.'],
  [/italian|pasta/, 'Grilled chicken or fish as the main, or pasta with meat sauce and added chicken.'],
  [/breakfast|diner|pancake|american/, 'Eggs with a lean meat, or a grilled chicken plate.'],
  [/coffee|cafe|tea|bakery|donut|dessert|ice_cream|juice|bubble/, 'An egg sandwich or protein box if they have one; a latte adds a little.'],
  [/salad|healthy|vegan|vegetarian/, 'A bowl with a double protein: chicken, tofu, eggs or beans.'],
];

export const DEFAULT_TIP = 'Look for a grilled meat, fish, egg or bean dish, and ask for extra.';

export function cuisineTip(cuisine: string | null): string {
  const tag = (cuisine ?? '').toLowerCase();
  return CUISINE_TIPS.find(([pattern]) => pattern.test(tag))?.[1] ?? DEFAULT_TIP;
}

/** "mexican", "pizza · italian": the map's cuisine tag made readable. */
export function cuisineLabel(cuisine: string | null): string | null {
  if (!cuisine) return null;
  const parts = cuisine
    .split(';')
    .map((part) => part.trim().replace(/_/g, ' '))
    .filter(Boolean)
    .slice(0, 2);
  return parts.length > 0 ? parts.join(' · ') : null;
}
