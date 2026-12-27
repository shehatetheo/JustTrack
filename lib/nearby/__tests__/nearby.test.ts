import { chainNames, chainRows, type ChainRow } from '@/lib/food/chainDatabase';
import { cuisineLabel, cuisineTip, DEFAULT_TIP, distanceMeters, formatDistance, matchChain, plainName, roughPoint, sortNearby, type Place } from '../places';
import { bestAcross, calorieCeiling, LIGHT_KCAL, proteinPicks } from '../protein';

const here = { lat: 39.9526, lon: -75.1652 };
const place = (name: string, dLat: number, extra: Partial<Place> = {}): Place => ({ id: name + dLat, name, brand: null, cuisine: null, lat: here.lat + dLat, lon: here.lon, ...extra });

describe('distance', () => {
  it('measures a hundredth of a degree of latitude as about 1.1 km', () => {
    expect(distanceMeters(here, { lat: here.lat + 0.01, lon: here.lon })).toBeGreaterThan(1100);
    expect(distanceMeters(here, { lat: here.lat + 0.01, lon: here.lon })).toBeLessThan(1120);
  });

  it('reads in miles or kilometres', () => {
    expect(formatDistance(644, true)).toBe('0.4 mi');
    expect(formatDistance(90, true)).toBe('300 ft');
    expect(formatDistance(1234, false)).toBe('1.2 km');
    expect(formatDistance(240, false)).toBe('250 m');
  });

  it('rounds the position that leaves the phone to two decimals', () => {
    expect(roughPoint({ lat: 39.952583, lon: -75.165222 })).toEqual({ lat: 39.95, lon: -75.17 });
  });
});

describe('matching a place on the map to a menu', () => {
  const chains = chainNames();

  it('sees through punctuation, case and accents', () => {
    expect(plainName("Chick-fil-A")).toBe('chickfila');
    expect(plainName('Café Río & Grill')).toBe('caferioandgrill');
  });

  it.each([
    ['Chipotle', 'Chipotle Mexican Grill'],
    ["McDonald's", "McDonald's"],
    ['Chick-fil-A', 'Chick-fil-A'],
    ['Dunkin Donuts', "Dunkin'"],
    ["Dunkin'", "Dunkin'"],
    ['Starbucks Reserve Roastery', 'Starbucks'],
    ['Panera', 'Panera Bread'],
    ["Jersey Mike's Subs", "Jersey Mike's"],
    ['Kentucky Fried Chicken', 'KFC'],
    ['7-Eleven', '7-Eleven'],
    ['Wawa', 'Wawa'],
    ["Raising Cane's Chicken Fingers", "Raising Cane's"],
    ['Popeyes Louisiana Kitchen', 'Popeyes'],
  ])('knows %s', (name, chain) => {
    expect(matchChain({ name, brand: null }, chains)).toBe(chain);
  });

  it('trusts the brand tag over the name on the sign', () => {
    expect(matchChain({ name: 'Broad Street Coffee', brand: 'Starbucks' }, chains)).toBe('Starbucks');
  });

  it.each(['Wawatosa Diner', 'Panda Garden', 'Sonics', 'Pat’s King of Steaks', 'KFC Auto Repair', 'BK Lounge'])('does not mistake %s for a chain', (name) => {
    expect(matchChain({ name, brand: null }, chains)).toBeNull();
  });
});

describe('what is nearby', () => {
  const chains = chainNames();
  const places = [
    place('Chipotle', 0.004),
    place('Chipotle', 0.001),
    place("Wendy's", 0.002),
    place('Dalessandro’s Steaks', 0.003, { cuisine: 'sandwich' }),
    place('Dalessandro’s Steaks', 0.0031, { cuisine: 'sandwich' }),
    place('Far Away Burger King', 0.2, { brand: 'Burger King' }),
  ];

  it('keeps the nearest location of each chain, nearest chain first', () => {
    const { chains: found } = sortNearby(places, here, chains);
    expect(found.map((item) => item.chain)).toEqual(['Chipotle Mexican Grill', "Wendy's"]);
    expect(found[0].count).toBe(2);
    expect(found[0].meters).toBeLessThan(150);
  });

  it('leaves out what is too far to be near', () => {
    expect(sortNearby(places, here, chains).chains.some((item) => item.chain === 'Burger King')).toBe(false);
  });

  it('lists other places once each', () => {
    const { others } = sortNearby(places, here, chains);
    expect(others.map((item) => item.place.name)).toEqual(['Dalessandro’s Steaks']);
  });
});

describe('pointers for places without a menu', () => {
  it('fits the cuisine', () => {
    expect(cuisineTip('mexican')).toMatch(/bowl|chicken/i);
    expect(cuisineTip('pizza;italian')).toMatch(/crust/i);
    expect(cuisineTip(null)).toBe(DEFAULT_TIP);
    expect(cuisineTip('something_new')).toBe(DEFAULT_TIP);
  });

  it('makes the cuisine tag readable', () => {
    expect(cuisineLabel('pizza;italian;pasta')).toBe('pizza · italian');
    expect(cuisineLabel('ice_cream')).toBe('ice cream');
    expect(cuisineLabel(null)).toBeNull();
  });
});

describe('protein orders', () => {
  const row = (id: string, name: string, kcal: number, protein: number, carbs: number, fat: number, serving = '1 serving'): ChainRow => [id, 'Test Grill', name, serving, kcal, protein, carbs, fat];
  const menu = [
    row('a', 'Grilled Chicken Plate', 420, 52, 20, 14),
    row('b', 'Triple Cheeseburger', 940, 55, 40, 61),
    row('c', 'Garden Salad', 160, 4, 20, 7),
    row('d', 'Ranch Dipping Sauce', 200, 16, 2, 14),
    row('e', '20 Piece Nuggets', 830, 46, 50, 49),
    row('f', 'Chicken Sandwich - Large', 600, 38, 55, 25),
    row('g', 'Chicken Sandwich - Small', 380, 24, 36, 15),
    row('h', 'Typo Muffin', 300, 60, 40, 12),
    row('i', 'Family Feast', 900, 80, 60, 38),
  ];
  const left = { calories: 1200, protein: 70, carbs: 120, fat: 40 };

  it('puts the lean order ahead of the heavy one', () => {
    expect(proteinPicks(menu, left).map((pick) => pick.id)[0]).toBe('a');
  });

  it('leaves out sides, sauces, platters and rows that do not add up', () => {
    const ids = proteinPicks(menu, left, 10).map((pick) => pick.id);
    for (const id of ['c', 'd', 'e', 'h', 'i']) expect(ids).not.toContain(id);
  });

  it('shows one size of the same item', () => {
    const ids = proteinPicks(menu, left, 10).map((pick) => pick.id);
    expect(ids.filter((id) => id === 'f' || id === 'g')).toHaveLength(1);
  });

  it('never offers more calories than are left', () => {
    const picks = proteinPicks(menu, { calories: 450, protein: 60, carbs: 30, fat: 10 }, 10);
    expect(picks.length).toBeGreaterThan(0);
    for (const pick of picks) expect(pick.nutrition.calories).toBeLessThanOrEqual(475);
  });

  it('falls back to light orders when the day is nearly full', () => {
    expect(calorieCeiling(60)).toBe(LIGHT_KCAL + 25);
    const picks = proteinPicks(menu, { calories: 60, protein: 20, carbs: 0, fat: 0 }, 10);
    expect(picks.map((pick) => pick.id)).toEqual(['a', 'g']);
  });

  it('says how much of the protein left an order covers', () => {
    expect(proteinPicks(menu, left)[0].covers).toBeCloseTo(52 / 70);
    expect(proteinPicks(menu, { ...left, protein: 0 })[0].covers).toBeNull();
  });

  it('picks one best order per menu across several', () => {
    const other = [row('z', 'Steak Bowl', 500, 45, 40, 16)].map((item): ChainRow => [item[0], 'Other Place', item[2], item[3], item[4], item[5], item[6], item[7]]);
    const best = bestAcross([menu, other, []], left);
    expect(best.map((pick) => pick.id)).toEqual(['a', 'z']);
  });

  it('finds real orders with at least 30 g of protein on the big menus', () => {
    for (const chain of ['Chipotle Mexican Grill', "McDonald's", 'Chick-fil-A', 'Subway', "Wendy's", 'Popeyes', 'KFC', 'Panda Express']) {
      const picks = proteinPicks(chainRows(chain), left);
      expect(picks).toHaveLength(3);
      expect(picks[0].nutrition.protein).toBeGreaterThanOrEqual(30);
      for (const pick of picks) expect(pick.nutrition.calories).toBeLessThanOrEqual(950);
    }
  });
});
