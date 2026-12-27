/**
 * GET /api/nearby?lat=…&lon=… — places to eat around a point, from OpenStreetMap.
 *
 * The app sends a position already rounded to about a kilometre; this
 * function rounds it again, asks OpenStreetMap's Overpass service what is
 * around that square (the restaurants the app has menus for within a short
 * drive, anything else within a walk), and returns only names, brands,
 * cuisines and coordinates. Nothing about the user is logged or stored, and because every
 * phone in the same square asks the same question the answer is cached.
 */

const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const USER_AGENT = 'JustTrack/1.0 (open source; https://github.com/theokkk4/JustTrack)';
/** Restaurants the app has menus for are looked for this far out: the rounded square plus a short drive. */
const CHAIN_RADIUS_METERS = 5000;
/** Everything else only close by, or a city centre would return thousands. */
const OTHER_RADIUS_METERS = 1500;
const MAX_CHAIN_PLACES = 1500;
const MAX_OTHER_PLACES = 250;

/**
 * How the restaurants with menus in the app begin on a map. This only narrows
 * what is asked for; the app decides for itself which menu a place matches.
 */
const CHAIN_STARTS =
  "^(Chipotle|McDonald|Chick-fil-A|Dunkin|Wendy|Burger King|Domino|Panera|Popeyes|Raising Cane|Sonic|Dairy Queen|DQ|KFC|Kentucky Fried|Jersey Mike|Taco Bell|Pizza Hut|Panda Express|Arby|Little Caesars|Papa John|Jamba|Insomnia Cookies|Freshens|Wawa|7-Eleven|Applebee|Auntie Anne|7 Brew|Hangry Joe|Starbucks|Subway|Wingstop)";

function json(body: unknown, status = 200, cache = 'no-store'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': cache } });
}

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const lat = Number(url.searchParams.get('lat'));
  const lon = Number(url.searchParams.get('lon'));
  if (!url.searchParams.get('lat') || !url.searchParams.get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return json({ error: { code: 'bad_request', message: 'A latitude and longitude are needed.' } }, 400);
  }
  const centre = { lat: round2(lat), lon: round2(lon) };
  const far = `(around:${CHAIN_RADIUS_METERS},${centre.lat},${centre.lon})`;
  const close = `(around:${OTHER_RADIUS_METERS},${centre.lat},${centre.lon})`;
  const query =
    `[out:json][timeout:20];` +
    `(nwr["amenity"]["brand"~"${CHAIN_STARTS}",i]${far};nwr["amenity"]["name"~"${CHAIN_STARTS}",i]${far};nwr["shop"]["brand"~"${CHAIN_STARTS}",i]${far};)->.chains;` +
    `nwr["amenity"~"^(fast_food|restaurant|cafe|food_court)$"]["name"]${close}->.others;` +
    `.chains out center tags ${MAX_CHAIN_PLACES};.others out center tags ${MAX_OTHER_PLACES};`;

  for (const mirror of MIRRORS) {
    let upstream: Response;
    try {
      upstream = await fetch(mirror, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(18_000),
      });
    } catch {
      continue;
    }
    if (!upstream.ok) continue;
    let data: { elements?: OverpassElement[] };
    try {
      data = (await upstream.json()) as { elements?: OverpassElement[] };
    } catch {
      continue;
    }
    const seen = new Set<string>();
    const places = (data.elements ?? []).flatMap((element) => {
      const key = `${element.type[0]}${element.id}`;
      if (seen.has(key)) return [];
      seen.add(key);
      const point = element.center ?? (element.lat !== undefined && element.lon !== undefined ? { lat: element.lat, lon: element.lon } : null);
      const name = element.tags?.name ?? element.tags?.brand;
      if (!point || !name) return [];
      return [{ id: key, name, brand: element.tags?.brand ?? null, cuisine: element.tags?.cuisine ?? null, lat: point.lat, lon: point.lon }];
    });
    // The same square gives the same answer for everyone, and restaurants do not move by the hour.
    return json({ centre, radiusMeters: CHAIN_RADIUS_METERS, places }, 200, 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
  }
  return json({ error: { code: 'upstream_unavailable', message: 'Couldn’t look up restaurants right now. Please try again.' } }, 502);
}
