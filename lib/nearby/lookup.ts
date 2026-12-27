import { Platform } from 'react-native';

import { WEBSITE_URL } from '@/constants/legal';
import { roughPoint, type Place, type Point } from './places';

/**
 * Asks the app's own server what places to eat are around a point. Only a
 * rounded position is sent (see roughPoint); the server passes it to
 * OpenStreetMap and keeps nothing.
 */

// On the web the site and its server are the same origin; the iOS app talks to the site.
const BASE = process.env.EXPO_PUBLIC_API_BASE_URL || (Platform.OS === 'web' ? '' : WEBSITE_URL);
const TIMEOUT_MS = 25_000;
/** Answers are cached by address; this changes when what the server returns does. */
const ANSWER_VERSION = 2;

export class NearbyLookupError extends Error {}

function parsePlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.name !== 'string' || typeof item.lat !== 'number' || typeof item.lon !== 'number') return null;
  return {
    id: typeof item.id === 'string' ? item.id : `${item.lat},${item.lon},${item.name}`,
    name: item.name,
    brand: typeof item.brand === 'string' ? item.brand : null,
    cuisine: typeof item.cuisine === 'string' ? item.cuisine : null,
    lat: item.lat,
    lon: item.lon,
  };
}

export async function lookUpPlaces(here: Point): Promise<Place[]> {
  const rough = roughPoint(here);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE}/api/nearby?lat=${rough.lat}&lon=${rough.lon}&v=${ANSWER_VERSION}`, { signal: controller.signal });
    if (!response.ok) throw new NearbyLookupError(`Lookup failed (${response.status})`);
    const body = (await response.json()) as { places?: unknown[] };
    return (body.places ?? []).map(parsePlace).filter((place): place is Place => place !== null);
  } catch (error) {
    if (error instanceof NearbyLookupError) throw error;
    throw new NearbyLookupError('Could not reach the lookup');
  } finally {
    clearTimeout(timer);
  }
}
